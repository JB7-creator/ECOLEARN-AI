"""Tutor action tests for the grounded assistant (Slice 2 education intelligence).

Self-contained (no conftest), in-memory SQLite, direct-call pattern with a fake
gateway that CAPTURES the prompt messages. Covers per-action prompt construction,
on_topic honest declines, retrieval declines, practice-quiz labeling with zero
assessment_attempts writes, rate limiting (429 with reset_at), gateway-disabled
extractive fallback with zero quota, Swahili gating on unapproved translations,
citation stripping, and Swahili-aware retrieval.
"""

from __future__ import annotations

import json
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
import app.modules.education.router as education_router  # noqa: E402
from app.core.config import Settings  # noqa: E402
from app.core.models import (  # noqa: E402
    AssessmentAttempt,
    Base,
    Institution,
    Lesson,
    User,
)
from app.core.security import AuthenticatedUser, Role  # noqa: E402
from app.modules.ai.models import AIDailyUsageModel  # noqa: E402
from app.modules.ai.service import reserve_daily_slot  # noqa: E402
from app.modules.education.models import LessonTranslation  # noqa: E402
from app.modules.education.router import (  # noqa: E402
    AssistantQueryRequest,
    _retrieve_approved_lessons,
    grounded_assistant,
)
from app.services.ai_gateway import AIGatewayUnavailableError, GatewayResponse  # noqa: E402


def _enabled_settings(**overrides) -> Settings:
    base = dict(app_env="test", ai_gateway_enabled=True, ai_daily_limit_student=50)
    base.update(overrides)
    return Settings(**base)


def _disabled_settings() -> Settings:
    return Settings(app_env="test", ai_gateway_enabled=False)


def _req(gateway) -> SimpleNamespace:
    app_state = SimpleNamespace(storage_router=None, ai_gateway=gateway)
    req_state = SimpleNamespace(request_id="req_test_tutor_001")
    return SimpleNamespace(state=req_state, app=SimpleNamespace(state=app_state))


class _CapturingGateway:
    """Fake gateway: captures messages, returns a structured answer."""

    def __init__(self, *, answer="Grounded answer.", cited_lesson_ids=None, on_topic=True,
                 provider="gemini", model="gemini-3.1-flash-lite", error: Exception | None = None):
        self.answer = answer
        self.cited_lesson_ids = cited_lesson_ids if cited_lesson_ids is not None else []
        self.on_topic = on_topic
        self.provider = provider
        self.model = model
        self.error = error
        self.calls = 0
        self.captured_messages: list[list[dict]] = []

    def generate_json(self, task, messages, schema, *, temperature=0.0, max_tokens=800):
        self.calls += 1
        self.captured_messages.append([dict(m) for m in messages])
        if self.error is not None:
            raise self.error
        parsed = SimpleNamespace(
            answer=self.answer,
            cited_lesson_ids=list(self.cited_lesson_ids),
            on_topic=self.on_topic,
        )
        resp = GatewayResponse(
            text=json.dumps({"answer": self.answer, "cited_lesson_ids": self.cited_lesson_ids,
                             "on_topic": self.on_topic}),
            provider=self.provider,
            model=self.model,
            task=task,
            latency_ms=15,
            attempted_providers=(self.provider,),
            fallback_used=False,
        )
        return parsed, resp


