"""Module 1: Sustainability Education & Grounded Learning Assistant API."""

from __future__ import annotations

import re
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, select, text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import AuthenticatedUser, Role, get_current_user, require_roles
from app.modules.education.models import (
    Assessment,
    AssessmentAttempt,
    Lesson,
    PathwayItem,
    Question,
    QuestionOption,
    Topic,
    UserLessonProgress,
)
from app.services.ai_gateway import (
    AIGateway,
    AIGatewayUnavailableError,
    AITask,
    verify_lesson_citations,
)

router = APIRouter(prefix="/api/education", tags=["education"])


class AssessmentSubmitRequest(BaseModel):
    answers: dict[str, str]  # question_id -> option_id


class AssistantQueryRequest(BaseModel):
    question: str = Field(min_length=3, max_length=600)


class AssistantStructuredOutput(BaseModel):
    answer: str
    cited_lesson_ids: list[str] = Field(default_factory=list)


def _retrieve_approved_lessons(db: Session, query: str, limit: int = 4) -> list[Lesson]:
    """Use Postgres tsvector FTS when on PostgreSQL; safe keyword match fallback on SQLite."""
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
        if not ids:
            return []
        return list(db.execute(select(Lesson).where(Lesson.id.in_(ids))).scalars().all())

    # Portable stopword-filtered keyword scoring fallback for SQLite unit tests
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
    candidates = list(db.execute(select(Lesson).where(Lesson.is_approved.is_(True))).scalars().all())
    scored: list[tuple[int, Lesson]] = []
    for lesson in candidates:
        tokens = set(re.findall(r"[a-z0-9]+", f"{lesson.title} {lesson.body_markdown}".lower()))
        hits = sum(1 for t in terms if t in tokens)
        if hits > 0:
            scored.append((hits, lesson))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [lesson for _, lesson in scored[:limit]]


@router.get("/topics")
def list_topics(_: AuthenticatedUser = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.execute(select(Topic).order_by(Topic.title)).scalars().all()
    return [
        {"id": str(t.id), "slug": t.slug, "title": t.title, "description": t.description, "sdg_tags": t.sdg_tags}
        for t in rows
    ]


@router.get("/lessons/{lesson_id}")
def get_lesson(
    lesson_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    lesson = db.get(Lesson, lesson_id)
    if lesson is None or (not lesson.is_approved and user.role != Role.ADMIN):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Approved lesson not found.")
    return {
        "id": str(lesson.id),
        "topic_id": str(lesson.topic_id),
        "slug": lesson.slug,
        "title": lesson.title,
        "body_markdown": lesson.body_markdown,
        "source_ref": lesson.source_ref,
        "is_approved": lesson.is_approved,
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
        if chosen_id:
            opt = db.execute(
                select(QuestionOption).where(
                    QuestionOption.id == UUID(chosen_id),
                    QuestionOption.question_id == q.id,
                )
            ).scalar_one_or_none()
            if opt and opt.is_correct:
                correct += 1

    total = len(questions)
    score_pct = round((correct / total) * 100.0, 2)
    passed = score_pct >= assessment.pass_threshold_pct

    attempt = AssessmentAttempt(
        user_id=user.id,
        assessment_id=assessment.id,
        score_pct=score_pct,
        correct_count=correct,
        total_questions=total,
        passed=passed,
        answers_json=payload.answers,
        submitted_at=datetime.now(timezone.utc),
    )
    db.add(attempt)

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

    db.commit()
    return {
        "attempt_id": str(attempt.id),
        "score_pct": score_pct,
        "correct_count": correct,
        "total_questions": total,
        "passed": passed,
        "recommended_lessons": recommended_lessons,
    }


@router.get("/progress")
def my_progress(user: AuthenticatedUser = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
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
    completed_count = (
        db.execute(
            select(func.count(UserLessonProgress.id)).where(
                UserLessonProgress.user_id == user.id, UserLessonProgress.completed.is_(True)
            )
        ).scalar()
        or 0
    )
    return {
        "completed_lessons": completed_count,
        "attempts": [
            {"id": str(a.id), "assessment_id": str(a.assessment_id), "score_pct": a.score_pct, "passed": a.passed}
            for a in attempts
        ],
        "recommended_pathway": [
            {"lesson_id": str(p.lesson_id), "reason_code": p.reason_code, "reason_text": p.reason_text}
            for p in pathways
        ],
    }


@router.get("/cohort-progress")
def cohort_progress(
    _: AuthenticatedUser = Depends(require_roles(Role.EDUCATOR, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    """Educator-scoped analytics (NOT full institutional dashboard!)."""
    total_attempts = db.execute(select(func.count(AssessmentAttempt.id))).scalar() or 0
    avg_score = db.execute(select(func.avg(AssessmentAttempt.score_pct))).scalar()
    passed_count = (
        db.execute(select(func.count(AssessmentAttempt.id)).where(AssessmentAttempt.passed.is_(True))).scalar() or 0
    )
    return {
        "total_attempts": total_attempts,
        "average_score_pct": round(float(avg_score), 2) if avg_score is not None else None,
        "pass_rate_pct": round((passed_count / total_attempts) * 100.0, 2) if total_attempts > 0 else None,
        "status": "ok" if total_attempts > 0 else "no_attempts_yet",
    }


@router.post("/assistant")
def grounded_assistant(
    payload: AssistantQueryRequest,
    request: Request,
    _: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    lessons = _retrieve_approved_lessons(db, payload.question, limit=4)
    if not lessons:
        return {
            "grounded": False,
            "mode": "declined_no_approved_source",
            "answer": "I don't have an approved EcoLearn AI lesson covering that topic yet.",
            "citations": [],
        }

    allowed_ids = {str(lesson.id) for lesson in lessons}
    lesson_map = {str(lesson.id): lesson for lesson in lessons}
    context_block = "\n\n".join(
        f"[lesson_id={lesson.id}] {lesson.title}\n{lesson.body_markdown}\nSource: {lesson.source_ref}"
        for lesson in lessons
    )

    gateway: AIGateway = request.app.state.ai_gateway
    try:
        parsed, resp = gateway.generate_json(
            AITask.GROUNDED_RAG_EXPLAIN,
            [
                {
                    "role": "system",
                    "content": (
                        "Answer ONLY using the approved lessons provided below. "
                        "Do not invent statistics, facts, or external citations. "
                        "Return JSON: {\"answer\": string, \"cited_lesson_ids\": [string]}."
                    ),
                },
                {
                    "role": "user",
                    "content": f"Approved lessons:\n{context_block}\n\nStudent question: {payload.question}",
                },
            ],
            AssistantStructuredOutput,
            temperature=0.1,
            max_tokens=500,
        )
        check = verify_lesson_citations(parsed.cited_lesson_ids, allowed_ids)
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
    except (AIGatewayUnavailableError, Exception):
        pass

    # Deterministic grounded fallback (zero hallucination!)
    primary = lessons[0]
    return {
        "grounded": True,
        "mode": "extractive_fallback",
        "answer": f"From approved lesson '{primary.title}': {primary.body_markdown}",
        "citations": [
            {"lesson_id": str(l.id), "title": l.title, "source_ref": l.source_ref} for l in lessons[:2]
        ],
    }
