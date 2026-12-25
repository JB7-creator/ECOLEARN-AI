"""Module 1: Sustainability Education & Grounded Learning Assistant API.

Slice 2 (education intelligence): language-aware lesson retrieval, tutor actions
on the grounded assistant (governed by AIGovernor), deterministic personal
coach, and the Lesson Studio (AI drafting + educator/admin review workflow).
"""

from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import desc, func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import AuthenticatedUser, Role, get_current_user, require_roles
from app.modules.ai.service import AIGovernor, AIRateLimitedError
from app.modules.auth.models import User
from app.modules.challenges.awards import sync_user_awards
from app.modules.challenges.models import PointLedger
from app.modules.notifications.router import create_notification
from app.modules.education.models import (
    Assessment,
    AssessmentAttempt,
    Lesson,
    LessonDraft,
    LessonTranslation,
    PathwayItem,
    Question,
    QuestionOption,
    Topic,
    UserLessonProgress,
)
from app.modules.education.schemas import LanguageLessonContent, StudioGenerationSchema
from app.services.ai_gateway import (
    AIGateway,
    AIGatewayUnavailableError,
    AITask,
    verify_lesson_citations,
)

router = APIRouter(prefix="/api/education", tags=["education"])


class AssessmentSubmitRequest(BaseModel):
    answers: dict[str, str]  # question_id -> option_id


AssistantAction = Literal["ask", "explain_simply", "hint", "example", "quiz_me", "swahili"]


class AssistantQueryRequest(BaseModel):
    question: str = Field(min_length=3, max_length=600)
    action: AssistantAction = "ask"
    lesson_id: UUID | None = None


class AssistantStructuredOutput(BaseModel):
    answer: str
    cited_lesson_ids: list[str] = Field(default_factory=list)
    on_topic: bool = True


# Per-action tutor instructions (hint-first teaching; only approved content;
# never invent statistics). Practice quizzes produced here NEVER write to
# assessment_attempts — server-graded assessments remain the only official record.
_ACTION_INSTRUCTIONS: dict[str, str] = {
    "ask": "",
    "explain_simply": "Explain in plain language with short sentences and exactly one campus-life analogy.",
    "hint": (
        "Give a hint that guides reasoning without revealing the final answer; "
        "end with a question back to the learner."
    ),
    "example": "Give exactly one concrete Kenyan campus example grounded in the lesson.",
    "quiz_me": (
        "Ask 1-2 practice questions FROM the lesson content with answer explanations. "
        "Prefix the answer with 'Practice — not graded. These do not affect your assessment record.'"
    ),
    "swahili": "Jibu kwa Kiswahili sanifu. Tumia tu maudhui ya somo lililoidhinishwa hapa chini. "
               "Tumia lugha rahisi ya kila siku: sentensi fupi, maneno ya kawaida, na eleza neno "
               "la kiufundi kwa mabano ya Kiingereza mara ya kwanza utakapotumia.",
}

_DECLINE_OUTSIDE_KNOWLEDGE = (
    "That question goes beyond the approved EcoLearn AI lesson content I can ground answers in, "
    "so I won't improvise an answer. Try rephrasing it around your current lesson, or ask your educator."
)
_DECLINE_NO_SWAHILI = (
    "Hakuna toleo la Kiswahili lililoidhinishwa la somo hili bado — naweza kujibu tu kutoka kwa "
    "tafsiri zilizoidhinishwa. (No approved Swahili version of this lesson exists yet, so I can "
    "only answer from approved translations.)"
)


def _as_utc(value: datetime | None) -> datetime:
    """Normalize an optional datetime to a timezone-aware UTC instant."""
    if value is None:
        return datetime.now(timezone.utc)
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _get_translation(db: Session, lesson_id: UUID, language_code: str) -> LessonTranslation | None:
    return db.execute(
        select(LessonTranslation).where(
            LessonTranslation.lesson_id == lesson_id,
            LessonTranslation.language_code == language_code,
        )
    ).scalar_one_or_none()


def _approved_language_codes(db: Session, lesson_ids: list[UUID]) -> dict[UUID, list[str]]:
    """One query: approved translation language codes grouped per lesson id."""
    result: dict[UUID, list[str]] = {}
    if not lesson_ids:
        return result
    rows = db.execute(
        select(LessonTranslation.lesson_id, LessonTranslation.language_code)
        .where(
            LessonTranslation.lesson_id.in_(lesson_ids),
            LessonTranslation.is_approved.is_(True),
        )
        .order_by(LessonTranslation.language_code)
    ).all()
    for lesson_id, language_code in rows:
        result.setdefault(lesson_id, []).append(language_code)
    return result


def _available_language_list(approved_languages: list[str]) -> list[str]:
    """Languages a learner can read the lesson in: approved translations plus the
    approved master row itself, which always serves the English content."""
    return sorted({"en", *approved_languages})


def _retrieve_approved_lessons(db: Session, query: str, limit: int = 4) -> list[Lesson]:
    """Approved-lesson retrieval over master rows AND approved translations.

    Postgres: two FTS queries — 'english' over lessons and 'simple' over approved
    lesson_translations (Swahili has no PostgreSQL stemmer) — with lesson ids
    unioned in rank order up to ``limit``. SQLite: approved translation text joins
    the keyword-overlap corpus. Return contract unchanged for existing callers:
    ranked ``list[Lesson]``. Unapproved translations NEVER surface here.
    """
    dialect = db.get_bind().dialect.name
    if dialect == "postgresql":
        sql = text(
            """
            SELECT id FROM lessons
            WHERE is_approved = true
              AND to_tsvector('english', coalesce(title, '') || ' ' || coalesce(body_markdown, ''))
                  @@ plainto_tsquery('english', :q)
            ORDER BY ts_rank(
                to_tsvector('english', coalesce(title, '') || ' ' || coalesce(body_markdown, '')),
                plainto_tsquery('english', :q)
            ) DESC
            LIMIT :lim
            """
        )
        ids = [row[0] for row in db.execute(sql, {"q": query, "lim": limit}).all()]
        translation_sql = text(
            """
            SELECT lesson_id FROM lesson_translations
            WHERE is_approved = true
              AND to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(body_markdown, ''))
                  @@ plainto_tsquery('simple', :q)
            ORDER BY ts_rank(
                to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(body_markdown, '')),
                plainto_tsquery('simple', :q)
            ) DESC
            LIMIT :lim
            """
        )
        translation_ids = [
            row[0] for row in db.execute(translation_sql, {"q": query, "lim": limit}).all()
        ]
        merged: list = []
        for lesson_id in [*ids, *translation_ids]:
            if lesson_id not in merged:
                merged.append(lesson_id)
        merged = merged[:limit]
        if not merged:
            return []
        rows = {
            lesson.id: lesson
            for lesson in db.execute(
                select(Lesson).where(Lesson.id.in_(merged), Lesson.is_approved.is_(True))
            )
            .scalars()
            .all()
        }
        return [rows[lesson_id] for lesson_id in merged if lesson_id in rows]

    # Portable stopword-filtered keyword scoring fallback for SQLite unit tests.
    # The corpus covers approved lessons AND approved translations; a lesson scores
    # by its BEST-matching text (a strong Swahili match counts like an English one).
    stopwords = {
        "the", "and", "for", "are", "but", "not", "you", "all", "can", "her",
        "was", "one", "our", "out", "what", "who", "when", "where", "why", "how",
        "which", "with", "from", "that", "this", "have", "has", "does", "about",
    }
    terms = [
        t for t in re.findall(r"[a-z0-9]+", query.lower())
        if len(t) >= 3 and t not in stopwords
    ]
    if not terms:
        return []
    best_hits: dict[UUID, int] = {}
    first_rank: dict[UUID, int] = {}
    rank = 0
    for lesson in db.execute(select(Lesson).where(Lesson.is_approved.is_(True))).scalars().all():
        tokens = set(re.findall(r"[a-z0-9]+", f"{lesson.title} {lesson.body_markdown}".lower()))
        hits = sum(1 for t in terms if t in tokens)
        if hits > 0:
            best_hits[lesson.id] = hits
            first_rank[lesson.id] = rank
        rank += 1
    for translation in db.execute(
        select(LessonTranslation).where(LessonTranslation.is_approved.is_(True))
    ).scalars().all():
        tokens = set(re.findall(r"[a-z0-9]+", f"{translation.title} {translation.body_markdown}".lower()))
        hits = sum(1 for t in terms if t in tokens)
        if hits > 0 and hits > best_hits.get(translation.lesson_id, 0):
            best_hits[translation.lesson_id] = hits
            first_rank.setdefault(translation.lesson_id, rank)
        rank += 1
    ranked_ids = sorted(best_hits.keys(), key=lambda lid: (-best_hits[lid], first_rank[lid]))
    if not ranked_ids:
        return []
    rows = {
        lesson.id: lesson
        for lesson in db.execute(
            select(Lesson).where(Lesson.id.in_(ranked_ids), Lesson.is_approved.is_(True))
        )
        .scalars()
        .all()
    }
    return [rows[lesson_id] for lesson_id in ranked_ids if lesson_id in rows][:limit]


