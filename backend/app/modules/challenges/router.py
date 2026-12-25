"""Module 5: Green Challenges, Locked No-Self-Verify Flow & Verified Leaderboard.

Slice 3 (AI layer): governed recommend-only AI mission coach. It reads ONLY the
calling student's own learning data, never enrolls users, never awards points,
and never writes participation rows.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import desc, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.security import (
    AuthenticatedUser,
    Role,
    enforce_domain_verifier,
    get_current_user,
    require_roles,
)
from app.core.storage import StorageRouter, validate_and_sanitize_image
from app.modules.ai.service import AIGovernor, AIRateLimitedError
from app.modules.auth.models import User
from app.modules.challenges.awards import sync_user_awards
from app.modules.challenges.models import (
    Badge,
    Certificate,
    Challenge,
    ChallengeSubmission,
    PointLedger,
    UserBadge,
)
from app.modules.education.models import Assessment, AssessmentAttempt, Topic, UserLessonProgress
from app.modules.notifications.router import create_notification
from app.services.ai_gateway import (
    AIGateway,
    AIGatewayUnavailableError,
    AITask,
)

router = APIRouter(prefix="/api/challenges", tags=["challenges"])


class ChallengeCreateRequest(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(min_length=5)
    domain: Literal["education", "waste", "resources", "campaign"]
    points_reward: int = Field(gt=0, le=500)
    allowed_verifier_roles: list[Role] = Field(min_length=1)


class SubmissionCreateRequest(BaseModel):
    summary_note: str = Field(min_length=5, max_length=1000)
    evidence_storage_backend: str | None = None
    evidence_storage_key: str | None = None
    prior_submission_id: UUID | None = None


class VerifySubmissionRequest(BaseModel):
    decision: Literal["verified", "rejected"]
    verification_note: str = Field(default="", max_length=500)


@router.get("")
def list_challenges(_: AuthenticatedUser = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.execute(select(Challenge).where(Challenge.is_active.is_(True))).scalars().all()
    return [
        {
            "id": str(c.id),
            "title": c.title,
            "description": c.description,
            "domain": c.domain,
            "points_reward": c.points_reward,
            "allowed_verifier_roles": c.allowed_verifier_roles,
        }
        for c in rows
    ]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_challenge(
    payload: ChallengeCreateRequest,
    actor: AuthenticatedUser = Depends(require_roles(Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    ch = Challenge(
        title=payload.title,
        description=payload.description,
        domain=payload.domain,
        points_reward=payload.points_reward,
        allowed_verifier_roles=[r.value for r in payload.allowed_verifier_roles],
        created_by=actor.id,
    )
    db.add(ch)
    log_audit(
        db,
        actor_user_id=actor.id,
        action="challenge.created",
        entity_type="challenge",
        entity_id=payload.title,
        after_state={"domain": ch.domain, "points_reward": ch.points_reward, "verifiers": ch.allowed_verifier_roles},
    )
    db.commit()
    db.refresh(ch)
    return {"id": str(ch.id), "title": ch.title, "points_reward": ch.points_reward}


@router.post("/evidence", status_code=status.HTTP_201_CREATED)
def upload_challenge_evidence(
    request: Request,
    file: UploadFile = File(...),
    _: AuthenticatedUser = Depends(get_current_user),
) -> dict:
    """Upload sanitized JPEG/PNG/WEBP photo evidence to private storage."""
    raw = file.file.read()
    clean = validate_and_sanitize_image(raw)
    storage: StorageRouter = request.app.state.storage_router
    stored = storage.store_image(clean.data, namespace="challenges")
    return {
        "evidence_storage_backend": stored.backend,
        "evidence_storage_key": stored.key,
    }


@router.post("/{challenge_id}/submit", status_code=status.HTTP_201_CREATED)
def submit_participation(
    challenge_id: UUID,
    payload: SubmissionCreateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Starts strictly as self_reported with 0 points awarded."""
    ch = db.get(Challenge, challenge_id)
    if ch is None or not ch.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Active challenge not found.")
    sub = ChallengeSubmission(
        challenge_id=ch.id,
        user_id=user.id,
        prior_submission_id=payload.prior_submission_id,
        summary_note=payload.summary_note,
        evidence_storage_backend=payload.evidence_storage_backend,
        evidence_storage_key=payload.evidence_storage_key,
        verification_status="self_reported",
    )
    db.add(sub)
    db.flush()

    # Notify authorized domain verifiers (excluding the submitter).
    target_roles = set(ch.allowed_verifier_roles or [])
    if target_roles:
        verifiers = (
            db.execute(
                select(User.id).where(
                    User.role.in_(list(target_roles)),
                    User.is_active.is_(True),
                    User.id != user.id,
                )
            )
            .scalars()
            .all()
        )
        for v_id in verifiers:
            create_notification(
                db,
                recipient_user_id=v_id,
                notification_type="challenge_pending_review",
                title="New submission awaiting review",
                message=f"A participant submitted evidence for \"{ch.title}\".",
                related_resource_type="challenge_submission",
                related_resource_id=str(sub.id),
            )

    db.commit()
    db.refresh(sub)
    return {"id": str(sub.id), "verification_status": sub.verification_status, "points_awarded": 0}