class TutorActionsTest(unittest.TestCase):
    def setUp(self):
        self._curriculum_tmp = tempfile.TemporaryDirectory()
        self._original_curriculum_dir = seed.CURRICULUM_DIR
        seed.CURRICULUM_DIR = Path(self._curriculum_tmp.name)

        self.settings = _enabled_settings()
        # The endpoint resolves settings via get_settings(); patch the router-level
        # import so tests fully control governance behaviour.
        self._original_get_settings = education_router.get_settings
        education_router.get_settings = lambda: self.settings

        self.engine = create_engine("sqlite:///:memory:", future=True)
        Base.metadata.create_all(self.engine)
        self.SessionLocal = sessionmaker(bind=self.engine, expire_on_commit=False)
        self.db = self.SessionLocal()
        seed.seed_database(self.db, admin_email="admin@mnuc.ac.ke")

        self.inst = Institution(name="Campus A", code="CAMP_A")
        self.db.add(self.inst)
        self.db.commit()

        self.student = self._make_user("student@a.ac.ke", Role.STUDENT)
        self.lesson = self.db.execute(
            select(Lesson).where(Lesson.slug == "waste-segregation-basics")
        ).scalar_one()
        self.sw_body = "Mwili wa somo kwa Kiswahili: utenganishaji wa taka ni wajibu wa kisheria."
        self._add_translation(
            language_code="sw", title="Somo: Utenganishaji", body=self.sw_body, is_approved=True
        )

    def tearDown(self):
        education_router.get_settings = self._original_get_settings
        self.db.close()
        self.engine.dispose()
        seed.CURRICULUM_DIR = self._original_curriculum_dir
        self._curriculum_tmp.cleanup()

    def _make_user(self, email: str, role: Role) -> AuthenticatedUser:
        user = User(
            institution_id=self.inst.id,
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

    def _add_translation(self, *, language_code: str, title: str, body: str, is_approved: bool):
        translation = LessonTranslation(
            lesson_id=self.lesson.id,
            language_code=language_code,
            title=title,
            body_markdown=body,
            learning_objective="Objective",
            content_blocks=None,
            source_url="https://example.org/source",
            source_citation="Test citation",
            is_approved=is_approved,
            version=1,
        )
        self.db.add(translation)
        self.db.commit()
        self.db.refresh(translation)
        return translation

    def _ask(self, gateway, *, question="Why is waste classification not recycling?",
             action="ask", lesson_id=None):
        return grounded_assistant(
            AssistantQueryRequest(question=question, action=action, lesson_id=lesson_id),
            _req(gateway),
            self.student,
            self.db,
        )

    # ------------------------------------------------------------------
    # Per-action prompt construction
    # ------------------------------------------------------------------
    def test_action_instructions_embedded_in_prompts_with_lesson_grounding(self):
        cases = {
            "hint": "Give a hint that guides reasoning without revealing the final answer; "
                    "end with a question back to the learner.",
            "explain_simply": "Explain in plain language with short sentences",
            "example": "exactly one concrete Kenyan campus example",
            "swahili": "Jibu kwa Kiswahili sanifu. Tumia tu maudhui ya somo lililoidhinishwa hapa chini.",
        }
        for action, expected_instruction in cases.items():
            gateway = _CapturingGateway(answer="OK", cited_lesson_ids=[str(self.lesson.id)])
            result = self._ask(gateway, action=action, lesson_id=self.lesson.id)
            self.assertEqual(result["mode"], "grounded_llm", msg=action)
            self.assertEqual(gateway.calls, 1, msg=action)
            sent = gateway.captured_messages[0]
            system_content = sent[0]["content"]
            user_content = sent[1]["content"]
            self.assertIn(expected_instruction, system_content, msg=action)
            # The approved sw translation grounds the swahili action; en master otherwise.
            if action == "swahili":
                self.assertIn(self.sw_body, user_content)
            else:
                self.assertIn(self.lesson.body_markdown, user_content)

    def test_quiz_me_action_requests_labeled_practice_and_writes_no_attempts(self):
        gateway = _CapturingGateway(
            answer="Practice — not graded. These do not affect your assessment record.\n1) ...",
            cited_lesson_ids=[str(self.lesson.id)],
        )
        result = self._ask(gateway, action="quiz_me", lesson_id=self.lesson.id)
        self.assertEqual(result["mode"], "grounded_llm")
        system_content = gateway.captured_messages[0][0]["content"]
        self.assertIn("Practice — not graded. These do not affect your assessment record.", system_content)
        self.assertIn("1-2 practice questions FROM the lesson content", system_content)
        # CRITICAL: practice quizzes never touch the official assessment record.
        self.assertEqual(self.db.execute(select(AssessmentAttempt)).scalars().all(), [])

    def test_ask_action_keeps_core_grounding_instruction(self):
        gateway = _CapturingGateway(answer="OK", cited_lesson_ids=[str(self.lesson.id)])
        self._ask(gateway, action="ask", lesson_id=self.lesson.id)
        system_content = gateway.captured_messages[0][0]["content"]
        self.assertIn("Answer ONLY using the approved lesson content provided below", system_content)
        self.assertIn("Do not invent statistics", system_content)

    # ------------------------------------------------------------------
    # Honest declines
    # ------------------------------------------------------------------
    def test_on_topic_false_declines_without_surfacing_model_text(self):
        model_answer = "THE MODEL INVENTED THIS SENTENCE AND MUST NEVER BE SHOWN."
        gateway = _CapturingGateway(answer=model_answer, cited_lesson_ids=[str(self.lesson.id)],
                                    on_topic=False)
        result = self._ask(gateway, lesson_id=self.lesson.id)
        self.assertFalse(result["grounded"])
        self.assertEqual(result["mode"], "declined_outside_approved_knowledge")
        self.assertNotIn(model_answer, result["answer"])
        self.assertEqual(result["citations"], [])

    def test_no_lessons_and_no_lesson_id_declines_with_no_approved_source(self):
        gateway = _CapturingGateway(answer="whatever")
        result = self._ask(gateway, question="What is the capital of Mars?")
        self.assertFalse(result["grounded"])
        self.assertEqual(result["mode"], "declined_no_approved_source")
        self.assertEqual(gateway.calls, 0)  # never called the model

    def test_swahili_action_without_approved_sw_translation_declines_honestly(self):
        # Revoke the approved sw translation seeded in setUp (unique per lesson+lang).
        translation = self.db.execute(
            select(LessonTranslation).where(LessonTranslation.lesson_id == self.lesson.id)
        ).scalar_one()
        translation.is_approved = False
        translation.approved_at = None
        self.db.commit()
        gateway = _CapturingGateway(answer="should not be called")
        result = self._ask(gateway, action="swahili", lesson_id=self.lesson.id)
        self.assertEqual(result["mode"], "declined_no_approved_source")
        self.assertIn("approved Swahili version", result["answer"])
        self.assertEqual(gateway.calls, 0)

    def test_unapproved_sw_translation_is_never_used_as_swahili_grounding(self):
        marker = "UNAPPROVED-SWAHILI-GROUNDING-MARKER"
        translation = self.db.execute(
            select(LessonTranslation).where(LessonTranslation.lesson_id == self.lesson.id)
        ).scalar_one()
        translation.is_approved = False
        translation.approved_at = None
        translation.title = "Tafsiri mpya"
        translation.body_markdown = marker
        self.db.commit()
        gateway = _CapturingGateway(answer="OK")
        result = self._ask(gateway, action="swahili", lesson_id=self.lesson.id)
        self.assertEqual(result["mode"], "declined_no_approved_source")
        self.assertNotIn(marker, str(result))

    # ------------------------------------------------------------------
    # Governance: rate limits, disabled gateway, citations
    # ------------------------------------------------------------------
    def test_rate_limited_request_maps_to_http_429_with_reset_details(self):
        # A 1-request student limit, exhausted up front.
        self.settings = _enabled_settings(ai_daily_limit_student=1)
        reserve_daily_slot(
            self.db, user_id=self.student.id, role="student", settings=self.settings
        )
        self.db.commit()
        gateway = _CapturingGateway(answer="never called")
        with self.assertRaises(HTTPException) as ctx:
            self._ask(gateway, lesson_id=self.lesson.id)
        self.assertEqual(ctx.exception.status_code, 429)
        detail = ctx.exception.detail
        self.assertEqual(detail["limit"], 1)
        self.assertEqual(detail["used"], 1)
        self.assertIn("reset_at", detail)
        self.assertIn("T", detail["reset_at"])
        self.assertEqual(detail["timezone"], self.settings.ai_rate_limit_timezone)
        self.assertEqual(gateway.calls, 0)  # never invoked

    def test_gateway_disabled_keeps_extractive_fallback_and_consumes_zero_quota(self):
        self.settings = _disabled_settings()
        # A REAL disabled gateway raises AIGatewayUnavailableError on generate —
        # exactly what the governor short-circuit path expects.
        gateway = _CapturingGateway(answer="should never be called",
                                    error=AIGatewayUnavailableError("External AI gateway is disabled.", attempted=[]))
        result = self._ask(gateway, lesson_id=self.lesson.id)
        self.assertEqual(result["mode"], "extractive_fallback")
        self.assertTrue(result["grounded"])
        self.assertGreater(len(result["citations"]), 0)
        self.assertEqual(result["citations"][0]["lesson_id"], str(self.lesson.id))
        self.assertNotIn("provider", result)
        # The governor's disabled short-circuit still runs invoke() — the disabled
        # gateway is what raises AIGatewayUnavailableError that triggers the fallback.
        self.assertEqual(gateway.calls, 1)
        # Zero quota consumed and zero telemetry written.
        usage = self.db.execute(
            select(AIDailyUsageModel).where(AIDailyUsageModel.user_id == self.student.id)
        ).scalar_one_or_none()
        self.assertIsNone(usage)

    def test_unverified_citations_still_fall_back_extractively(self):
        gateway = _CapturingGateway(
            answer="Answer with an invented citation.",
            cited_lesson_ids=[str(self.lesson.id), str(uuid4())],
        )
        result = self._ask(gateway, lesson_id=self.lesson.id)
        self.assertEqual(result["mode"], "extractive_fallback")
        self.assertNotIn("provider", result)
        self.assertEqual(result["citations"][0]["lesson_id"], str(self.lesson.id))

    def test_gateway_unavailable_falls_back_deterministically(self):
        gateway = _CapturingGateway(error=TimeoutError("provider timed out"))
        result = self._ask(gateway, lesson_id=self.lesson.id)
        self.assertEqual(result["mode"], "extractive_fallback")
        self.assertTrue(result["grounded"])

    # ------------------------------------------------------------------
    # Swahili-aware retrieval
    # ------------------------------------------------------------------
    def test_retrieval_matches_approved_swahili_translations(self):
        sw_only_term = "komposti"
        self.assertNotIn(sw_only_term, self.lesson.body_markdown.lower())
        # Update the seeded approved sw translation with a term found ONLY in Swahili.
        translation = self.db.execute(
            select(LessonTranslation).where(LessonTranslation.lesson_id == self.lesson.id)
        ).scalar_one()
        translation.body_markdown = f"Taka za kibaolojia zinaweza kutumwa kwenye {sw_only_term} kwa mbolea."
        self.db.commit()
        retrieved = _retrieve_approved_lessons(self.db, f"how does {sw_only_term} work", limit=4)
        self.assertIn(self.lesson.id, [lesson.id for lesson in retrieved])

        # Unapproved translations must NOT be retrievable.
        translation.is_approved = False
        translation.body_markdown = "zzzunapprovedtermzzz secret content"
        self.db.commit()
        retrieved_unapproved = _retrieve_approved_lessons(self.db, "zzzunapprovedtermzzz", limit=4)
        self.assertEqual(retrieved_unapproved, [])

    def test_lesson_anchored_request_for_unknown_lesson_returns_404(self):
        gateway = _CapturingGateway(answer="never")
        with self.assertRaises(HTTPException) as ctx:
            self._ask(gateway, lesson_id=uuid4())
        self.assertEqual(ctx.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main(verbosity=2)