@router.get("/topics")
def list_topics(_: AuthenticatedUser = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.execute(select(Topic).order_by(Topic.title)).scalars().all()
    lesson_counts = dict(
        db.execute(
            select(Lesson.topic_id, func.count(Lesson.id))
            .where(Lesson.is_approved.is_(True))
            .group_by(Lesson.topic_id)
        ).all()
    )
    assessment_counts = dict(
        db.execute(
            select(Assessment.topic_id, func.count(Assessment.id))
            .where(Assessment.is_active.is_(True))
            .group_by(Assessment.topic_id)
        ).all()
    )
    return [
        {
            "id": str(t.id),
            "slug": t.slug,
            "title": t.title,
            "description": t.description,
            "sdg_tags": t.sdg_tags,
            "lesson_count": int(lesson_counts.get(t.id, 0)),
            "assessment_count": int(assessment_counts.get(t.id, 0)),
        }
        for t in rows
    ]


def _lesson_summary(
    lesson: Lesson, *, include_body: bool = False, available_languages: list[str] | None = None
) -> dict:
    payload = {
        "id": str(lesson.id),
        "topic_id": str(lesson.topic_id),
        "slug": lesson.slug,
        "title": lesson.title,
        "source_ref": lesson.source_ref,
        "estimated_minutes": lesson.estimated_minutes,
        "is_approved": lesson.is_approved,
    }
    if include_body:
        payload["body_markdown"] = lesson.body_markdown
    if available_languages is not None:
        payload["available_languages"] = available_languages
    return payload


@router.get("/topics/{topic_id}/lessons")
def list_topic_lessons(
    topic_id: UUID,
    _: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    """Approved lesson discovery for a topic. Draft lessons are never listed.

    Summaries gain ``available_languages`` (approved translations only — computed
    with one grouped query over lesson_translations; unapproved translations are
    never advertised to learners).
    """
    if db.get(Topic, topic_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Topic not found.")
    rows = (
        db.execute(
            select(Lesson)
            .where(Lesson.topic_id == topic_id, Lesson.is_approved.is_(True))
            .order_by(Lesson.title)
        )
        .scalars()
        .all()
    )
    approved_by_lesson = _approved_language_codes(db, [lesson.id for lesson in rows])
    return [
        _lesson_summary(
            lesson,
            available_languages=_available_language_list(approved_by_lesson.get(lesson.id, [])),
        )
        for lesson in rows
    ]


@router.get("/topics/{topic_id}/assessments")
def list_topic_assessments(
    topic_id: UUID,
    _: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    """Active assessment discovery. Never returns questions, options, or answer keys."""
    if db.get(Topic, topic_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Topic not found.")
    rows = (
        db.execute(
            select(Assessment)
            .where(Assessment.topic_id == topic_id, Assessment.is_active.is_(True))
            .order_by(Assessment.title)
        )
        .scalars()
        .all()
    )
    counts: dict[UUID, int] = {}
    if rows:
        counts = dict(
            db.execute(
                select(Question.assessment_id, func.count(Question.id))
                .where(Question.assessment_id.in_([row.id for row in rows]))
                .group_by(Question.assessment_id)
            ).all()
        )
    return [
        {
            "id": str(a.id),
            "topic_id": str(a.topic_id),
            "title": a.title,
            "assessment_kind": a.assessment_kind,
            "pass_threshold_pct": a.pass_threshold_pct,
            "question_count": int(counts.get(a.id, 0)),
        }
        for a in rows
    ]


@router.get("/lessons/{lesson_id}")
def get_lesson(
    lesson_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    language: str = "en",
) -> dict:
    """Language-aware lesson reading (additive fields only on the existing contract).

    Resolution: an approved translation for the requested language is served
    (title/body/blocks); a missing or UNAPPROVED translation falls back to the
    approved master for students — unapproved content NEVER leaks. Admins
    additionally receive ``unapproved_translation_preview`` for the approval
    screen; students never see that field.
    """
    if language not in ("en", "sw"):
        raise HTTPException(status_code=422, detail="language must be 'en' or 'sw'.")
    lesson = db.get(Lesson, lesson_id)
    if lesson is None or (not lesson.is_approved and user.role != Role.ADMIN):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Approved lesson not found.")

    is_admin = user.role == Role.ADMIN
    translation = _get_translation(db, lesson.id, language)
    approved_languages = _approved_language_codes(db, [lesson.id]).get(lesson.id, [])

    payload = _lesson_summary(
        lesson, include_body=True, available_languages=_available_language_list(approved_languages)
    )
    payload["language"] = language
    payload["translation_is_approved"] = bool(translation.is_approved) if translation is not None else None

    if translation is not None and translation.is_approved:
        payload["language_source"] = "translation"
        payload["title"] = translation.title
        payload["body_markdown"] = translation.body_markdown
        payload["source_ref"] = translation.source_citation or lesson.source_ref
        payload["content_blocks"] = translation.content_blocks or []
    else:
        payload["language_source"] = "master_fallback"
        if is_admin and translation is not None:
            # Admin-only approval-screen preview. NEVER included for students.
            payload["unapproved_translation_preview"] = {
                "language_code": translation.language_code,
                "title": translation.title,
                "learning_objective": translation.learning_objective,
                "body_markdown": translation.body_markdown,
                "content_blocks": translation.content_blocks or [],
                "source_url": translation.source_url,
                "source_citation": translation.source_citation,
                "rejection_note": translation.rejection_note,
                "version": translation.version,
                "updated_at": translation.updated_at.isoformat() if translation.updated_at else None,
            }
    return payload


@router.post("/lessons/{lesson_id}/complete")
def complete_lesson(
    lesson_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Mark an approved lesson complete for the CURRENT user only.

    Progress rows are always keyed by the authenticated user id, so a learner can
    never write another learner's progress. The operation is idempotent.
    """
    lesson = db.get(Lesson, lesson_id)
    if lesson is None or not lesson.is_approved:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Approved lesson not found.")

    now = datetime.now(timezone.utc)
    progress = db.execute(
        select(UserLessonProgress).where(
            UserLessonProgress.user_id == user.id,
            UserLessonProgress.lesson_id == lesson_id,
        )
    ).scalar_one_or_none()

    if progress is None:
        progress = UserLessonProgress(
            user_id=user.id,
            lesson_id=lesson_id,
            completed=True,
            completed_at=now,
        )
        db.add(progress)
        try:
            db.commit()
        except IntegrityError:
            # Concurrent completion request won the unique (user_id, lesson_id) race.
            db.rollback()
            progress = db.execute(
                select(UserLessonProgress).where(
                    UserLessonProgress.user_id == user.id,
                    UserLessonProgress.lesson_id == lesson_id,
                )
            ).scalar_one()
            if not progress.completed:
                progress.completed = True
                progress.completed_at = now
                db.commit()
    elif not progress.completed:
        progress.completed = True
        progress.completed_at = now
        db.commit()

    db.refresh(progress)
    return {
        "lesson_id": str(progress.lesson_id),
        "completed": progress.completed,
        "completed_at": progress.completed_at.isoformat() if progress.completed_at else None,
    }


@router.get("/assessments/{assessment_id}")
def get_assessment_for_learner(
    assessment_id: UUID,
    _: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """CRITICAL: Student/learner DTOs NEVER expose is_correct!"""
    assessment = db.get(Assessment, assessment_id)
    if assessment is None or not assessment.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Assessment not found.")
    questions = (
        db.execute(select(Question).where(Question.assessment_id == assessment.id).order_by(Question.sort_order))
        .scalars()
        .all()
    )
    return {
        "id": str(assessment.id),
        "topic_id": str(assessment.topic_id),
        "title": assessment.title,
        "assessment_kind": assessment.assessment_kind,
        "pass_threshold_pct": assessment.pass_threshold_pct,
        "questions": [
            {
                "id": str(q.id),
                "prompt": q.prompt,
                "options": [{"id": str(opt.id), "label": opt.label} for opt in q.options],
            }
            for q in questions
        ],
    }


@router.post("/assessments/{assessment_id}/submit", status_code=status.HTTP_201_CREATED)
def submit_assessment(
    assessment_id: UUID,
    payload: AssessmentSubmitRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    assessment = db.get(Assessment, assessment_id)
    if assessment is None or not assessment.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Assessment not found.")
    questions = (
        db.execute(select(Question).where(Question.assessment_id == assessment.id).order_by(Question.sort_order))
        .scalars()
        .all()
    )
    if not questions:
        raise HTTPException(status_code=400, detail="Assessment has no questions.")

    correct = 0
    for q in questions:
        chosen_id = payload.answers.get(str(q.id))
        if not chosen_id:
            continue
        # Malformed option ids are treated as an unanswered/wrong choice instead
        # of raising ValueError (which previously produced an HTTP 500).
        try:
            chosen_uuid = UUID(str(chosen_id))
        except (ValueError, TypeError, AttributeError):
            continue
        opt = db.execute(
            select(QuestionOption).where(
                QuestionOption.id == chosen_uuid,
                QuestionOption.question_id == q.id,
            )
        ).scalar_one_or_none()
        if opt and opt.is_correct:
            correct += 1

    total = len(questions)
    score_pct = round((correct / total) * 100.0, 2)
    passed = score_pct >= assessment.pass_threshold_pct
    submitted_at = datetime.now(timezone.utc)

    attempt = AssessmentAttempt(
        user_id=user.id,
        assessment_id=assessment.id,
        score_pct=score_pct,
        correct_count=correct,
        total_questions=total,
        passed=passed,
        answers_json=payload.answers,
        submitted_at=submitted_at,
    )
    db.add(attempt)
    db.flush()
    attempt_id = attempt.id

    recommended_lessons: list[dict] = []
    if not passed:
        lessons = (
            db.execute(
                select(Lesson).where(Lesson.topic_id == assessment.topic_id, Lesson.is_approved.is_(True))
            )
            .scalars()
            .all()
        )
        for lesson in lessons:
            exists = db.execute(
                select(PathwayItem).where(
                    PathwayItem.user_id == user.id,
                    PathwayItem.lesson_id == lesson.id,
                    PathwayItem.reason_code == "weak_assessment_score",
                )
            ).scalar_one_or_none()
            if exists is None:
                db.add(
                    PathwayItem(
                        user_id=user.id,
                        topic_id=assessment.topic_id,
                        lesson_id=lesson.id,
                        reason_code="weak_assessment_score",
                        reason_text=f"Scored {score_pct:.1f}% on '{assessment.title}' (below {assessment.pass_threshold_pct:.0f}%).",
                    )
                )
            recommended_lessons.append({"id": str(lesson.id), "title": lesson.title})

    points_awarded = 0
    awards: dict[str, list[str]] = {"badges": [], "certificates": []}
    if passed:
        existing_award = db.execute(
            select(PointLedger.id).where(
                PointLedger.user_id == user.id,
                PointLedger.source_type == "assessment_pass",
                PointLedger.source_id == str(assessment.id),
            )
        ).scalar_one_or_none()
        if existing_award is None:
            db.add(
                PointLedger(
                    user_id=user.id,
                    source_type="assessment_pass",
                    source_id=str(assessment.id),
                    points=3,
                    awarded_by=user.id,
                )
            )
            try:
                db.flush()
                points_awarded = 3
            except IntegrityError:
                db.rollback()
                # Re-read attempt safety isn't needed for normal flow; skip duplicate award.
                points_awarded = 0
        awards = sync_user_awards(db, user.id, notify=True)

    db.commit()
    return {
        "attempt_id": str(attempt_id),
        "assessment_id": str(assessment.id),
        "assessment_title": assessment.title,
        "pass_threshold_pct": assessment.pass_threshold_pct,
        "score_pct": score_pct,
        "correct_count": correct,
        "total_questions": total,
        "passed": passed,
        "points_awarded": points_awarded,
        "newly_earned_badges": awards["badges"],
        "newly_issued_certificates": awards["certificates"],
        "submitted_at": submitted_at.isoformat(),
        "recommended_lessons": recommended_lessons,
    }


@router.get("/progress")
def my_progress(user: AuthenticatedUser = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Learner progress is ALWAYS scoped to the authenticated user id."""
    attempts = (
        db.execute(
            select(AssessmentAttempt)
            .where(AssessmentAttempt.user_id == user.id)
            .order_by(desc(AssessmentAttempt.submitted_at))
        )
        .scalars()
        .all()
    )
    pathways = (
        db.execute(select(PathwayItem).where(PathwayItem.user_id == user.id, PathwayItem.is_resolved.is_(False)))
        .scalars()
        .all()
    )
    completed_rows = (
        db.execute(
            select(UserLessonProgress.lesson_id).where(
                UserLessonProgress.user_id == user.id,
                UserLessonProgress.completed.is_(True),
            )
        )
        .scalars()
        .all()
    )

    assessment_titles: dict[UUID, str] = {}
    if attempts:
        assessment_titles = {
            row.id: row.title
            for row in db.execute(
                select(Assessment).where(Assessment.id.in_([a.assessment_id for a in attempts]))
            )
            .scalars()
            .all()
        }

    lesson_titles: dict[UUID, str] = {}
    if pathways:
        lesson_titles = {
            row.id: row.title
            for row in db.execute(
                select(Lesson).where(Lesson.id.in_([p.lesson_id for p in pathways]))
            )
            .scalars()
            .all()
        }

    return {
        "completed_lessons": len(completed_rows),
        "completed_lesson_ids": [str(lesson_id) for lesson_id in completed_rows],
        "attempts": [
            {
                "id": str(a.id),
                "assessment_id": str(a.assessment_id),
                "assessment_title": assessment_titles.get(a.assessment_id),
                "score_pct": a.score_pct,
                "correct_count": a.correct_count,
                "total_questions": a.total_questions,
                "passed": a.passed,
                "submitted_at": a.submitted_at.isoformat() if a.submitted_at else None,
            }
            for a in attempts
        ],
        "recommended_pathway": [
            {
                "lesson_id": str(p.lesson_id),
                "lesson_title": lesson_titles.get(p.lesson_id),
                "topic_id": str(p.topic_id),
                "reason_code": p.reason_code,
                "reason_text": p.reason_text,
            }
            for p in pathways
        ],
    }


@router.get("/cohort-progress")
def cohort_progress(
    user: AuthenticatedUser = Depends(require_roles(Role.EDUCATOR, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    """Educator-scoped analytics (NOT full institutional dashboard!).

    SECURITY: attempts are joined to users and filtered by the caller's
    institution. An account with no institution scope receives no aggregate
    data instead of silently seeing every institution's attempts.
    """
    if user.institution_id is None:
        return {
            "total_attempts": 0,
            "learners_assessed": 0,
            "average_score_pct": None,
            "pass_rate_pct": None,
            "status": "no_institution_scope",
            "institution_scoped": False,
        }

    def scoped(stmt):
        return stmt.join(User, User.id == AssessmentAttempt.user_id).where(
            User.institution_id == user.institution_id
        )

    total_attempts = db.execute(scoped(select(func.count(AssessmentAttempt.id)))).scalar() or 0
    avg_score = db.execute(scoped(select(func.avg(AssessmentAttempt.score_pct)))).scalar()
    passed_count = (
        db.execute(
            scoped(select(func.count(AssessmentAttempt.id))).where(AssessmentAttempt.passed.is_(True))
        ).scalar()
        or 0
    )
    learners_assessed = (
        db.execute(scoped(select(func.count(func.distinct(AssessmentAttempt.user_id))))).scalar() or 0
    )
    return {
        "total_attempts": total_attempts,
        "learners_assessed": learners_assessed,
        "average_score_pct": round(float(avg_score), 2) if avg_score is not None else None,
        "pass_rate_pct": round((passed_count / total_attempts) * 100.0, 2) if total_attempts > 0 else None,
        "status": "ok" if total_attempts > 0 else "no_attempts_yet",
        "institution_scoped": True,
    }


def _parse_structured_text(raw: str) -> AssistantStructuredOutput | None:
    """Parse a cached/returned completion into AssistantStructuredOutput (None if malformed)."""
    cleaned = (raw or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.IGNORECASE).strip()
    try:
        return AssistantStructuredOutput.model_validate(json.loads(cleaned))
    except (ValueError, TypeError):
        return None


@router.post("/assistant")
def grounded_assistant(
    payload: AssistantQueryRequest,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Grounded tutor assistant with tutor actions, governed by AIGovernor.

    Grounding: with ``lesson_id`` the approved translation for the requested
    language (sw for the swahili action, en otherwise) grounds the answer, falling
    back to the approved master body; without it, retrieval runs over approved
    lessons AND approved translations. Every AI request routes through
    AIGovernor (Nairobi-day quota + response cache + telemetry); rate limits map
    to HTTP 429 and gateway unavailability keeps the deterministic extractive
    fallback. Practice output never writes to assessment_attempts.
    """
    settings = get_settings()
    gateway: AIGateway = request.app.state.ai_gateway

    def decline(mode: str, message: str) -> dict:
        return {"grounded": False, "mode": mode, "answer": message, "citations": []}

    # ---- Grounding selection ----------------------------------------------------
    if payload.lesson_id is not None:
        lesson = db.get(Lesson, payload.lesson_id)
        if lesson is None or (not lesson.is_approved and user.role != Role.ADMIN):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Approved lesson not found.")
        grounding_language = "sw" if payload.action == "swahili" else "en"
        translation = _get_translation(db, lesson.id, grounding_language)
        if payload.action == "swahili" and (translation is None or not translation.is_approved):
            # Honest 200 decline — never ground in unapproved or missing translations.
            return decline("declined_no_approved_source", _DECLINE_NO_SWAHILI)
        if translation is not None and translation.is_approved:
            grounding_title = translation.title
            grounding_body = translation.body_markdown
            grounding_source = translation.source_citation or lesson.source_ref
        else:
            grounding_title = lesson.title
            grounding_body = lesson.body_markdown
            grounding_source = lesson.source_ref
        lessons = [lesson]
        context_block = f"[lesson_id={lesson.id}] {grounding_title}\n{grounding_body}\nSource: {grounding_source}"
    else:
        lessons = _retrieve_approved_lessons(db, payload.question, limit=4)
        if not lessons:
            return decline(
                "declined_no_approved_source",
                "I don't have an approved EcoLearn AI lesson covering that topic yet.",
            )
        context_block = "\n\n".join(
            f"[lesson_id={lesson.id}] {lesson.title}\n{lesson.body_markdown}\nSource: {lesson.source_ref}"
            for lesson in lessons
        )

    allowed_ids = {str(lesson.id) for lesson in lessons}
    lesson_map = {str(lesson.id): lesson for lesson in lessons}

    action_instruction = _ACTION_INSTRUCTIONS.get(payload.action, "")
    messages = [
        {
            "role": "system",
            "content": (
                "You are the EcoLearn AI grounded learning assistant for Kenyan university students. "
                "Answer ONLY using the approved lesson content provided below. "
                "Do not invent statistics, facts, or external citations. "
                "Teach hint-first, correct misconceptions kindly, and encourage independent reasoning. "
                + (f"{action_instruction} " if action_instruction else "")
                + 'Return JSON: {"answer": string, "cited_lesson_ids": [string], "on_topic": boolean}.'
            ),
        },
        {
            "role": "user",
            "content": f"Approved lessons:\n{context_block}\n\nStudent question: {payload.question}",
        },
    ]

    parsed_holder: dict[str, object] = {}

    def invoke():
        # generate_json returns (parsed, resp) — capture parsed for the caller and
        # return resp so AIGovernor can cache/record the GatewayResponse.
        parsed, resp = gateway.generate_json(
            AITask.GROUNDED_RAG_EXPLAIN,
            messages,
            AssistantStructuredOutput,
            temperature=0.1,
            max_tokens=700,
        )
        parsed_holder["parsed"] = parsed
        return resp

    try:
        resp, _meta = AIGovernor().run(
            db,
            user=user,
            request=request,
            task=AITask.GROUNDED_RAG_EXPLAIN.value,
            scope="education_assistant",
            payload_for_cache={
                "lesson_id": str(payload.lesson_id) if payload.lesson_id else None,
                "action": payload.action,
                "question": payload.question,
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
        resp = None  # deterministic extractive fallback below (gateway disabled / providers down)
    except Exception:
        # Governor contract: unknown failures persist nothing; caller rolls back.
        db.rollback()
        resp = None

    return _finish_assistant_response(
        resp=resp,
        parsed=parsed_holder.get("parsed"),
        allowed_ids=allowed_ids,
        lesson_map=lesson_map,
        lessons=lessons,
        decline=decline,
    )


def _finish_assistant_response(
    *,
    resp,
    parsed,
    allowed_ids: set[str],
    lesson_map: dict[str, Lesson],
    lessons: list[Lesson],
    decline,
) -> dict:
    """Shared response assembly: cache-hit parse, on_topic decline, citation check, fallback."""
    # Cache hits return before invoke() runs, so the structured output must be
    # re-parsed from the cached completion text.
    if parsed is None and resp is not None and getattr(resp, "text", ""):
        parsed = _parse_structured_text(resp.text)

    if parsed is not None and not getattr(parsed, "on_topic", True):
        return decline("declined_outside_approved_knowledge", _DECLINE_OUTSIDE_KNOWLEDGE)

    if parsed is not None:
        check = verify_lesson_citations(list(getattr(parsed, "cited_lesson_ids", []) or []), allowed_ids)
        if check.grounded:
            return {
                "grounded": True,
                "mode": "grounded_llm",
                "provider": resp.provider,
                "model": resp.model,
                "answer": parsed.answer,
                "citations": [
                    {"lesson_id": lid, "title": lesson_map[lid].title, "source_ref": lesson_map[lid].source_ref}
                    for lid in check.verified_ids
                ],
                "warnings": list(resp.warnings),
            }

    # Deterministic grounded fallback (zero hallucination!). Assistant answers and
    # practice quizzes NEVER write to assessment_attempts.
    primary = lessons[0]
    return {
        "grounded": True,
        "mode": "extractive_fallback",
        "answer": f"From approved lesson '{primary.title}': {primary.body_markdown}",
        "citations": [
            {"lesson_id": str(l.id), "title": l.title, "source_ref": l.source_ref} for l in lessons[:2]
        ],
    }


# ------------------------------------------------------------------------------
# Personal coach (deterministic — NO AI, no quota, strictly owner-scoped)
# ------------------------------------------------------------------------------

_SPACED_REVIEW_INTERVALS = {1: 2, 2: 7}  # attempt count -> days; 3+ -> 16


def _compute_coaching(db: Session, user: AuthenticatedUser) -> list[dict]:
    """Deterministic next-best-action candidates for the CURRENT user only.

    NO AI, no quota, no telemetry — pure SQL over this user's rows. Priority
    order: (1) due spaced reviews, (2) unresolved pathway items, (3) weakest
    topic lesson, (4) first uncompleted approved lesson. Every payload carries a
    ``basis`` with the concrete evidence (scores, dates) computed in code.
    """
    now = datetime.now(timezone.utc)
    completed_ids: set[UUID] = set(
        db.execute(
            select(UserLessonProgress.lesson_id).where(
                UserLessonProgress.user_id == user.id,
                UserLessonProgress.completed.is_(True),
            )
        )
        .scalars()
        .all()
    )
    candidates: list[dict] = []

    # ---- Priority 1: due spaced reviews -----------------------------------------
    attempts = (
        db.execute(
            select(AssessmentAttempt)
            .where(AssessmentAttempt.user_id == user.id)
            .order_by(AssessmentAttempt.submitted_at)
        )
        .scalars()
        .all()
    )
    latest_by_assessment: dict[UUID, AssessmentAttempt] = {}
    attempt_count: dict[UUID, int] = {}
    for attempt in attempts:
        attempt_count[attempt.assessment_id] = attempt_count.get(attempt.assessment_id, 0) + 1
        latest_by_assessment[attempt.assessment_id] = attempt
    for assessment_id, latest in latest_by_assessment.items():
        if latest.score_pct >= 100:
            continue
        count = attempt_count[assessment_id]
        interval_days = _SPACED_REVIEW_INTERVALS.get(count, 16)
        submitted = _as_utc(latest.submitted_at)
        days_ago = (now - submitted).days
        if days_ago < interval_days:
            continue
        assessment = db.get(Assessment, assessment_id)
        if assessment is None:
            continue
        evidence = {
            "assessment_id": str(assessment_id),
            "score_pct": latest.score_pct,
            "submitted_at": submitted.isoformat(),
            "days_since_attempt": days_ago,
            "interval_days": interval_days,
            "attempt_count": count,
        }
        candidates.append(
            {
                "priority": 1,
                "kind": "review_quiz",
                "assessment_id": str(assessment_id),
                "topic_id": str(assessment.topic_id),
                "title": f"Review: {assessment.title}",
                "reason_code": "spaced_review",
                "reason_text": (
                    f"You scored {latest.score_pct:.0f}% {days_ago} days ago — a quick retake strengthens recall."
                ),
                "evidence": evidence,
                "basis": evidence,
            }
        )

    # ---- Priority 2: unresolved pathway items ------------------------------------
    pathway_items = (
        db.execute(
            select(PathwayItem)
            .where(PathwayItem.user_id == user.id, PathwayItem.is_resolved.is_(False))
            .order_by(PathwayItem.created_at)
        )
        .scalars()
        .all()
    )
    for item in pathway_items:
        if item.lesson_id in completed_ids:
            continue
        lesson = db.get(Lesson, item.lesson_id)
        # Never point a learner at missing/unapproved lessons.
        if lesson is None or not lesson.is_approved:
            continue
        candidates.append(
            {
                "priority": 2,
                "kind": "start_lesson",
                "lesson_id": str(lesson.id),
                "topic_id": str(item.topic_id),
                "title": lesson.title,
                "reason_code": item.reason_code,
                "reason_text": item.reason_text,
                "basis": {
                    "pathway_item_id": str(item.id),
                    "lesson_id": str(lesson.id),
                    "reason_code": item.reason_code,
                    "pathway_created_at": _as_utc(item.created_at).isoformat(),
                },
            }
        )

    # ---- Priority 3: weakest topic ------------------------------------------------
    topic_averages = (
        db.execute(
            select(Assessment.topic_id, func.avg(AssessmentAttempt.score_pct))
            .join(Assessment, Assessment.id == AssessmentAttempt.assessment_id)
            .where(AssessmentAttempt.user_id == user.id)
            .group_by(Assessment.topic_id)
        )
        .all()
    )
    if topic_averages:
        weakest_topic_id, weakest_avg = min(topic_averages, key=lambda row: row[1])
        weakest_topic = db.get(Topic, weakest_topic_id)
        next_lesson = None
        if weakest_topic is not None:
            topic_lessons = (
                db.execute(
                    select(Lesson)
                    .where(Lesson.topic_id == weakest_topic_id, Lesson.is_approved.is_(True))
                    .order_by(Lesson.title)
                )
                .scalars()
                .all()
            )
            next_lesson = next((l for l in topic_lessons if l.id not in completed_ids), None)
        if next_lesson is not None:
            candidates.append(
                {
                    "priority": 3,
                    "kind": "start_lesson",
                    "lesson_id": str(next_lesson.id),
                    "topic_id": str(weakest_topic_id),
                    "title": next_lesson.title,
                    "reason_code": "weak_topic",
                    "reason_text": (
                        f"Your average in {weakest_topic.title} is {float(weakest_avg):.0f}% — "
                        "this lesson builds the missing foundation."
                    ),
                    "basis": {
                        "weakest_topic_id": str(weakest_topic_id),
                        "average_score_pct": round(float(weakest_avg), 2),
                        "lesson_id": str(next_lesson.id),
                    },
                }
            )

    # ---- Priority 4: fallback — first approved uncompleted lesson -------------------
    fallback_stmt = (
        select(Lesson)
        .join(Topic, Topic.id == Lesson.topic_id)
        .where(Lesson.is_approved.is_(True))
        .order_by(Topic.title, Lesson.title)
    )
    for lesson in db.execute(fallback_stmt).scalars().all():
        if lesson.id not in completed_ids:
            candidates.append(
                {
                    "priority": 4,
                    "kind": "start_lesson",
                    "lesson_id": str(lesson.id),
                    "topic_id": str(lesson.topic_id),
                    "title": lesson.title,
                    "reason_code": "get_started",
                    "reason_text": "Start your first EcoLearn lesson.",
                    "basis": {"lesson_id": str(lesson.id), "topic_id": str(lesson.topic_id)},
                }
            )
            break

    candidates.sort(key=lambda c: c["priority"])
    return candidates


@router.get("/coach/next")
def coach_next(
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Single highest-priority coaching action for the CURRENT user (deterministic)."""
    candidates = _compute_coaching(db, user)
    if not candidates:
        return {"status": "no_recommendation", "recommendation": None}
    return {"status": "ok", "recommendation": candidates[0]}


@router.get("/coach/reviews")
def coach_reviews(
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    """All due spaced reviews for the CURRENT user (same rule as coach priority 1)."""
    return [c for c in _compute_coaching(db, user) if c["kind"] == "review_quiz"]

# ------------------------------------------------------------------------------
# Lesson Studio (/studio): AI drafting + educator/admin review workflow
# ------------------------------------------------------------------------------

_STUDIO_SYSTEM_PROMPT = (
    "You draft EcoLearn lessons from the EDUCATOR-SUPPLIED SOURCE MATERIAL ONLY. "
    "Never invent statistics; if the source is insufficient set sufficient_source=false. "
    "Return ONLY a single JSON object - no markdown fences, no commentary - matching EXACTLY "
    "this contract (extra keys are forbidden everywhere):\n"
    '{"sufficient_source": bool, "en": <lesson>, "sw": <lesson>}\n'
    "Each <lesson> is:\n"
    '{"title": str, "learning_objective": str, "body_markdown": str, "source_url": str '
    "(must start with http - echo the educator's source_url or the source document's URL), "
    '"source_citation": str, "content_blocks": [<block>...], "assessment_questions": '
    "[<question> x exactly 3], \"misconception_check\": {\"claim\": str, \"verdict\": "
    '"myth"|"partly_true"|"true", "correction": str}, "reflection_prompt": str}\n'
    'Each <question> is {"prompt": str, "explanation": str, "options": [{"label": str, '
    '"is_correct": bool} x 3-4]} with EXACTLY ONE is_correct=true per question.\n'
    "Each <block> has a \"type\" field with EXACTLY these keys and no others:\n"
    '- {"type":"explanation_card","heading":str,"body":str}\n'
    '- {"type":"visual_card","heading":str,"stat":str,"stat_label":str,"body":str,"source":str}\n'
    '- {"type":"misconception_check","claim":str,"correction":str}\n'
    '- {"type":"reflection","prompt":str}\n'
    '- {"type":"predict_reveal","prompt":str,"reveal":str,"explanation":str}\n'
    '- {"type":"scenario_decision","situation":str,"options":[{"id":str,"label":str,"feedback":str} '
    '(at least 2)],"best_option_id":str (must equal one options[].id),"teaching_note":str}\n'
    '- {"type":"drag_sort","instruction":str,"categories":[{"id":str,"label":str} (at least 2)],'
    '"items":[{"id":str,"label":str,"correct_category_id":str (must equal one categories[].id),'
    '"explanation":str} (at least 3)]}\n'
    '- {"type":"calculation","title":str,"formula_kind":"electricity_co2e"|"waste_diverted_pct",'
    '"inputs":[{"key":str,"label":str,"unit":str,"default":number} (at least 1)],"note":str}\n'
    '- {"type":"quiz","title":str,"practice":true,"questions":[<question>...]}\n'
    '- {"type":"mission_link","title":str,"description":str,"challenge_domain":'
    '"education"|"waste"|"resources"|"campaign"}\n'
    "The sw lesson must be natural, simple Kiswahili (short sentences, everyday words, English "
    "gloss for technical terms on first use) with the same structure as the en lesson. Every "
    "statistic must come from the educator-supplied source material."
)

_DRAFT_STATUSES = ("draft", "in_review", "approved", "rejected")


def _rate_limit_detail(exc: AIRateLimitedError, settings) -> dict:
    return {
        "limit": exc.limit,
        "used": exc.used,
        "reset_at": exc.reset_at.isoformat(),
        "timezone": settings.ai_rate_limit_timezone,
    }


def _slugify_lesson_title(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", (value or "").lower()).strip("-")
    return slug or "lesson"


def _unique_lesson_slug(db: Session, base: str) -> str:
    """slug, slug-2, slug-3, ... first unused."""
    candidate = base
    suffix = 1
    while db.execute(select(Lesson.id).where(Lesson.slug == candidate)).scalar_one_or_none() is not None:
        suffix += 1
        candidate = f"{base}-{suffix}"
    return candidate


class StudioDraftCreateRequest(BaseModel):
    topic_id: UUID
    title: str = Field(min_length=1, max_length=200)
    source_material: str = Field(min_length=80)
    source_url: str = ""
    notes: str = ""


class StudioDraftUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    en_content: LanguageLessonContent | None = None
    sw_content: LanguageLessonContent | None = None


class StudioDecisionRequest(BaseModel):
    en_decision: Literal["approve", "reject", "skip"]
    sw_decision: Literal["approve", "reject", "skip"]
    note: str = ""


def _draft_summary(db: Session, draft: LessonDraft) -> dict:
    topic = db.get(Topic, draft.topic_id)
    return {
        "id": str(draft.id),
        "title": draft.title,
        "topic_id": str(draft.topic_id),
        "topic_title": topic.title if topic else None,
        "status": draft.status,
        "en_status": draft.en_status,
        "sw_status": draft.sw_status,
        "created_at": draft.created_at.isoformat() if draft.created_at else None,
    }


def _draft_detail(db: Session, draft: LessonDraft) -> dict:
    payload = _draft_summary(db, draft)
    payload.update(
        {
            "updated_at": draft.updated_at.isoformat() if draft.updated_at else None,
            "created_by": str(draft.created_by) if draft.created_by else None,
            "source_material": draft.source_material,
            "source_url": draft.source_url,
            "notes": draft.notes,
            "ai_generation_json": draft.ai_generation_json,
            "en_content": draft.en_content,
            "sw_content": draft.sw_content,
            "admin_note": draft.admin_note,
            "published_lesson_id": str(draft.published_lesson_id) if draft.published_lesson_id else None,
            "published_assessment_id": (
                str(draft.published_assessment_id) if draft.published_assessment_id else None
            ),
        }
    )
    return payload


def _get_draft_for_actor(db: Session, draft_id: UUID, user: AuthenticatedUser) -> LessonDraft:
    """Owner educators and admins only (IDOR guard)."""
    draft = db.get(LessonDraft, draft_id)
    if draft is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Draft not found.")
    if user.role != Role.ADMIN and draft.created_by != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You may only access your own drafts.",
        )
    return draft


@router.post("/studio/drafts", status_code=status.HTTP_201_CREATED)
def create_studio_draft(
    payload: StudioDraftCreateRequest,
    request: Request,
    user: AuthenticatedUser = Depends(require_roles(Role.EDUCATOR, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    """Draft a bilingual lesson from educator-supplied source material (governed AI call)."""
    settings = get_settings()
    topic = db.get(Topic, payload.topic_id)
    if topic is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Topic not found.")

    gateway: AIGateway = request.app.state.ai_gateway
    messages = [
        {"role": "system", "content": _STUDIO_SYSTEM_PROMPT},
        {
            "role": "user",
            "content": (
                f"Topic: {topic.title}\n"
                f"Draft title: {payload.title}\n"
                f"Educator notes: {payload.notes or '(none)'}\n\n"
                "EDUCATOR-SUPPLIED SOURCE MATERIAL (the ONLY permitted source):\n"
                f"{payload.source_material}"
            ),
        },
    ]

    parsed_holder: dict[str, StudioGenerationSchema] = {}

    def invoke():
        parsed, resp = gateway.generate_json(
            AITask.DEEP_REASONING_SYNTHESIS,
            messages,
            StudioGenerationSchema,
            temperature=0.2,
            max_tokens=5500,
        )
        parsed_holder["parsed"] = parsed
        return resp

    try:
        resp, _meta = AIGovernor().run(
            db,
            user=user,
            request=request,
            task=AITask.DEEP_REASONING_SYNTHESIS.value,
            scope="education_studio",
            payload_for_cache={
                "title": payload.title,
                "source_material_hash": hashlib.sha256(payload.source_material.encode("utf-8")).hexdigest(),
            },
            settings=settings,
            cacheable=False,
            invoke=invoke,
        )
    except AIRateLimitedError as exc:
        raise HTTPException(status_code=429, detail=_rate_limit_detail(exc, settings))
    except AIGatewayUnavailableError:
        raise HTTPException(
            status_code=503,
            detail="AI drafting is unavailable right now — no draft was created.",
        )
    except ValidationError:
        # Generation did not satisfy the strict schema: no draft is created.
        db.rollback()
        raise HTTPException(
            status_code=422,
            detail="AI generation failed schema validation — no draft was created.",
        )
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=503,
            detail="AI drafting is unavailable right now — no draft was created.",
        )

    parsed = parsed_holder.get("parsed")
    if parsed is None:  # pragma: no cover - defensive
        raise HTTPException(
            status_code=503,
            detail="AI drafting is unavailable right now — no draft was created.",
        )
    if not parsed.sufficient_source:
        raise HTTPException(
            status_code=422,
            detail="Source material is insufficient to draft a lesson — add more approved source text.",
        )

    now = datetime.now(timezone.utc)
    draft = LessonDraft(
        topic_id=topic.id,
        created_by=user.id,
        title=payload.title,
        status="draft",
        source_material=payload.source_material,
        source_url=payload.source_url,
        notes=payload.notes,
        # Full generation dump kept for source inspection.
        ai_generation_json={
            "sufficient_source": parsed.sufficient_source,
            "provider": resp.provider,
            "model": resp.model,
            "warnings": list(resp.warnings),
            "generated_at": now.isoformat(),
            "en": parsed.en.model_dump(),
            "sw": parsed.sw.model_dump(),
        },
        en_content=parsed.en.model_dump(),
        sw_content=parsed.sw.model_dump(),
        en_status="draft",
        sw_status="draft",
    )
    db.add(draft)
    db.flush()
    log_audit(
        db,
        actor_user_id=user.id,
        action="education.studio.draft_created",
        entity_type="lesson_draft",
        entity_id=str(draft.id),
        after_state={
            "title": draft.title,
            "topic_id": str(topic.id),
            "provider": resp.provider,
            "model": resp.model,
            "sufficient_source": parsed.sufficient_source,
        },
        request_id=getattr(request.state, "request_id", None),
    )
    db.commit()
    db.refresh(draft)
    return _draft_summary(db, draft)


@router.get("/studio/drafts")
def list_studio_drafts(
    status_filter: str | None = None,
    user: AuthenticatedUser = Depends(require_roles(Role.EDUCATOR, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> list[dict]:
    """Draft list: educators see their own drafts, admins see all. Newest first."""
    if status_filter is not None and status_filter not in _DRAFT_STATUSES:
        raise HTTPException(
            status_code=422,
            detail=f"status filter must be one of {list(_DRAFT_STATUSES)}.",
        )
    stmt = select(LessonDraft).order_by(desc(LessonDraft.created_at))
    if user.role != Role.ADMIN:
        stmt = stmt.where(LessonDraft.created_by == user.id)
    if status_filter is not None:
        stmt = stmt.where(LessonDraft.status == status_filter)
    return [_draft_summary(db, draft) for draft in db.execute(stmt).scalars().all()]


@router.get("/studio/drafts/{draft_id}")
def get_studio_draft(
    draft_id: UUID,
    user: AuthenticatedUser = Depends(require_roles(Role.EDUCATOR, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    """Full draft detail (incl. source material + AI generation dump) for owner/admin."""
    draft = _get_draft_for_actor(db, draft_id, user)
    return _draft_detail(db, draft)


@router.patch("/studio/drafts/{draft_id}")
def update_studio_draft(
    draft_id: UUID,
    payload: StudioDraftUpdateRequest,
    user: AuthenticatedUser = Depends(require_roles(Role.EDUCATOR, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    """Edit a draft. Owner educators only while status=draft; admins also in_review.

    Content of an APPROVED language is immovable (it is already published as an
    approved translation). Invalid LanguageLessonContent payloads are rejected
    with 422 by request validation.
    """
    draft = _get_draft_for_actor(db, draft_id, user)
    editable_statuses = {"draft", "in_review"} if user.role == Role.ADMIN else {"draft"}
    if draft.status not in editable_statuses:
        raise HTTPException(
            status_code=409,
            detail=f"Draft with status '{draft.status}' is not editable by your role.",
        )
    if payload.title is not None:
        draft.title = payload.title
    if payload.en_content is not None:
        if draft.en_status == "approved":
            raise HTTPException(
                status_code=409,
                detail="English content is approved and can no longer be edited.",
            )
        draft.en_content = payload.en_content.model_dump()
    if payload.sw_content is not None:
        if draft.sw_status == "approved":
            raise HTTPException(
                status_code=409,
                detail="Swahili content is approved and can no longer be edited.",
            )
        draft.sw_content = payload.sw_content.model_dump()
    db.commit()
    db.refresh(draft)
    return _draft_detail(db, draft)


@router.post("/studio/drafts/{draft_id}/submit")
def submit_studio_draft(
    draft_id: UUID,
    request: Request,
    user: AuthenticatedUser = Depends(require_roles(Role.EDUCATOR, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    """Owner/admin moves a draft from status=draft to status=in_review."""
    draft = _get_draft_for_actor(db, draft_id, user)
    if draft.status != "draft":
        raise HTTPException(
            status_code=409,
            detail=f"Only drafts with status 'draft' can be submitted (got '{draft.status}').",
        )
    draft.status = "in_review"
    log_audit(
        db,
        actor_user_id=user.id,
        action="education.studio.draft_submitted",
        entity_type="lesson_draft",
        entity_id=str(draft.id),
        after_state={"status": "in_review"},
        request_id=getattr(request.state, "request_id", None),
    )
    admins = (
        db.execute(
            select(User.id).where(User.role == Role.ADMIN.value, User.is_active.is_(True))
        )
        .scalars()
        .all()
    )
    for admin_id in admins:
        if admin_id == user.id:
            continue
        create_notification(
            db,
            recipient_user_id=admin_id,
            notification_type="studio_draft_submitted",
            title="Lesson draft awaiting review",
            message=f"A draft titled \"{draft.title}\" was submitted for per-language approval.",
            related_resource_type="lesson_draft",
            related_resource_id=str(draft.id),
        )
    db.commit()
    db.refresh(draft)
    return _draft_detail(db, draft)


@router.post("/studio/drafts/{draft_id}/decision")
def decide_studio_draft(
    draft_id: UUID,
    payload: StudioDecisionRequest,
    request: Request,
    user: AuthenticatedUser = Depends(require_roles(Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    """ADMIN ONLY per-language review decision (educators get 403 via require_roles).

    Approvals are validated for BOTH languages up-front so a conflict (an already
    approved translation would be overwritten) 409s atomically BEFORE any write.
    Approval materializes Lesson + LessonTranslation (+ Assessment once per draft)
    but NEVER mutates an existing published master lesson row.
    """
    draft = db.get(LessonDraft, draft_id)
    if draft is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Draft not found.")
    if draft.status != "in_review":
        raise HTTPException(
            status_code=409,
            detail=f"Decisions require status 'in_review' (got '{draft.status}').",
        )

    decisions = {"en": payload.en_decision, "sw": payload.sw_decision}
    now = datetime.now(timezone.utc)

    def validated_content(lang: str) -> LanguageLessonContent:
        raw = draft.en_content if lang == "en" else draft.sw_content
        try:
            return LanguageLessonContent.model_validate(raw)
        except (ValidationError, TypeError):
            raise HTTPException(
                status_code=422,
                detail=(
                    f"{lang.upper()} content failed schema validation — "
                    "fix the draft before approving."
                ),
            )

    # ---- Atomic up-front validation of BOTH requested approvals -----------------
    published_lesson = db.get(Lesson, draft.published_lesson_id) if draft.published_lesson_id else None
    for lang in ("en", "sw"):
        if decisions[lang] != "approve":
            continue
        validated_content(lang)
        if published_lesson is not None:
            existing = _get_translation(db, published_lesson.id, lang)
            if existing is not None and existing.is_approved:
                raise HTTPException(
                    status_code=409,
                    detail="Translation already approved — refusing to overwrite.",
                )
    # Master lesson rows and assessment questions always derive from the canonical
    # EN content, so it must be valid whenever an approval will materialize them.
    if any(decision == "approve" for decision in decisions.values()) and (
        published_lesson is None or draft.published_assessment_id is None
    ):
        validated_content("en")

    # ---- Per-language processing ---------------------------------------------------
    outcomes: dict[str, str] = {}
    for lang in ("en", "sw"):
        decision = decisions[lang]
        if decision == "skip":
            outcomes[lang] = "skipped"
            continue
        if decision == "reject":
            if lang == "en":
                draft.en_status = "rejected"
            else:
                draft.sw_status = "rejected"
            draft.admin_note = payload.note
            outcomes[lang] = "rejected"
            continue

        # ---- approve: ensure Lesson exists (never mutate a published master row)
        content = validated_content(lang)
        lesson = published_lesson
        if lesson is None:
            en_content = validated_content("en")
            lesson = Lesson(
                topic_id=draft.topic_id,
                slug=_unique_lesson_slug(db, _slugify_lesson_title(en_content.title)),
                title=en_content.title,
                body_markdown=en_content.body_markdown,
                source_ref=en_content.source_citation,
                is_approved=True,
                approved_by=user.id,
                estimated_minutes=10,
            )
            db.add(lesson)
            db.flush()
            draft.published_lesson_id = lesson.id
            published_lesson = lesson

        # ---- approve: upsert the approved translation
        translation = _get_translation(db, lesson.id, lang)
        content_blocks = [block.model_dump() for block in content.content_blocks]
        if translation is not None and translation.is_approved:
            # Pre-validated above; belt-and-braces refusal (never overwrite approved).
            raise HTTPException(
                status_code=409,
                detail="Translation already approved — refusing to overwrite.",
            )
        if translation is None:
            db.add(
                LessonTranslation(
                    lesson_id=lesson.id,
                    language_code=lang,
                    title=content.title,
                    body_markdown=content.body_markdown,
                    learning_objective=content.learning_objective,
                    content_blocks=content_blocks,
                    blocks_version=1,
                    source_url=content.source_url,
                    source_citation=content.source_citation,
                    is_approved=True,
                    approved_by=user.id,
                    approved_at=now,
                    version=1,
                )
            )
        else:
            translation.title = content.title
            translation.body_markdown = content.body_markdown
            translation.learning_objective = content.learning_objective
            translation.content_blocks = content_blocks
            translation.source_url = content.source_url
            translation.source_citation = content.source_citation
            translation.is_approved = True
            translation.approved_by = user.id
            translation.approved_at = now
            translation.version += 1
        if lang == "en":
            draft.en_status = "approved"
        else:
            draft.sw_status = "approved"
        outcomes[lang] = "approved"

    # ---- Assessment materialization (once per draft, English prompts per convention;
    # Swahili practice content lives in the translation blocks) ----------------------
    if any(outcome == "approved" for outcome in outcomes.values()) and draft.published_assessment_id is None:
        en_content = validated_content("en")
        assessment = Assessment(
            topic_id=draft.topic_id,
            title=f"Lesson Quiz: {en_content.title}",
            assessment_kind="quiz",
            pass_threshold_pct=70.0,
        )
        db.add(assessment)
        db.flush()
        for sort_order, question in enumerate(en_content.assessment_questions, start=1):
            question_row = Question(
                assessment_id=assessment.id,
                prompt=question.prompt,
                explanation=question.explanation,
                sort_order=sort_order,
            )
            db.add(question_row)
            db.flush()
            for option in question.options:
                db.add(
                    QuestionOption(
                        question_id=question_row.id,
                        label=option.label,
                        is_correct=option.is_correct,
                    )
                )
        draft.published_assessment_id = assessment.id

    # ---- Draft status: decided once BOTH languages have left 'draft' ----------------
    language_statuses = {"en": draft.en_status, "sw": draft.sw_status}
    if all(state != "draft" for state in language_statuses.values()):
        draft.status = (
            "approved" if any(state == "approved" for state in language_statuses.values()) else "rejected"
        )

    log_audit(
        db,
        actor_user_id=user.id,
        action="education.studio.draft_decision",
        entity_type="lesson_draft",
        entity_id=str(draft.id),
        after_state={
            "en_decision": payload.en_decision,
            "sw_decision": payload.sw_decision,
            "en_outcome": outcomes["en"],
            "sw_outcome": outcomes["sw"],
            "draft_status": draft.status,
            "en_status": draft.en_status,
            "sw_status": draft.sw_status,
            "published_lesson_id": str(draft.published_lesson_id) if draft.published_lesson_id else None,
            "published_assessment_id": (
                str(draft.published_assessment_id) if draft.published_assessment_id else None
            ),
            "note": payload.note,
        },
        request_id=getattr(request.state, "request_id", None),
    )
    db.commit()
    db.refresh(draft)
    return _draft_detail(db, draft)
