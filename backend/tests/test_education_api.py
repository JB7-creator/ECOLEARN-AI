"""Module 1 education API integration tests.

Covers topic catalogue, approved lesson discovery/reading, assessment discovery,
server-graded quiz attempts, learner-scoped progress, institution-scoped educator
analytics, and grounded assistant behaviour (provider, citations, fallback).
"""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import seed  # noqa: E402
from app.core.config import Settings  # noqa: E402
from app.core.models import (  # noqa: E402
    Assessment,
    Base,
    Institution,
    Lesson,
    Question,
    QuestionOption,
    Topic,
    User,
)
from app.core.security import AuthenticatedUser, Role  # noqa: E402
from app.modules.education.router import (  # noqa: E402
    AssessmentSubmitRequest,
    AssistantQueryRequest,
    cohort_progress,
    complete_lesson,
    get_assessment_for_learner,
    get_lesson,
    grounded_assistant,
    list_topic_assessments,
    list_topic_lessons,
    list_topics,
    my_progress,
    router,
    submit_assessment,
)
from app.services.ai_gateway import AIGateway, GatewayResponse  # noqa: E402


def _req(gateway=None):
    app_state = SimpleNamespace(
        storage_router=None,
        ai_gateway=gateway or AIGateway(Settings(app_env="test", ai_gateway_enabled=False)),
    )
    req_state = SimpleNamespace(request_id="req_test_edu_001")
    return SimpleNamespace(state=req_state, app=SimpleNamespace(state=app_state))


class _FakeGateway:
    def __init__(self, *, result=None, error: Exception | None = None, provider="gemini", model="gemini-3.1-flash-lite"):
        self.result = result
        self.error = error
        self.provider = provider
        self.model = model
        self.calls = 0

    def generate_json(self, task, messages, schema, *, temperature=0.0, max_tokens=800):
        self.calls += 1
        if self.error is not None:
            raise self.error
        # Honor the real GatewayResponse contract (AIGovernor records latency/token
        # telemetry from it after the governed call returns).
        resp = GatewayResponse(
            text="",
            provider=self.provider,
            model=self.model,
            task=task,
            latency_ms=12,
            attempted_providers=(self.provider,),
            fallback_used=False,
        )
        return self.result, resp


class EducationApiTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:", future=True)
        Base.metadata.create_all(self.engine)
        self.SessionLocal = sessionmaker(bind=self.engine, expire_on_commit=False)
        self.db = self.SessionLocal()
        # These tests assert baseline STARTER data (one quiz, three lessons). Isolate
        # them from any real curriculum files in seed_data/curriculum by pointing the
        # loader at an empty directory (restores the precondition they were authored under).
        self._curriculum_tmp = tempfile.TemporaryDirectory()
        self._original_curriculum_dir = seed.CURRICULUM_DIR
        seed.CURRICULUM_DIR = Path(self._curriculum_tmp.name)
        seed.seed_database(self.db, admin_email="admin@mnuc.ac.ke")

        self.inst_a = Institution(name="Campus A", code="CAMP_A")
        self.inst_b = Institution(name="Campus B", code="CAMP_B")
        self.db.add_all([self.inst_a, self.inst_b])
        self.db.commit()

        self.student = self._make_user("student1@a.ac.ke", Role.STUDENT, self.inst_a.id)
        self.student2 = self._make_user("student2@a.ac.ke", Role.STUDENT, self.inst_a.id)
        self.student_b = self._make_user("student1@b.ac.ke", Role.STUDENT, self.inst_b.id)
        self.educator_a = self._make_user("educator@a.ac.ke", Role.EDUCATOR, self.inst_a.id)
        self.educator_b = self._make_user("educator@b.ac.ke", Role.EDUCATOR, self.inst_b.id)
        self.educator_global = self._make_user("educator@none.ac.ke", Role.EDUCATOR, None)
        self.admin = self._make_user("admin2@a.ac.ke", Role.ADMIN, self.inst_a.id)

        self.topic = self.db.execute(select(Topic).where(Topic.slug == "waste-management")).scalar_one()
        self.lesson = self.db.execute(select(Lesson).where(Lesson.slug == "waste-segregation-basics")).scalar_one()
        self.quiz = self.db.execute(select(Assessment)).scalar_one()

    def tearDown(self):
        self.db.close()
        seed.CURRICULUM_DIR = self._original_curriculum_dir
        self._curriculum_tmp.cleanup()

    def _make_user(self, email: str, role: Role, institution_id) -> AuthenticatedUser:
        user = User(
            institution_id=institution_id,
            auth_provider="supabase",
            auth_subject=f"sub-{email}",
            email=email,
            full_name=email.split("@")[0].title(),
            role=role.value,
            is_active=True,
        )
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)
        return AuthenticatedUser(
            id=user.id,
            email=user.email,
            role=Role(user.role),
            is_active=user.is_active,
            auth_provider=user.auth_provider,
            auth_subject=user.auth_subject,
            institution_id=user.institution_id,
        )

    def _correct_option(self, question_id):
        return self.db.execute(
            select(QuestionOption).where(
                QuestionOption.question_id == question_id,
                QuestionOption.is_correct.is_(True),
            )
        ).scalar_one()

    def _wrong_option(self, question_id):
        return self.db.execute(
            select(QuestionOption).where(
                QuestionOption.question_id == question_id,
                QuestionOption.is_correct.is_(False),
            )
        ).scalars().first()

    # ------------------------------------------------------------------
    # Discovery / catalogue
    # ------------------------------------------------------------------
    def test_new_education_routes_are_registered(self):
        paths = {route.path for route in router.routes}
        self.assertIn("/api/education/topics", paths)
        self.assertIn("/api/education/topics/{topic_id}/lessons", paths)
        self.assertIn("/api/education/topics/{topic_id}/assessments", paths)
        self.assertIn("/api/education/lessons/{lesson_id}/complete", paths)
        self.assertIn("/api/education/assessments/{assessment_id}/submit", paths)
        self.assertIn("/api/education/progress", paths)
        self.assertIn("/api/education/cohort-progress", paths)
        self.assertIn("/api/education/assistant", paths)

    def test_topic_catalogue_returns_counts_for_approved_and_active_items(self):
        topics = list_topics(self.student, self.db)
        self.assertEqual(len(topics), 7)
        waste = next(t for t in topics if t["slug"] == "waste-management")
        self.assertEqual(waste["lesson_count"], 1)
        self.assertEqual(waste["assessment_count"], 1)
        self.assertEqual(waste["sdg_tags"], ["SDG 11", "SDG 12"])

        # Draft lessons and inactive assessments are excluded from the counts.
        self.db.add(
            Lesson(
                topic_id=self.topic.id,
                slug="draft-waste-lesson",
                title="Draft lesson",
                body_markdown="Draft",
                source_ref="Internal draft",
                is_approved=False,
            )
        )
        self.db.add(
            Assessment(
                topic_id=self.topic.id,
                title="Inactive quiz",
                assessment_kind="quiz",
                is_active=False,
            )
        )
        self.db.commit()
        waste = next(t for t in list_topics(self.student, self.db) if t["slug"] == "waste-management")
        self.assertEqual(waste["lesson_count"], 1)
        self.assertEqual(waste["assessment_count"], 1)

    def test_topic_lessons_lists_only_approved_lessons(self):
        draft = Lesson(
            topic_id=self.topic.id,
            slug="draft-waste-lesson",
            title="Draft lesson",
            body_markdown="Not ready",
            source_ref="Internal draft",
            is_approved=False,
        )
        self.db.add(draft)
        self.db.commit()

        rows = list_topic_lessons(self.topic.id, self.student, self.db)
        ids = {row["id"] for row in rows}
        self.assertIn(str(self.lesson.id), ids)
        self.assertNotIn(str(draft.id), ids)
        self.assertTrue(all(row["is_approved"] for row in rows))
        # Summaries must not ship the full lesson body.
        self.assertTrue(all("body_markdown" not in row for row in rows))

    def test_topic_lessons_unknown_topic_returns_404(self):
        with self.assertRaises(HTTPException) as ctx:
            list_topic_lessons(uuid4(), self.student, self.db)
        self.assertEqual(ctx.exception.status_code, 404)

    def test_lesson_reading_hides_unapproved_lessons_from_learners_but_allows_admin(self):
        draft = Lesson(
            topic_id=self.topic.id,
            slug="draft-waste-lesson",
            title="Draft lesson",
            body_markdown="Not ready",
            source_ref="Internal draft",
            is_approved=False,
        )
        self.db.add(draft)
        self.db.commit()

        with self.assertRaises(HTTPException) as ctx:
            get_lesson(draft.id, self.student, self.db)
        self.assertEqual(ctx.exception.status_code, 404)

        admin_view = get_lesson(draft.id, self.admin, self.db)
        self.assertEqual(admin_view["body_markdown"], "Not ready")

        lesson_view = get_lesson(self.lesson.id, self.student, self.db)
        self.assertEqual(lesson_view["title"], self.lesson.title)
        self.assertIn("estimated_minutes", lesson_view)

    def test_topic_assessments_lists_active_only_without_answer_keys(self):
        inactive = Assessment(
            topic_id=self.topic.id,
            title="Inactive quiz",
            assessment_kind="quiz",
            is_active=False,
        )
        self.db.add(inactive)
        self.db.commit()

        rows = list_topic_assessments(self.topic.id, self.student, self.db)
        ids = {row["id"] for row in rows}
        self.assertIn(str(self.quiz.id), ids)
        self.assertNotIn(str(inactive.id), ids)
        for row in rows:
            self.assertNotIn("questions", row)
            self.assertNotIn("options", row)
            self.assertNotIn("is_correct", row)
        waste_row = next(row for row in rows if row["id"] == str(self.quiz.id))
        self.assertEqual(waste_row["question_count"], 1)

    def test_topic_assessments_unknown_topic_returns_404(self):
        with self.assertRaises(HTTPException) as ctx:
            list_topic_assessments(uuid4(), self.student, self.db)
        self.assertEqual(ctx.exception.status_code, 404)

    # ------------------------------------------------------------------
    # Lesson completion + progress isolation
    # ------------------------------------------------------------------
    def test_lesson_completion_is_idempotent_and_scoped_to_current_user(self):
        first = complete_lesson(self.lesson.id, self.student, self.db)
        self.assertTrue(first["completed"])
        self.assertIsNotNone(first["completed_at"])
        second = complete_lesson(self.lesson.id, self.student, self.db)
        self.assertEqual(second["completed_at"], first["completed_at"])

        self.assertEqual(my_progress(self.student, self.db)["completed_lessons"], 1)
        self.assertEqual(
            my_progress(self.student, self.db)["completed_lesson_ids"],
            [str(self.lesson.id)],
        )
        # Another learner's progress is untouched.
        self.assertEqual(my_progress(self.student2, self.db)["completed_lessons"], 0)
        self.assertEqual(my_progress(self.student2, self.db)["completed_lesson_ids"], [])

    def test_lesson_completion_rejects_unapproved_or_unknown_lesson(self):
        draft = Lesson(
            topic_id=self.topic.id,
            slug="draft-waste-lesson",
            title="Draft lesson",
            body_markdown="Not ready",
            source_ref="Internal draft",
            is_approved=False,
        )
        self.db.add(draft)
        self.db.commit()
        with self.assertRaises(HTTPException) as ctx:
            complete_lesson(draft.id, self.student, self.db)
        self.assertEqual(ctx.exception.status_code, 404)
        with self.assertRaises(HTTPException) as ctx2:
            complete_lesson(uuid4(), self.student, self.db)
        self.assertEqual(ctx2.exception.status_code, 404)

    def test_progress_only_returns_own_attempts_and_pathway(self):
        question = self.db.execute(select(Question).where(Question.assessment_id == self.quiz.id)).scalar_one()
        wrong = self._wrong_option(question.id)
        submit_assessment(
            self.quiz.id,
            AssessmentSubmitRequest(answers={str(question.id): str(wrong.id)}),
            self.student,
            self.db,
        )
        submit_assessment(
            self.quiz.id,
            AssessmentSubmitRequest(answers={str(question.id): str(wrong.id)}),
            self.student2,
            self.db,
        )

        student_progress = my_progress(self.student, self.db)
        self.assertEqual(len(student_progress["attempts"]), 1)
        self.assertEqual(student_progress["attempts"][0]["assessment_title"], self.quiz.title)
        self.assertEqual(len(student_progress["recommended_pathway"]), 1)
        self.assertEqual(student_progress["recommended_pathway"][0]["lesson_title"], self.lesson.title)

        student2_progress = my_progress(self.student2, self.db)
        self.assertEqual(len(student2_progress["attempts"]), 1)
        self.assertNotEqual(
            student2_progress["attempts"][0]["id"],
            student_progress["attempts"][0]["id"],
        )

    # ------------------------------------------------------------------
    # Assessment discovery + submission
    # ------------------------------------------------------------------
    def test_assessment_payload_never_exposes_is_correct(self):
        dto = get_assessment_for_learner(self.quiz.id, self.student, self.db)
        self.assertNotIn("is_correct", str(dto))
        for question in dto["questions"]:
            for option in question["options"]:
                self.assertEqual(set(option.keys()), {"id", "label"})

    def test_invalid_answer_ids_are_scored_wrong_without_crashing(self):
        question = self.db.execute(select(Question).where(Question.assessment_id == self.quiz.id)).scalar_one()
        result = submit_assessment(
            self.quiz.id,
            AssessmentSubmitRequest(
                answers={
                    str(question.id): "not-a-uuid",
                    str(uuid4()): "also-not-a-uuid",
                }
            ),
            self.student,
            self.db,
        )
        self.assertEqual(result["score_pct"], 0.0)
        self.assertEqual(result["correct_count"], 0)
        self.assertFalse(result["passed"])
        self.assertEqual(result["total_questions"], 1)
        self.assertEqual(len(result["recommended_lessons"]), 1)
        self.assertNotIn("is_correct", str(result))

    def test_successful_quiz_returns_result_and_no_recommendations(self):
        question = self.db.execute(select(Question).where(Question.assessment_id == self.quiz.id)).scalar_one()
        correct = self._correct_option(question.id)
        result = submit_assessment(
            self.quiz.id,
            AssessmentSubmitRequest(answers={str(question.id): str(correct.id)}),
            self.student,
            self.db,
        )
        self.assertEqual(result["score_pct"], 100.0)
        self.assertEqual(result["correct_count"], 1)
        self.assertTrue(result["passed"])
        self.assertEqual(result["recommended_lessons"], [])
        self.assertEqual(result["assessment_title"], self.quiz.title)
        self.assertIn("submitted_at", result)

    def test_failed_quiz_recommendations_are_not_duplicated_on_retry(self):
        question = self.db.execute(select(Question).where(Question.assessment_id == self.quiz.id)).scalar_one()
        wrong = self._wrong_option(question.id)
        for _ in range(2):
            submit_assessment(
                self.quiz.id,
                AssessmentSubmitRequest(answers={str(question.id): str(wrong.id)}),
                self.student,
                self.db,
            )
        progress = my_progress(self.student, self.db)
        self.assertEqual(len(progress["attempts"]), 2)
        self.assertEqual(len(progress["recommended_pathway"]), 1)

    # ------------------------------------------------------------------
    # Educator cohort analytics
    # ------------------------------------------------------------------
    def test_cohort_progress_is_scoped_to_callers_institution(self):
        question = self.db.execute(select(Question).where(Question.assessment_id == self.quiz.id)).scalar_one()
        wrong = self._wrong_option(question.id)
        for _ in range(2):
            submit_assessment(
                self.quiz.id,
                AssessmentSubmitRequest(answers={str(question.id): str(wrong.id)}),
                self.student,
                self.db,
            )
        submit_assessment(
            self.quiz.id,
            AssessmentSubmitRequest(answers={str(question.id): str(wrong.id)}),
            self.student_b,
            self.db,
        )

        campus_a = cohort_progress(self.educator_a, self.db)
        self.assertTrue(campus_a["institution_scoped"])
        self.assertEqual(campus_a["total_attempts"], 2)
        self.assertEqual(campus_a["learners_assessed"], 1)
        self.assertEqual(campus_a["average_score_pct"], 0.0)
        self.assertEqual(campus_a["status"], "ok")

        campus_b = cohort_progress(self.educator_b, self.db)
        self.assertTrue(campus_b["institution_scoped"])
        self.assertEqual(campus_b["total_attempts"], 1)
        self.assertEqual(campus_b["learners_assessed"], 1)

    def test_cohort_progress_without_institution_never_returns_global_data(self):
        question = self.db.execute(select(Question).where(Question.assessment_id == self.quiz.id)).scalar_one()
        wrong = self._wrong_option(question.id)
        submit_assessment(
            self.quiz.id,
            AssessmentSubmitRequest(answers={str(question.id): str(wrong.id)}),
            self.student,
            self.db,
        )
        result = cohort_progress(self.educator_global, self.db)
        self.assertFalse(result["institution_scoped"])
        self.assertEqual(result["status"], "no_institution_scope")
        self.assertEqual(result["total_attempts"], 0)
        self.assertIsNone(result["average_score_pct"])
        self.assertIsNone(result["pass_rate_pct"])

    def test_cohort_progress_denies_students(self):
        dependency = cohort_progress.__defaults__[0]  # Depends(require_roles(...))
        checker = dependency.dependency
        with self.assertRaises(HTTPException) as ctx:
            checker(self.student)
        self.assertEqual(ctx.exception.status_code, 403)

    # ------------------------------------------------------------------
    # Grounded assistant
    # ------------------------------------------------------------------
    def test_assistant_declines_when_no_approved_source_matches(self):
        result = grounded_assistant(
            AssistantQueryRequest(question="What is the capital of Mars?"),
            _req(),
            self.student,
            self.db,
        )
        self.assertFalse(result["grounded"])
        self.assertEqual(result["mode"], "declined_no_approved_source")
        self.assertEqual(result["citations"], [])

    def test_assistant_uses_extractive_fallback_when_no_provider_configured(self):
        result = grounded_assistant(
            AssistantQueryRequest(question="Why is waste classification not recycling?"),
            _req(),
            self.student,
            self.db,
        )
        self.assertTrue(result["grounded"])
        self.assertEqual(result["mode"], "extractive_fallback")
        self.assertNotIn("provider", result)
        self.assertGreater(len(result["citations"]), 0)
        self.assertEqual(result["citations"][0]["lesson_id"], str(self.lesson.id))

    def test_assistant_falls_back_when_provider_times_out(self):
        gateway = _FakeGateway(error=TimeoutError("provider timed out"))
        result = grounded_assistant(
            AssistantQueryRequest(question="Why is waste classification not recycling?"),
            _req(gateway),
            self.student,
            self.db,
        )
        self.assertEqual(gateway.calls, 1)
        self.assertTrue(result["grounded"])
        self.assertEqual(result["mode"], "extractive_fallback")
        self.assertGreater(len(result["citations"]), 0)

    def test_assistant_returns_provider_and_verified_citations_on_grounded_answer(self):
        parsed = SimpleNamespace(
            answer="Classification guides sorting, not recovery.",
            cited_lesson_ids=[str(self.lesson.id)],
        )
        gateway = _FakeGateway(result=parsed, provider="gemini", model="gemini-3.1-flash-lite")
        result = grounded_assistant(
            AssistantQueryRequest(question="Why is waste classification not recycling?"),
            _req(gateway),
            self.student,
            self.db,
        )
        self.assertTrue(result["grounded"])
        self.assertEqual(result["mode"], "grounded_llm")
        self.assertEqual(result["provider"], "gemini")
        self.assertEqual(result["model"], "gemini-3.1-flash-lite")
        self.assertEqual(result["answer"], parsed.answer)
        self.assertEqual(len(result["citations"]), 1)
        self.assertEqual(result["citations"][0]["lesson_id"], str(self.lesson.id))
        self.assertEqual(result["citations"][0]["source_ref"], self.lesson.source_ref)

    def test_assistant_strips_unverified_citations_by_falling_back(self):
        parsed = SimpleNamespace(
            answer="Invented citation.",
            cited_lesson_ids=[str(self.lesson.id), str(uuid4())],
        )
        gateway = _FakeGateway(result=parsed, provider="groq", model="openai/gpt-oss-120b")
        result = grounded_assistant(
            AssistantQueryRequest(question="Why is waste classification not recycling?"),
            _req(gateway),
            self.student,
            self.db,
        )
        self.assertEqual(result["mode"], "extractive_fallback")
        self.assertTrue(result["grounded"])
        self.assertNotIn("provider", result)
        self.assertEqual(result["citations"][0]["lesson_id"], str(self.lesson.id))

    def test_assistant_can_use_openrouter_or_nvidia_provider_via_gateway(self):
        parsed = SimpleNamespace(
            answer="Grounded answer.",
            cited_lesson_ids=[str(self.lesson.id)],
        )
        for provider in ("openrouter", "nvidia", "groq"):
            gateway = _FakeGateway(result=parsed, provider=provider, model=f"{provider}-model")
            # Distinct question per provider: identical (action, question) requests are
            # now response-cached by AIGovernor, so a repeated payload serves the
            # first provider's cached answer by design.
            result = grounded_assistant(
                AssistantQueryRequest(question=f"Why is waste classification not recycling? ({provider})"),
                _req(gateway),
                self.student,
                self.db,
            )
            self.assertEqual(result["provider"], provider)
            self.assertEqual(result["mode"], "grounded_llm")


if __name__ == "__main__":
    unittest.main()