@router.get("/submissions/mine")
def my_submissions(user: AuthenticatedUser = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    rows = (
        db.execute(
            select(ChallengeSubmission)
            .where(ChallengeSubmission.user_id == user.id)
            .order_by(desc(ChallengeSubmission.created_at))
        )
        .scalars()
        .all()
    )
    ledger_by_source = {
        str(entry.source_id): int(entry.points)
        for entry in db.execute(
            select(PointLedger).where(
                PointLedger.user_id == user.id,
                PointLedger.source_type == "challenge_submission",
            )
        )
        .scalars()
        .all()
    }
    return [
        {
            "id": str(s.id),
            "challenge_id": str(s.challenge_id),
            "verification_status": s.verification_status,
            "summary_note": s.summary_note,
            "verification_note": s.verification_note,
            "evidence_storage_key": s.evidence_storage_key,
            "points_awarded": ledger_by_source.get(str(s.id), 0),
            "verified_at": s.verified_at.isoformat() if s.verified_at else None,
            "created_at": s.created_at.isoformat(),
        }
        for s in rows
    ]


@router.get("/submissions")
def verification_queue(
    request: Request,
    status_filter: str = Query(default="self_reported", alias="status"),
    _: AuthenticatedUser = Depends(
        require_roles(Role.EDUCATOR, Role.WASTE_STAFF, Role.FACILITIES_STAFF, Role.ADMIN)
    ),
    db: Session = Depends(get_db),
) -> list[dict]:
    rows = (
        db.execute(
            select(ChallengeSubmission, User.full_name, User.email)
            .join(User, User.id == ChallengeSubmission.user_id)
            .where(ChallengeSubmission.verification_status == status_filter)
            .order_by(ChallengeSubmission.created_at)
            .limit(100)
        )
        .all()
    )
    storage: StorageRouter | None = getattr(request.app.state, "storage_router", None)
    items: list[dict] = []
    for s, full_name, email in rows:
        evidence_url: str | None = None
        if storage and s.evidence_storage_key and s.evidence_storage_backend:
            try:
                adapter = storage.adapter_for("image")
                if adapter.name == s.evidence_storage_backend:
                    evidence_url = adapter.signed_url(s.evidence_storage_key, expires_in=300, resource_type="image")
            except Exception:
                evidence_url = None
        items.append(
            {
                "id": str(s.id),
                "challenge_id": str(s.challenge_id),
                "user_id": str(s.user_id),
                "display_name": full_name or email.split("@")[0],
                "verification_status": s.verification_status,
                "summary_note": s.summary_note,
                "evidence_storage_key": s.evidence_storage_key,
                "evidence_url": evidence_url,
                "created_at": s.created_at.isoformat(),
            }
        )
    return items


@router.post("/submissions/{submission_id}/verify")
def verify_submission(
    submission_id: UUID,
    payload: VerifySubmissionRequest,
    actor: AuthenticatedUser = Depends(
        require_roles(Role.EDUCATOR, Role.WASTE_STAFF, Role.FACILITIES_STAFF, Role.ADMIN)
    ),
    db: Session = Depends(get_db),
) -> dict:
    """Locked verification transaction: no self-verify, domain-scoped, double-award guarded."""
    stmt = select(ChallengeSubmission).where(ChallengeSubmission.id == submission_id)
    if db.get_bind().dialect.name == "postgresql":
        stmt = stmt.with_for_update()
    sub = db.execute(stmt).scalar_one_or_none()
    if sub is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found.")

    ch = db.get(Challenge, sub.challenge_id)
    if ch is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Challenge not found.")

    # Enforce BOTH universal no-self-verify AND domain verifier role!
    enforce_domain_verifier(
        ch.allowed_verifier_roles,
        actor,
        submission_user_id=sub.user_id,
    )

    if sub.verification_status != "self_reported":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Submission already processed (status={sub.verification_status}).",
        )

    sub.verification_status = payload.decision
    sub.verified_by = actor.id
    sub.verification_note = payload.verification_note
    sub.verified_at = datetime.now(timezone.utc)

    points_awarded = 0
    if payload.decision == "verified":
        # Honesty guard: at most ONE award per (user, challenge). New submissions
        # mint new submission ids, so the ledger UNIQUE(source_type, source_id,
        # user_id) alone cannot stop verified-resubmission farming. Rejected
        # submissions never award points, so blocking on ANY prior award for the
        # same challenge still lets a rejected->resubmitted->verified flow earn
        # its first (and only) award.
        prior_source_ids = db.execute(
            select(PointLedger.source_id).where(
                PointLedger.user_id == sub.user_id,
                PointLedger.source_type == "challenge_submission",
            )
        ).scalars().all()
        if prior_source_ids:
            prior_same_challenge = db.execute(
                select(ChallengeSubmission.id).where(
                    ChallengeSubmission.challenge_id == sub.challenge_id,
                    ChallengeSubmission.id.in_([UUID(s) for s in prior_source_ids]),
                )
            ).scalar_one_or_none()
            if prior_same_challenge is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=(
                        "Points for this challenge were already awarded to this learner — "
                        "repeat submissions earn no additional points."
                    ),
                )
        ledger = PointLedger(
            user_id=sub.user_id,
            source_type="challenge_submission",
            source_id=str(sub.id),
            points=ch.points_reward,
            awarded_by=actor.id,
        )
        db.add(ledger)
        try:
            db.flush()
        except IntegrityError as exc:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Points already awarded for this submission.",
            ) from exc
        points_awarded = ch.points_reward
        sync_user_awards(db, sub.user_id, notify=True)

    if payload.decision == "verified":
        create_notification(
            db,
            recipient_user_id=sub.user_id,
            notification_type="challenge_verified",
            title=f"Challenge verified: +{points_awarded} pts",
            message=(
                f"Your submission for \"{ch.title}\" was verified. "
                f"{points_awarded} points have been added to your verified ledger."
                + (f" Verifier note: {payload.verification_note}" if payload.verification_note else "")
            ),
            related_resource_type="challenge_submission",
            related_resource_id=str(sub.id),
        )
    else:
        create_notification(
            db,
            recipient_user_id=sub.user_id,
            notification_type="challenge_rejected",
            title="Challenge submission not verified",
            message=(
                f"Your submission for \"{ch.title}\" was not verified."
                + (f" Note: {payload.verification_note}" if payload.verification_note else " Review the challenge guidance and try submitting updated evidence.")
            ),
            related_resource_type="challenge_submission",
            related_resource_id=str(sub.id),
        )

    log_audit(
        db,
        actor_user_id=actor.id,
        action=f"challenge.submission.{payload.decision}",
        entity_type="challenge_submission",
        entity_id=str(sub.id),
        before_state={"verification_status": "self_reported"},
        after_state={"verification_status": payload.decision, "points_awarded": points_awarded},
    )
    db.commit()
    return {
        "id": str(sub.id),
        "verification_status": sub.verification_status,
        "points_awarded": points_awarded,
    }


