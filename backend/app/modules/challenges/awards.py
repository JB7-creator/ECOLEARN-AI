"""Shared idempotent badge & certificate award engine (zero AI, zero self-award)."""

from __future__ import annotations

import secrets
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.modules.challenges.models import Badge, Certificate, PointLedger, UserBadge
from app.modules.education.models import Assessment, AssessmentAttempt, Lesson, Topic, UserLessonProgress
from app.modules.notifications.router import create_notification

# Threshold certificate titles issued automatically on verified milestones.
_POINT_CERTIFICATES: list[tuple[int, str]] = [
    (100, "EcoLearn Champion — 100 Verified Points"),
    (250, "Campus Sustainability Steward — 250 Verified Points"),
]


def _make_verification_code(prefix: str = "ECO") -> str:
    return f"{prefix}-{secrets.token_hex(4).upper()}"


def sync_user_awards(
    db: Session,
    user_id: UUID,
    *,
    notify: bool = True,
) -> dict[str, list[str]]:
    """Evaluate eligible badges and certificates strictly from DB state.

    Safe to call inside any authoritative transaction (verify_submission or
    submit_assessment). Strictly idempotent — never duplicates badges or
    certificates.
    """
    newly_awarded_badges: list[str] = []
    newly_issued_certs: list[str] = []

    total_points = int(
        db.execute(
            select(func.sum(PointLedger.points)).where(PointLedger.user_id == user_id)
        ).scalar()
        or 0
    )

    # 1. Threshold badges (points strictly from point_ledger)
    eligible_badges = (
        db.execute(
            select(Badge).where(Badge.min_verified_points <= total_points)
        )
        .scalars()
        .all()
    )
    existing_badge_ids = set(
        db.execute(
            select(UserBadge.badge_id).where(UserBadge.user_id == user_id)
        )
        .scalars()
        .all()
    )
    for badge in eligible_badges:
        if badge.id in existing_badge_ids:
            continue
        db.add(UserBadge(user_id=user_id, badge_id=badge.id))
        newly_awarded_badges.append(badge.title)
        if notify:
            create_notification(
                db,
                recipient_user_id=user_id,
                notification_type="badge_earned",
                title=f"New badge unlocked: {badge.title}",
                message=badge.description,
                related_resource_type="badge",
                related_resource_id=badge.code,
            )

    # 2. Point milestone certificates
    existing_cert_titles = set(
        db.execute(
            select(Certificate.title).where(Certificate.user_id == user_id)
        )
        .scalars()
        .all()
    )
    for threshold, cert_title in _POINT_CERTIFICATES:
        if total_points >= threshold and cert_title not in existing_cert_titles:
            cert = Certificate(
                user_id=user_id,
                title=cert_title,
                verification_code=_make_verification_code("ECO"),
            )
            db.add(cert)
            existing_cert_titles.add(cert_title)
            newly_issued_certs.append(cert_title)
            if notify:
                create_notification(
                    db,
                    recipient_user_id=user_id,
                    notification_type="certificate_issued",
                    title="Certificate issued!",
                    message=f"You earned the certificate \"{cert_title}\" (code {cert.verification_code}). View and print it in My progress.",
                    related_resource_type="certificate",
                    related_resource_id=cert.verification_code,
                )

    # 3. Topic mastery certificates (all approved lessons completed + >=1 passed quiz in topic)
    topics = db.execute(select(Topic)).scalars().all()
    if topics:
        approved_lessons = (
            db.execute(select(Lesson.id, Lesson.topic_id).where(Lesson.is_approved.is_(True))).all()
        )
        lessons_by_topic: dict[UUID, set[UUID]] = {}
        for l_id, t_id in approved_lessons:
            lessons_by_topic.setdefault(t_id, set()).add(l_id)

        completed_ids = set(
            db.execute(
                select(UserLessonProgress.lesson_id).where(
                    UserLessonProgress.user_id == user_id,
                    UserLessonProgress.completed.is_(True),
                )
            )
            .scalars()
            .all()
        )
        passed_topic_ids = set(
            db.execute(
                select(Assessment.topic_id)
                .join(AssessmentAttempt, AssessmentAttempt.assessment_id == Assessment.id)
                .where(
                    AssessmentAttempt.user_id == user_id,
                    AssessmentAttempt.passed.is_(True),
                )
            )
            .scalars()
            .all()
        )
        for topic in topics:
            t_lessons = lessons_by_topic.get(topic.id, set())
            if not t_lessons:
                continue
            if t_lessons.issubset(completed_ids) and topic.id in passed_topic_ids:
                cert_title = f"{topic.title} — Topic Mastery"
                if cert_title not in existing_cert_titles:
                    cert = Certificate(
                        user_id=user_id,
                        title=cert_title,
                        verification_code=_make_verification_code("TOP"),
                    )
                    db.add(cert)
                    existing_cert_titles.add(cert_title)
                    newly_issued_certs.append(cert_title)
                    if notify:
                        create_notification(
                            db,
                            recipient_user_id=user_id,
                            notification_type="certificate_issued",
                            title=f"Topic mastery earned: {topic.title}",
                            message=f"You completed every approved lesson and passed an assessment in {topic.title}. Certificate code: {cert.verification_code}.",
                            related_resource_type="certificate",
                            related_resource_id=cert.verification_code,
                        )

    return {"badges": newly_awarded_badges, "certificates": newly_issued_certs}
