"""Module 5: Green Challenges, Locked No-Self-Verify Flow & Verified Leaderboard."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.database import get_db
from app.core.security import (
    AuthenticatedUser,
    Role,
    enforce_domain_verifier,
    get_current_user,
    require_roles,
)
from app.modules.auth.models import User
from app.modules.challenges.models import Badge, Challenge, ChallengeSubmission, PointLedger, UserBadge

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
    return [
        {
            "id": str(s.id),
            "challenge_id": str(s.challenge_id),
            "verification_status": s.verification_status,
            "summary_note": s.summary_note,
            "created_at": s.created_at.isoformat(),
        }
        for s in rows
    ]


@router.get("/submissions")
def verification_queue(
    status_filter: str = Query(default="self_reported", alias="status"),
    _: AuthenticatedUser = Depends(
        require_roles(Role.EDUCATOR, Role.WASTE_STAFF, Role.FACILITIES_STAFF, Role.ADMIN)
    ),
    db: Session = Depends(get_db),
) -> list[dict]:
    rows = (
        db.execute(
            select(ChallengeSubmission)
            .where(ChallengeSubmission.verification_status == status_filter)
            .order_by(ChallengeSubmission.created_at)
            .limit(100)
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": str(s.id),
            "challenge_id": str(s.challenge_id),
            "user_id": str(s.user_id),
            "verification_status": s.verification_status,
            "summary_note": s.summary_note,
            "created_at": s.created_at.isoformat(),
        }
        for s in rows
    ]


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

        total_verified = (
            db.execute(select(func.sum(PointLedger.points)).where(PointLedger.user_id == sub.user_id)).scalar() or 0
        )
        eligible = db.execute(select(Badge).where(Badge.min_verified_points <= total_verified)).scalars().all()
        for b in eligible:
            exists = db.execute(
                select(UserBadge).where(UserBadge.user_id == sub.user_id, UserBadge.badge_id == b.id)
            ).scalar_one_or_none()
            if exists is None:
                db.add(UserBadge(user_id=sub.user_id, badge_id=b.id))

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
