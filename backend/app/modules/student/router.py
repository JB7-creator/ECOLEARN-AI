"""Authenticated, ownership-scoped student overview endpoint.

Security & data integrity rules:
- Always scopes every query strictly to ``actor.id`` (never accepts user_id input).
- Never leaks institutional KPIs, other learners' records, or unapproved lessons.
- Missing measurements return ``None`` rather than fabricated zeros.
- Advisory waste classifications are clearly distinct from verified recycling.
- Self-reported challenge submissions never count toward verified points.
"""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import AuthenticatedUser, get_current_user
from app.modules.auth.models import User
from app.modules.carbon.models import CarbonCalculation
from app.modules.challenges.models import Challenge, ChallengeSubmission, PointLedger
from app.modules.education.models import (
    Assessment,
    AssessmentAttempt,
    Lesson,
    Topic,
    UserLessonProgress,
)
from app.modules.notifications.models import Notification
from app.modules.waste.models import WasteClassification

router = APIRouter(prefix="/api/student", tags=["student"])


def _iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc).isoformat()
    return value.isoformat()


@router.get("/overview")
def get_student_overview(
    actor: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    user_row = db.get(User, actor.id)

    # 1. Education summary (strictly approved lessons + actor's own progress)
    topics = db.execute(select(Topic).order_by(Topic.title)).scalars().all()
    approved_lessons = (
        db.execute(select(Lesson).where(Lesson.is_approved.is_(True))).scalars().all()
    )
    lesson_by_id = {lesson.id: lesson for lesson in approved_lessons}

    completed_rows = (
        db.execute(
            select(UserLessonProgress).where(
                UserLessonProgress.user_id == actor.id,
                UserLessonProgress.completed.is_(True),
            )
        )
        .scalars()
        .all()
    )
    completed_approved_ids = {
        row.lesson_id for row in completed_rows if row.lesson_id in lesson_by_id
    }

    lessons_by_topic: dict = {}
    minutes_by_topic: dict = {}
    for lesson in approved_lessons:
        lessons_by_topic.setdefault(lesson.topic_id, []).append(lesson)
        minutes_by_topic[lesson.topic_id] = minutes_by_topic.get(lesson.topic_id, 0) + int(
            lesson.estimated_minutes or 0
        )

    topic_summaries = []
    for topic in topics:
        t_lessons = lessons_by_topic.get(topic.id, [])
        t_completed = sum(1 for lesson in t_lessons if lesson.id in completed_approved_ids)
        t_total = len(t_lessons)
        topic_summaries.append(
            {
                "id": str(topic.id),
                "slug": topic.slug,
                "title": topic.title,
                "description": topic.description,
                "sdg_tags": list(topic.sdg_tags or []),
                "approved_lesson_count": t_total,
                "completed_lesson_count": t_completed,
                "estimated_minutes": minutes_by_topic.get(topic.id, 0) if t_total > 0 else None,
            }
        )

    attempts = (
        db.execute(
            select(AssessmentAttempt)
            .where(AssessmentAttempt.user_id == actor.id)
            .order_by(desc(AssessmentAttempt.submitted_at))
        )
        .scalars()
        .all()
    )
    assessment_titles = {}
    if attempts:
        a_ids = {a.assessment_id for a in attempts}
        for a in db.execute(select(Assessment).where(Assessment.id.in_(a_ids))).scalars().all():
            assessment_titles[a.id] = a.title

    total_approved_lessons = len(approved_lessons)
    completed_lessons_count = len(completed_approved_ids)
    completion_pct = (
        round((completed_lessons_count / total_approved_lessons) * 100.0, 1)
        if total_approved_lessons > 0
        else None
    )

    # 2. Challenges summary (points strictly from PointLedger, never self-reports)
    active_challenges_count = int(
        db.execute(select(func.count(Challenge.id)).where(Challenge.is_active.is_(True))).scalar() or 0
    )
    submissions = (
        db.execute(
            select(ChallengeSubmission)
            .where(ChallengeSubmission.user_id == actor.id)
            .order_by(desc(ChallengeSubmission.created_at))
        )
        .scalars()
        .all()
    )
    challenge_titles = {}
    if submissions:
        ch_ids = {s.challenge_id for s in submissions}
        for ch in db.execute(select(Challenge).where(Challenge.id.in_(ch_ids))).scalars().all():
            challenge_titles[ch.id] = ch.title

    verified_count = sum(1 for s in submissions if s.verification_status == "verified")
    pending_count = sum(1 for s in submissions if s.verification_status == "self_reported")
    rejected_count = sum(1 for s in submissions if s.verification_status == "rejected")
    verified_points = int(
        db.execute(
            select(func.sum(PointLedger.points)).where(PointLedger.user_id == actor.id)
        ).scalar()
        or 0
    )

    # 3. Waste classifications (advisory only — NOT proof of recycling)
    waste_rows = (
        db.execute(
            select(WasteClassification)
            .where(WasteClassification.user_id == actor.id)
            .order_by(desc(WasteClassification.created_at))
            .limit(10)
        )
        .scalars()
        .all()
    )
    waste_total_count = int(
        db.execute(
            select(func.count(WasteClassification.id)).where(
                WasteClassification.user_id == actor.id
            )
        ).scalar()
        or 0
    )
    waste_review_count = int(
        db.execute(
            select(func.count(WasteClassification.id)).where(
                WasteClassification.user_id == actor.id,
                WasteClassification.needs_human_review.is_(True),
            )
        ).scalar()
        or 0
    )

    # 4. Personal carbon calculations (estimates only — NOT verified reductions)
    carbon_count = int(
        db.execute(
            select(func.count(CarbonCalculation.id)).where(
                CarbonCalculation.user_id == actor.id,
                CarbonCalculation.scope == "individual",
            )
        ).scalar()
        or 0
    )
    latest_carbon = (
        db.execute(
            select(CarbonCalculation)
            .where(
                CarbonCalculation.user_id == actor.id,
                CarbonCalculation.scope == "individual",
            )
            .order_by(desc(CarbonCalculation.created_at))
            .limit(1)
        )
        .scalars()
        .first()
    )

    # 5. Unread notifications
    unread_notifications = int(
        db.execute(
            select(func.count(Notification.id)).where(
                Notification.recipient_user_id == actor.id,
                Notification.read_at.is_(None),
            )
        ).scalar()
        or 0
    )

    # 6. Recent activity (strictly real owned events)
    activity: list[dict] = []
    for row in completed_rows:
        lesson = lesson_by_id.get(row.lesson_id)
        if lesson is None or row.completed_at is None:
            continue
        activity.append(
            {
                "id": f"lesson-{row.id}",
                "kind": "lesson_completed",
                "title": f"Completed lesson: {lesson.title}",
                "status": "completed",
                "target_view": "education",
                "occurred_at": _iso(row.completed_at),
            }
        )
    for attempt in attempts[:6]:
        activity.append(
            {
                "id": f"attempt-{attempt.id}",
                "kind": "assessment_submitted",
                "title": f"Assessment: {assessment_titles.get(attempt.assessment_id, 'Sustainability quiz')} ({attempt.score_pct:.0f}%)",
                "status": "passed" if attempt.passed else "review_recommended",
                "target_view": "education",
                "occurred_at": _iso(attempt.submitted_at),
            }
        )
    for sub in submissions[:6]:
        activity.append(
            {
                "id": f"challenge-{sub.id}",
                "kind": "challenge_submission",
                "title": f"Challenge: {challenge_titles.get(sub.challenge_id, 'Campus challenge')}",
                "status": sub.verification_status,
                "target_view": "challenges",
                "occurred_at": _iso(sub.verified_at or sub.created_at),
            }
        )
    for w in waste_rows[:6]:
        activity.append(
            {
                "id": f"waste-{w.id}",
                "kind": "waste_classification",
                "title": f"Classified item: {w.category_key.replace('_', ' ')} ({w.confidence * 100:.0f}% confidence, advisory)",
                "status": "needs_review" if w.needs_human_review else "advisory",
                "target_view": "waste",
                "occurred_at": _iso(w.created_at),
            }
        )

    activity.sort(key=lambda item: item["occurred_at"] or "", reverse=True)

    return {
        "profile": {
            "id": str(actor.id),
            "email": actor.email,
            "full_name": user_row.full_name if user_row else "",
            "role": actor.role.value,
        },
        "education": {
            "completed_lessons": completed_lessons_count,
            "total_approved_lessons": total_approved_lessons,
            "completion_pct": completion_pct,
            "assessments_completed": len(attempts),
            "assessments_passed": sum(1 for a in attempts if a.passed),
            "average_score_pct": (
                round(sum(a.score_pct for a in attempts) / len(attempts), 1)
                if attempts
                else None
            ),
            "topics": topic_summaries,
        },
        "challenges": {
            "active_challenges_count": active_challenges_count,
            "submissions_total": len(submissions),
            "verified_count": verified_count,
            "pending_count": pending_count,
            "rejected_count": rejected_count,
            "verified_points": verified_points,
        },
        "waste": {
            "classifications_count": waste_total_count,
            "needs_review_count": waste_review_count,
            "note": "Advisory classifications guide sorting only — they do not prove recycling or recovery.",
        },
        "carbon": {
            "calculations_count": carbon_count,
            "latest_total_kg_co2e": (
                float(latest_carbon.total_kg_co2e) if latest_carbon is not None else None
            ),
            "latest_period_label": latest_carbon.period_label if latest_carbon else None,
            "latest_created_at": _iso(latest_carbon.created_at) if latest_carbon else None,
            "note": "Formula-based estimates from versioned factors — not verified emissions reductions.",
        },
        "notifications": {
            "unread_count": unread_notifications,
        },
        "recent_activity": activity[:12],
        "data_sources": {
            "education": "lessons (is_approved=true), user_lesson_progress, assessment_attempts",
            "challenges": "challenge_submissions, point_ledger (verified entries only)",
            "waste": "waste_classifications (advisory scans only)",
            "carbon": "carbon_calculations (scope='individual')",
            "notifications": "notifications (recipient_user_id = current user)",
        },
    }