@router.get("/leaderboard")
def leaderboard(_: AuthenticatedUser = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    """Counts VERIFIED points strictly separately from self-reported submissions."""
    rows = db.execute(
        select(User.id, User.full_name, User.email, func.sum(PointLedger.points).label("verified_points"))
        .join(PointLedger, PointLedger.user_id == User.id)
        .group_by(User.id, User.full_name, User.email)
        .order_by(desc("verified_points"))
        .limit(50)
    ).all()
    return [
        {
            "rank": idx + 1,
            "user_id": str(r.id),
            "display_name": r.full_name or r.email.split("@")[0],
            "verified_points": int(r.verified_points),
        }
        for idx, r in enumerate(rows)
    ]


@router.get("/badges")
def list_badges_with_progress(
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Badge catalog paired strictly with the calling user's earned state."""
    total_points = int(
        db.execute(
            select(func.sum(PointLedger.points)).where(PointLedger.user_id == user.id)
        ).scalar()
        or 0
    )
    badges = (
        db.execute(select(Badge).order_by(Badge.min_verified_points, Badge.title))
        .scalars()
        .all()
    )
    earned_rows = {
        row.badge_id: row
        for row in db.execute(select(UserBadge).where(UserBadge.user_id == user.id))
        .scalars()
        .all()
    }
    items = []
    for badge in badges:
        earned = earned_rows.get(badge.id)
        target = max(1, int(badge.min_verified_points))
        items.append(
            {
                "id": str(badge.id),
                "code": badge.code,
                "title": badge.title,
                "description": badge.description,
                "min_points": badge.min_verified_points,
                "earned": earned is not None,
                "awarded_at": earned.awarded_at.isoformat() if earned and earned.awarded_at else None,
                "progress_pct": min(100, round((total_points / target) * 100)) if earned is None else 100,
                "current_points": total_points,
            }
        )
    return {"total_points": total_points, "items": items}


@router.get("/points/ledger/mine")
def my_point_ledger(
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Itemized points ledger belonging strictly to the calling user."""
    entries = (
        db.execute(
            select(PointLedger)
            .where(PointLedger.user_id == user.id)
            .order_by(desc(PointLedger.created_at))
            .limit(100)
        )
        .scalars()
        .all()
    )
    sub_ids: list[UUID] = []
    assess_ids: list[UUID] = []
    for entry in entries:
        try:
            parsed = UUID(str(entry.source_id))
        except ValueError:
            continue
        if entry.source_type == "challenge_submission":
            sub_ids.append(parsed)
        elif entry.source_type == "assessment_pass":
            assess_ids.append(parsed)

    challenge_titles_by_sub: dict[str, str] = {}
    if sub_ids:
        rows = db.execute(
            select(ChallengeSubmission.id, Challenge.title)
            .join(Challenge, Challenge.id == ChallengeSubmission.challenge_id)
            .where(ChallengeSubmission.id.in_(sub_ids))
        ).all()
        for sid, title in rows:
            challenge_titles_by_sub[str(sid)] = title

    assess_titles: dict[str, str] = {}
    if assess_ids:
        for a in db.execute(select(Assessment).where(Assessment.id.in_(assess_ids))).scalars().all():
            assess_titles[str(a.id)] = a.title

    items = []
    challenge_points = 0
    quiz_points = 0
    for entry in entries:
        pts = int(entry.points)
        if entry.source_type == "assessment_pass":
            quiz_points += pts
            source_label = f"Quiz passed: {assess_titles.get(str(entry.source_id), 'Sustainability quiz')}"
            award_kind = "quiz_pass"
        elif entry.source_type == "challenge_submission":
            challenge_points += pts
            source_label = f"Challenge verified: {challenge_titles_by_sub.get(str(entry.source_id), 'Campus challenge')}"
            award_kind = "staff_verified"
        else:
            source_label = entry.source_type.replace("_", " ").title()
            award_kind = entry.source_type

        items.append(
            {
                "id": str(entry.id),
                "source_type": entry.source_type,
                "award_kind": award_kind,
                "label": source_label,
                "points": pts,
                "created_at": entry.created_at.isoformat() if entry.created_at else None,
            }
        )

    return {
        "total_points": challenge_points + quiz_points,
        "challenge_points": challenge_points,
        "quiz_points": quiz_points,
        "items": items,
    }


@router.get("/certificates/mine")
def my_certificates(
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    """Digital certificates issued strictly to the calling user."""
    rows = (
        db.execute(
            select(Certificate)
            .where(Certificate.user_id == user.id)
            .order_by(desc(Certificate.issued_at))
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": str(cert.id),
            "title": cert.title,
            "verification_code": cert.verification_code,
            "issued_at": cert.issued_at.isoformat() if cert.issued_at else None,
        }
        for cert in rows
    ]


@router.get("/standing/me")
def my_standing(
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Personal standing snapshot without exposing other learners' private records."""
    ranked = db.execute(
        select(PointLedger.user_id, func.sum(PointLedger.points).label("total"))
        .group_by(PointLedger.user_id)
        .order_by(desc("total"))
    ).all()
    total_participants = len(ranked)
    rank: int | None = None
    total_points = 0
    for idx, row in enumerate(ranked):
        if row.user_id == user.id:
            rank = idx + 1
            total_points = int(row.total)
            break

    challenge_pts = int(
        db.execute(
            select(func.sum(PointLedger.points)).where(
                PointLedger.user_id == user.id,
                PointLedger.source_type == "challenge_submission",
            )
        ).scalar()
        or 0
    )
    quiz_pts = int(
        db.execute(
            select(func.sum(PointLedger.points)).where(
                PointLedger.user_id == user.id,
                PointLedger.source_type == "assessment_pass",
            )
        ).scalar()
        or 0
    )
    badge_count = int(
        db.execute(
            select(func.count(UserBadge.id)).where(UserBadge.user_id == user.id)
        ).scalar()
        or 0
    )
    cert_count = int(
        db.execute(
            select(func.count(Certificate.id)).where(Certificate.user_id == user.id)
        ).scalar()
        or 0
    )
    return {
        "rank": rank,
        "total_participants": total_participants,
        "total_points": total_points,
        "challenge_points": challenge_pts,
        "quiz_points": quiz_pts,
        "badge_count": badge_count,
        "certificate_count": cert_count,
    }


# ------------------------------------------------------------------------------
# Governed recommend-only AI mission coach (Slice 3 — AI layer)
# ------------------------------------------------------------------------------

# NOTE on identifiers: the data model has no separate campaign entity — each
# active Challenge row IS the mission/campaign unit (domain may be "campaign").
# mission_id and campaign_id therefore both reference the same challenge id.
_MISSION_COACH_SYSTEM_PROMPT = (
    "You are the EcoLearn AI mission coach for Kenyan university students. "
    "You receive the student's OWN learning data (weakest topics, completed "
    "lessons) and a list of active challenge candidates. Recommend at most 3 "
    "missions chosen ONLY from the candidate list. Never invent missions, never "
    "promise points, and never coach dishonest evidence. Suggestions are advisory "
    "only — nothing is enrolled and no points are awarded automatically. "
    "Return JSON: {\"suggestions\": [{\"mission_id\": string, \"campaign_id\": "
    "string, \"reason\": string, \"basis\": object}]} where mission_id and "
    "campaign_id are candidate challenge ids and basis cites the student data "
    "you actually used."
)


class MissionSuggestion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mission_id: str = Field(min_length=1, max_length=64)
    campaign_id: str | None = Field(default=None, max_length=64)
    reason: str = Field(min_length=3, max_length=500)
    basis: dict = Field(default_factory=dict)


class MissionCoachOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    suggestions: list[MissionSuggestion] = Field(min_length=1, max_length=3)


def _parse_mission_coach_text(raw: str) -> MissionCoachOutput | None:
    """Parse a cached/plain completion into MissionCoachOutput (None if malformed)."""
    try:
        return MissionCoachOutput.model_validate(json.loads((raw or "").strip()))
    except (ValueError, TypeError, ValidationError):
        return None


def _own_weakest_topics(db: Session, user_id: UUID) -> tuple[list[dict], list[tuple]]:
    """Weakest-topic summaries computed STRICTLY from this user's own attempts."""
    topic_averages = (
        db.execute(
            select(Assessment.topic_id, func.avg(AssessmentAttempt.score_pct))
            .join(Assessment, Assessment.id == AssessmentAttempt.assessment_id)
            .where(AssessmentAttempt.user_id == user_id)
            .group_by(Assessment.topic_id)
        )
        .all()
    )
    titles: dict[UUID, str] = {}
    if topic_averages:
        rows = db.execute(
            select(Topic).where(Topic.id.in_([tid for tid, _ in topic_averages]))
        ).scalars().all()
        titles = {t.id: t.title for t in rows}
    summaries = [
        {
            "topic_id": str(tid),
            "topic_title": titles.get(tid),
            "average_score_pct": round(float(avg), 2),
        }
        for tid, avg in sorted(topic_averages, key=lambda row: row[1])
    ]
    return summaries, topic_averages


def _own_candidate_challenges(db: Session, user_id: UUID, limit: int = 12) -> list[Challenge]:
    """Active challenges minus ANY challenge this user already submitted to."""
    submitted_ids = set(
        db.execute(
            select(ChallengeSubmission.challenge_id).where(ChallengeSubmission.user_id == user_id)
        )
        .scalars()
        .all()
    )
    active = (
        db.execute(select(Challenge).where(Challenge.is_active.is_(True)).order_by(Challenge.title))
        .scalars()
        .all()
    )
    return [c for c in active if c.id not in submitted_ids][:limit]


def _deterministic_mission_suggestions(
    candidates: list[Challenge],
    weakest: list[dict],
) -> list[dict]:
    """AI-free ranking: education-domain challenges aligned to the weakest topic first."""
    ordered = sorted(candidates, key=lambda c: (0 if c.domain == "education" else 1, c.title))
    suggestions: list[dict] = []
    for challenge in ordered[:3]:
        if weakest and challenge.domain == "education":
            top = weakest[0]
            reason = (
                f"Your average in {top['topic_title'] or 'your weakest topic'} is "
                f"{top['average_score_pct']:.0f}% — this challenge builds related skills."
            )
            basis = {
                "weakest_topic_id": top["topic_id"],
                "average_score_pct": top["average_score_pct"],
                "challenge_domain": challenge.domain,
            }
        else:
            reason = "An active challenge you haven't joined yet, suggested from your own activity data."
            basis = {"challenge_domain": challenge.domain, "ranking": "deterministic_fallback"}
        suggestions.append(
            {
                "mission_id": str(challenge.id),
                "campaign_id": str(challenge.id),
                "reason": reason,
                "basis": basis,
            }
        )
    return suggestions


@router.get("/ai-mission-coach")
def ai_mission_coach(
    request: Request,
    user: AuthenticatedUser = Depends(require_roles(Role.STUDENT)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    """Up to 3 suggested missions for the CURRENT student (recommend-only).

    Uses ONLY the calling user's own data (attempts, progress, submissions).
    Never enrolls users, never awards points, never writes participation rows.
    Insufficient personal data short-circuits BEFORE any AI call (zero quota).
    AI failure -> deterministic ranking fallback from active candidates and the
    user's own weakest topics.
    """
    gateway: AIGateway = request.app.state.ai_gateway

    attempt_count = (
        db.execute(select(func.count(AssessmentAttempt.id)).where(AssessmentAttempt.user_id == user.id)).scalar()
        or 0
    )
    completed_count = (
        db.execute(
            select(func.count(UserLessonProgress.id)).where(
                UserLessonProgress.user_id == user.id,
                UserLessonProgress.completed.is_(True),
            )
        ).scalar()
        or 0
    )
    if attempt_count == 0 and completed_count == 0:
        return {
            "status": "insufficient_data",
            "suggestions": [],
            "message": (
                "You have no assessment attempts or completed lessons yet — complete a "
                "lesson or quiz first so suggestions can be based on your own data."
            ),
        }

    candidates = _own_candidate_challenges(db, user.id)
    if not candidates:
        return {
            "status": "insufficient_data",
            "suggestions": [],
            "message": (
                "No new active challenges to suggest right now — you have already "
                "submitted to every active challenge, or none are active."
            ),
        }

    weakest, topic_averages = _own_weakest_topics(db, user.id)
    candidate_payload = [
        {
            "mission_id": str(c.id),
            "campaign_id": str(c.id),
            "title": c.title,
            "domain": c.domain,
            "description": c.description,
            "points_reward": c.points_reward,
        }
        for c in candidates
    ]
    own_data = {
        "weakest_topics": weakest,
        "completed_lesson_count": completed_count,
        "candidates": candidate_payload,
    }
    messages = [
        {"role": "system", "content": _MISSION_COACH_SYSTEM_PROMPT},
        # ONLY the calling student's own data + the candidate list.
        {"role": "user", "content": json.dumps(own_data, ensure_ascii=False)},
    ]
    parsed_holder: dict[str, object] = {}

    def invoke():
        parsed, resp = gateway.generate_json(
            AITask.FAST_ROUTE_JSON,
            messages,
            MissionCoachOutput,
            temperature=0.1,
            max_tokens=600,
        )
        parsed_holder["parsed"] = parsed
        return resp

    def fallback() -> dict:
        return {
            "status": "ok",
            "source": "deterministic_fallback",
            "suggestions": _deterministic_mission_suggestions(candidates, weakest),
        }

    try:
        resp, _meta = AIGovernor().run(
            db,
            user=user,
            request=request,
            task=AITask.FAST_ROUTE_JSON.value,
            scope=f"mission_coach_{user.id}",
            payload_for_cache={
                "user_id": str(user.id),
                "weakest_topics": weakest,
                "candidate_ids": [str(c.id) for c in candidates],
            },
            settings=settings,
            cacheable=True,
            invoke=invoke,
        )
    except AIRateLimitedError as exc:
        raise HTTPException(
            status_code=429,
            detail={
                "limit": exc.limit,
                "used": exc.used,
                "reset_at": exc.reset_at.isoformat(),
                "timezone": settings.ai_rate_limit_timezone,
            },
        )
    except AIGatewayUnavailableError:
        return fallback()  # governor already persisted honest telemetry where applicable
    except Exception:
        db.rollback()
        return fallback()

    # Cache hits return before invoke() runs: re-parse from the completion text.
    parsed = parsed_holder.get("parsed")
    if parsed is None and resp is not None and getattr(resp, "text", ""):
        parsed = _parse_mission_coach_text(resp.text)
    if parsed is None:
        db.rollback()
        return fallback()

    candidate_map = {str(c.id): c for c in candidates}
    sanitized: list[dict] = []
    for suggestion in parsed.suggestions:
        mission_id = str(suggestion.mission_id).strip()
        if mission_id not in candidate_map:
            continue  # never surface a mission outside the candidate pool
        sanitized.append(
            {
                "mission_id": mission_id,
                "campaign_id": mission_id,
                "reason": suggestion.reason,
                "basis": suggestion.basis,
            }
        )
    if not sanitized:
        db.rollback()
        return fallback()
    return {"status": "ok", "source": "ai", "suggestions": sanitized}
