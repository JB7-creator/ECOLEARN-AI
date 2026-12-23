"""Lesson Studio tests (Slice 2 education intelligence).

HTTP tests run through the real FastAPI stack: real JWT verification (HS256),
real require_roles RBAC, real request validation. MOCKED/ISOLATED: in-memory
SQLite (StaticPool), studio fake gateway returning schema-validated generation
payloads. Self-contained (no conftest).
"""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import jwt as pyjwt
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import seed  # noqa: E402
import app.modules.education.router as education_router_module  # noqa: E402
from app.modules.education.router import router as education_router  # noqa: E402
from app.core.config import Settings, get_settings  # noqa: E402
from app.core.database import get_db  # noqa: E402
from app.core.models import (  # noqa: E402
    Assessment,
    Base,
    Lesson,
    Question,
    QuestionOption,
    Topic,
    User,
)
from app.modules.auth.models import AuditLog  # noqa: E402
from app.modules.education.models import LessonDraft, LessonTranslation  # noqa: E402
from app.services.ai_gateway import GatewayResponse  # noqa: E402

TEST_SECRET = "unit-test-hs256-secret-not-a-real-credential"
TEST_AUDIENCE = "authenticated"


# ---------------------------------------------------------------------------
# Studio generation payload fixtures (schema-valid by construction)
# ---------------------------------------------------------------------------


def _block(block_type: str, marker: str) -> dict:
    if block_type == "explanation_card":
        return {"type": "explanation_card", "heading": f"H {marker}", "body": f"B {marker}"}
    if block_type == "visual_card":
        return {
            "type": "visual_card",
            "heading": f"H {marker}",
            "stat": "10 t",
            "stat_label": "annual saving",
            "body": f"B {marker}",
            "source": f"Source {marker}",
        }
    if block_type == "quiz":
        return {
            "type": "quiz",
            "title": f"Practice {marker}",
            "practice": True,
            "questions": [
                {
                    "prompt": f"P {marker}",
                    "explanation": f"E {marker}",
                    "options": [
                        {"label": "right", "is_correct": True},
                        {"label": "wrong1", "is_correct": False},
                        {"label": "wrong2", "is_correct": False},
                    ],
                }
            ],
        }
    if block_type == "reflection":
        return {"type": "reflection", "prompt": f"Reflect {marker}"}
    if block_type == "bogus_block":
        return {"type": "totally_unknown_block", "heading": "x"}
    raise ValueError(block_type)


def _language_content(marker: str) -> dict:
    return {
        "title": f"Solar lesson {marker}",
        "learning_objective": f"Objective {marker}",
        "body_markdown": f"Body about solar energy for campus. {marker}",
        "source_url": "https://example.org/source",
        "source_citation": f"Citation {marker}",
        "content_blocks": [
            _block("explanation_card", marker),
            _block("visual_card", marker),
            _block("quiz", marker),
            _block("reflection", marker),
        ],
        "assessment_questions": [
            {
                "prompt": f"Question {i} {marker}",
                "explanation": f"Explanation {i}",
                "options": [
                    {"label": "right", "is_correct": True},
                    {"label": "wrong1", "is_correct": False},
                    {"label": "wrong2", "is_correct": False},
                ],
            }
            for i in range(1, 4)
        ],
        "misconception_check": {
            "claim": f"Claim {marker}",
            "verdict": "myth",
            "correction": f"Correction {marker}",
        },
        "reflection_prompt": f"Reflect {marker}",
    }


def _generation_payload(*, sufficient_source: bool = True, marker: str = "m1") -> dict:
    return {
        "sufficient_source": sufficient_source,
        "en": _language_content(f"{marker} EN"),
        "sw": _language_content(f"{marker} SW"),
    }


class _StudioGateway:
    """Fake studio gateway: validates the stored payload against the requested schema."""

    def __init__(self, payload: dict | None = None, *, error: Exception | None = None):
        self.payload = payload
        self.error = error
        self.calls = 0
        self.captured_messages: list[list[dict]] = []

    def generate_json(self, task, messages, schema, *, temperature=0.0, max_tokens=800):
        self.calls += 1
        self.captured_messages.append([dict(m) for m in messages])
        if self.error is not None:
            raise self.error
        parsed = schema.model_validate(self.payload)  # raises ValidationError naturally
        resp = GatewayResponse(
            text=json.dumps(self.payload),
            provider="gemini",
            model="gemini-3.6-flash",
            task=task,
            latency_ms=25,
            attempted_providers=("gemini",),
            fallback_used=False,
        )
        return parsed, resp


class StudioHTTPTest(unittest.TestCase):
    def setUp(self) -> None:
        self._curriculum_tmp = tempfile.TemporaryDirectory()
        self._original_curriculum_dir = seed.CURRICULUM_DIR
        seed.CURRICULUM_DIR = Path(self._curriculum_tmp.name)

        self.settings = Settings(
            app_env="test",
            _env_file=None,
            auth_provider="supabase",
            auth_jwks_url="",
            supabase_jwt_secret=TEST_SECRET,
            auth_jwt_audience=TEST_AUDIENCE,
            auth_jwt_issuer="",
            demo_mode=False,
            ai_gateway_enabled=True,
            ai_daily_limit_educator=50,
        )
        self._original_get_settings = education_router_module.get_settings
        education_router_module.get_settings = lambda: self.settings

        self.engine = create_engine(
            "sqlite://",
            future=True,
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.SessionLocal = sessionmaker(bind=self.engine, expire_on_commit=False)

        def override_get_db():
            db = self.SessionLocal()
            try:
                yield db
            finally:
                db.close()

        self.app = FastAPI()
        self.app.include_router(education_router)
        self.app.dependency_overrides[get_db] = override_get_db
        self.app.dependency_overrides[get_settings] = lambda: self.settings
        self.gateway = _StudioGateway(_generation_payload())
        self.app.state.ai_gateway = self.gateway
        self.client = TestClient(self.app)

        seed.seed_database(self.SessionLocal(), admin_email="admin@mnuc.ac.ke")
        self.users = {
            "admin": self._make_user("admin@test.local", "admin"),
            "student": self._make_user("student@test.local", "student"),
            "educator": self._make_user("educator@test.local", "educator"),
            "educator2": self._make_user("educator2@test.local", "educator"),
        }
        self.topic = self.SessionLocal().execute(select(Topic).where(Topic.slug == "renewable-energy")).scalar_one()

    def tearDown(self) -> None:
        self.client.close()
        self.engine.dispose()
        education_router_module.get_settings = self._original_get_settings
        seed.CURRICULUM_DIR = self._original_curriculum_dir
        self._curriculum_tmp.cleanup()

    # -- harness helpers -----------------------------------------------------
    def _make_user(self, email: str, role: str) -> User:
        subject = f"sub-{email}"
        user = User(
            auth_provider="supabase",
            auth_subject=subject,
            email=email,
            full_name=email.split("@")[0].title(),
            role=role,
            is_active=True,
        )
        db = self.SessionLocal()
        try:
            db.add(user)
            db.commit()
            db.refresh(user)
        finally:
            db.close()
        return user

    def _token_for(self, user: User) -> str:
        now = datetime.now(timezone.utc)
        return pyjwt.encode(
            {
                "sub": user.auth_subject,
                "email": user.email,
                "aud": TEST_AUDIENCE,
                "iat": now,
                "exp": now + timedelta(minutes=5),
            },
            TEST_SECRET,
            algorithm="HS256",
        )

    def _headers(self, who: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._token_for(self.users[who])}"}

    def _create_draft(self, who: str = "educator", marker: str = "m1") -> dict:
        # Regenerate the fixture per draft so materialized content carries the
        # draft's marker (assertions tie published content to the right draft).
        self.gateway = _StudioGateway(_generation_payload(marker=marker))
        self.app.state.ai_gateway = self.gateway
        response = self.client.post(
            "/api/education/studio/drafts",
            headers=self._headers(who),
            json={
                "topic_id": str(self.topic.id),
                "title": f"Solar literacy {marker}",
                "source_material": "Educator-supplied approved source text about solar energy. " * 3,
                "source_url": "https://example.org/curriculum",
                "notes": "Draft for the renewable energy module.",
            },
        )
        assert response.status_code == 201, response.text
        return response.json()

    def _reviewable_draft(self, who: str = "educator", marker: str = "m1") -> str:
        draft = self._create_draft(who=who, marker=marker)
        response = self.client.post(
            f"/api/education/studio/drafts/{draft['id']}/submit", headers=self._headers(who)
        )
        assert response.status_code == 200, response.text
        return draft["id"]

    def _db(self):
        return self.SessionLocal()

    # ------------------------------------------------------------------
    # Creation + governance
    # ------------------------------------------------------------------
    def test_educator_creates_draft_201_with_generation_dump_persisted(self):
        draft = self._create_draft(marker="create1")
        self.assertEqual(draft["status"], "draft")
        self.assertEqual(draft["en_status"], "draft")
        self.assertEqual(draft["sw_status"], "draft")
        self.assertEqual(draft["topic_title"], self.topic.title)

        db = self._db()
        try:
            row = db.execute(select(LessonDraft).where(LessonDraft.id == uuid.UUID(draft["id"]))).scalar_one()
            self.assertEqual(row.created_by, self.users["educator"].id)
            self.assertIsNotNone(row.en_content)
            self.assertIsNotNone(row.sw_content)
            generation = row.ai_generation_json
            self.assertTrue(generation["sufficient_source"])
            self.assertEqual(generation["provider"], "gemini")
            self.assertIn("EN", generation["en"]["title"])
            # The educator-supplied source material is embedded verbatim in the prompt.
            self.assertIn("Educator-supplied approved source text",
                          self.gateway.captured_messages[0][1]["content"])
            self.assertIn("EDUCATOR-SUPPLIED SOURCE MATERIAL",
                          self.gateway.captured_messages[0][0]["content"])
        finally:
            db.close()
        # Audit row exists.
        db = self._db()
        try:
            created = db.execute(
                select(AuditLog).where(AuditLog.action == "education.studio.draft_created")
            ).scalars().all()
            self.assertEqual(len(created), 1)
            self.assertEqual(created[0].entity_id, draft["id"])
        finally:
            db.close()

    def test_insufficient_source_returns_422_and_creates_no_draft(self):
        self.gateway = _StudioGateway(_generation_payload(sufficient_source=False))
        self.app.state.ai_gateway = self.gateway
        response = self.client.post(
            "/api/education/studio/drafts",
            headers=self._headers("educator"),
            json={
                "topic_id": str(self.topic.id),
                "title": "Thin source",
                "source_material": "Only a couple of approved lines about solar. " * 3,
            },
        )
        self.assertEqual(response.status_code, 422)
        db = self._db()
        try:
            self.assertEqual(db.execute(select(LessonDraft)).scalars().all(), [])
        finally:
            db.close()

    def test_schema_invalid_generation_returns_422_and_creates_no_draft(self):
        payload = _generation_payload(marker="broken")
        payload["en"]["content_blocks"] = [_block("bogus_block", "broken")]
        self.gateway = _StudioGateway(payload)
        self.app.state.ai_gateway = self.gateway
        response = self.client.post(
            "/api/education/studio/drafts",
            headers=self._headers("educator"),
            json={
                "topic_id": str(self.topic.id),
                "title": "Broken generation",
                "source_material": "Approved source text that is definitely long enough. " * 3,
            },
        )
        self.assertEqual(response.status_code, 422)
        db = self._db()
        try:
            self.assertEqual(db.execute(select(LessonDraft)).scalars().all(), [])
        finally:
            db.close()

    def test_two_correct_options_generation_rejected_422(self):
        payload = _generation_payload(marker="twocorrect")
        payload["en"]["assessment_questions"][0]["options"][1]["is_correct"] = True
        self.gateway = _StudioGateway(payload)
        self.app.state.ai_gateway = self.gateway
        response = self.client.post(
            "/api/education/studio/drafts",
            headers=self._headers("educator"),
            json={
                "topic_id": str(self.topic.id),
                "title": "Two correct options",
                "source_material": "Approved source text that is definitely long enough. " * 3,
            },
        )
        self.assertEqual(response.status_code, 422)
        db = self._db()
        try:
            self.assertEqual(db.execute(select(LessonDraft)).scalars().all(), [])
        finally:
            db.close()

    def test_short_source_material_fails_request_validation(self):
        response = self.client.post(
            "/api/education/studio/drafts",
            headers=self._headers("educator"),
            json={
                "topic_id": str(self.topic.id),
                "title": "Short",
                "source_material": "too short",
            },
        )
        self.assertEqual(response.status_code, 422)

    def test_student_gets_403_on_all_studio_routes(self):
        endpoints = [
            ("post", "/api/education/studio/drafts", {
                "topic_id": str(self.topic.id),
                "title": "Nope",
                "source_material": "Approved source text that is definitely long enough. " * 3,
            }),
            ("get", "/api/education/studio/drafts", None),
            ("patch", "/api/education/studio/drafts/00000000-0000-0000-0000-000000000000", {"title": "x"}),
            ("post", "/api/education/studio/drafts/00000000-0000-0000-0000-000000000000/submit", None),
            ("post", "/api/education/studio/drafts/00000000-0000-0000-0000-000000000000/decision",
             {"en_decision": "skip", "sw_decision": "skip"}),
        ]
        for method, url, body in endpoints:
            kwargs = {"json": body} if body is not None else {}
            response = getattr(self.client, method)(url, headers=self._headers("student"), **kwargs)
            self.assertEqual(response.status_code, 403, msg=f"{method} {url}")

    # ------------------------------------------------------------------
    # Edit + submit + listing
    # ------------------------------------------------------------------
    def test_owner_can_edit_en_content_via_patch(self):
        draft = self._create_draft(marker="patch1")
        edited = _language_content("patch1 EN edited")
        response = self.client.patch(
            f"/api/education/studio/drafts/{draft['id']}",
            headers=self._headers("educator"),
            json={"en_content": edited},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["en_content"]["title"], "Solar lesson patch1 EN edited")

    def test_patch_rejects_invalid_language_content_422(self):
        draft = self._create_draft(marker="patchbad")
        broken = _language_content("broken")
        broken["source_url"] = "not-a-url"
        response = self.client.patch(
            f"/api/education/studio/drafts/{draft['id']}",
            headers=self._headers("educator"),
            json={"en_content": broken},
        )
        self.assertEqual(response.status_code, 422)

    def test_non_owner_educator_gets_403_and_submit_flow_works(self):
        draft = self._create_draft(marker="owner1")
        response = self.client.get(
            f"/api/education/studio/drafts/{draft['id']}", headers=self._headers("educator2")
        )
        self.assertEqual(response.status_code, 403)

        response = self.client.post(
            f"/api/education/studio/drafts/{draft['id']}/submit", headers=self._headers("educator")
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "in_review")

        # Submitting again conflicts.
        response = self.client.post(
            f"/api/education/studio/drafts/{draft['id']}/submit", headers=self._headers("educator")
        )
        self.assertEqual(response.status_code, 409)

    def test_listing_educator_sees_own_admin_sees_all(self):
        mine = self._create_draft(who="educator", marker="own")
        theirs = self._create_draft(who="educator2", marker="other")

        educator_rows = self.client.get(
            "/api/education/studio/drafts", headers=self._headers("educator")
        ).json()
        self.assertEqual([row["id"] for row in educator_rows], [mine["id"]])

        admin_rows = self.client.get(
            "/api/education/studio/drafts", headers=self._headers("admin")
        ).json()
        self.assertEqual({row["id"] for row in admin_rows}, {mine["id"], theirs["id"]})

        filtered = self.client.get(
            "/api/education/studio/drafts",
            headers=self._headers("admin"),
            params={"status_filter": "draft"},
        ).json()
        self.assertEqual(len(filtered), 2)

    # ------------------------------------------------------------------
    # Admin decisions + materialization
    # ------------------------------------------------------------------
    def test_non_admin_decision_gets_403(self):
        draft_id = self._reviewable_draft(marker="rbac1")
        response = self.client.post(
            f"/api/education/studio/drafts/{draft_id}/decision",
            headers=self._headers("educator"),
            json={"en_decision": "skip", "sw_decision": "skip"},
        )
        self.assertEqual(response.status_code, 403)

    def test_decision_requires_in_review_status(self):
        draft = self._create_draft(marker="status1")  # still status=draft
        response = self.client.post(
            f"/api/education/studio/drafts/{draft['id']}/decision",
            headers=self._headers("admin"),
            json={"en_decision": "skip", "sw_decision": "skip"},
        )
        self.assertEqual(response.status_code, 409)

    def test_admin_approve_en_skip_sw_materializes_lesson_translation_assessment(self):
        draft_id = self._reviewable_draft(marker="pub1")
        response = self.client.post(
            f"/api/education/studio/drafts/{draft_id}/decision",
            headers=self._headers("admin"),
            json={"en_decision": "approve", "sw_decision": "skip"},
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["en_status"], "approved")
        self.assertEqual(body["sw_status"], "draft")  # skip keeps the language pending
        self.assertIsNotNone(body["published_lesson_id"])
        self.assertIsNotNone(body["published_assessment_id"])

        db = self._db()
        try:
            # Lesson master row materialized and approved.
            lesson = db.execute(
                select(Lesson).where(Lesson.id == uuid.UUID(body["published_lesson_id"]))
            ).scalar_one()
            self.assertTrue(lesson.is_approved)
            self.assertIn("Solar lesson pub1 EN", lesson.title)
            self.assertTrue(lesson.slug.startswith("solar-lesson-pub1-en"))
            # Exactly ONE approved en translation; NO sw translation yet.
            translations = db.execute(
                select(LessonTranslation).where(LessonTranslation.lesson_id == lesson.id)
            ).scalars().all()
            self.assertEqual(len(translations), 1)
            self.assertEqual(translations[0].language_code, "en")
            self.assertTrue(translations[0].is_approved)
            self.assertEqual(translations[0].version, 1)
            # Assessment with 3 questions, each exactly one correct option.
            assessment = db.execute(
                select(Assessment).where(Assessment.id == uuid.UUID(body["published_assessment_id"]))
            ).scalar_one()
            self.assertEqual(assessment.title, f"Lesson Quiz: {lesson.title}")
            questions = db.execute(
                select(Question).where(Question.assessment_id == assessment.id)
            ).scalars().all()
            self.assertEqual(len(questions), 3)
            for question in questions:
                correct = db.execute(
                    select(QuestionOption).where(
                        QuestionOption.question_id == question.id,
                        QuestionOption.is_correct.is_(True),
                    )
                ).scalars().all()
                self.assertEqual(len(correct), 1)
        finally:
            db.close()

    def test_approve_sw_later_adds_sw_translation(self):
        draft_id = self._reviewable_draft(marker="pub2")
        client = self.client
        client.post(
            f"/api/education/studio/drafts/{draft_id}/decision",
            headers=self._headers("admin"),
            json={"en_decision": "approve", "sw_decision": "skip"},
        )
        response = client.post(
            f"/api/education/studio/drafts/{draft_id}/decision",
            headers=self._headers("admin"),
            json={"en_decision": "skip", "sw_decision": "approve"},
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["en_status"], "approved")
        self.assertEqual(body["sw_status"], "approved")
        self.assertEqual(body["status"], "approved")  # both decided -> draft approved

        db = self._db()
        try:
            lesson = db.execute(select(Lesson).where(Lesson.id == uuid.UUID(body["published_lesson_id"]))).scalar_one()
            translations = {
                t.language_code: t
                for t in db.execute(
                    select(LessonTranslation).where(LessonTranslation.lesson_id == lesson.id)
                ).scalars().all()
            }
            self.assertEqual(set(translations), {"en", "sw"})
            self.assertTrue(translations["sw"].is_approved)
            self.assertIsNotNone(translations["sw"].approved_at)
            # The master lesson row was NEVER modified by the sw approval.
            self.assertIn("Solar lesson pub2 EN", lesson.title)
            # Only one assessment was materialized despite two decision calls.
            assessments = db.execute(
                select(Assessment).where(
                    Assessment.topic_id == self.topic.id,
                    Assessment.title.like("Lesson Quiz: Solar lesson pub2%"),
                )
            ).scalars().all()
            self.assertEqual(len(assessments), 1)
        finally:
            db.close()

    def test_reapproving_an_already_approved_translation_409s_atomically(self):
        draft_id = self._reviewable_draft(marker="pub3")
        client = self.client
        client.post(
            f"/api/education/studio/drafts/{draft_id}/decision",
            headers=self._headers("admin"),
            json={"en_decision": "approve", "sw_decision": "skip"},
        )
        before = client.get(
            f"/api/education/studio/drafts/{draft_id}", headers=self._headers("admin")
        ).json()

        response = client.post(
            f"/api/education/studio/drafts/{draft_id}/decision",
            headers=self._headers("admin"),
            json={"en_decision": "approve", "sw_decision": "skip"},
        )
        self.assertEqual(response.status_code, 409)
        self.assertIn("refusing to overwrite", response.json()["detail"])

        db = self._db()
        try:
            after = db.execute(
                select(LessonDraft).where(LessonDraft.id == uuid.UUID(draft_id))
            ).scalar_one()
            translation = db.execute(
                select(LessonTranslation).where(
                    LessonTranslation.lesson_id == after.published_lesson_id,
                    LessonTranslation.language_code == "en",
                )
            ).scalar_one()
            self.assertEqual(translation.version, 1)  # untouched by the 409
        finally:
            db.close()

    def test_reject_sw_with_note_persists_admin_note(self):
        draft_id = self._reviewable_draft(marker="rej1")
        response = self.client.post(
            f"/api/education/studio/drafts/{draft_id}/decision",
            headers=self._headers("admin"),
            json={"en_decision": "skip", "sw_decision": "reject", "note": "Swahili needs a rewrite."},
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["sw_status"], "rejected")
        self.assertEqual(body["admin_note"], "Swahili needs a rewrite.")
        self.assertEqual(body["status"], "in_review")  # en still pending

        # Now reject en as well -> draft rejected, no lesson materialized.
        response = self.client.post(
            f"/api/education/studio/drafts/{draft_id}/decision",
            headers=self._headers("admin"),
            json={"en_decision": "reject", "sw_decision": "skip", "note": "EN weak too."},
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "rejected")
        self.assertIsNone(body["published_lesson_id"])
        self.assertIsNone(body["published_assessment_id"])
        db = self._db()
        try:
            self.assertEqual(
                db.execute(select(LessonTranslation)).scalars().all(), []
            )
        finally:
            db.close()

    def test_cannot_patch_content_of_an_approved_language(self):
        draft_id = self._reviewable_draft(marker="lock1")
        self.client.post(
            f"/api/education/studio/drafts/{draft_id}/decision",
            headers=self._headers("admin"),
            json={"en_decision": "approve", "sw_decision": "skip"},
        )
        response = self.client.patch(
            f"/api/education/studio/drafts/{draft_id}",
            headers=self._headers("admin"),
            json={"en_content": _language_content("lock1 hacked")},
        )
        self.assertEqual(response.status_code, 409)

    def test_decision_audit_rows_exist(self):
        draft_id = self._reviewable_draft(marker="audit1")
        self.client.post(
            f"/api/education/studio/drafts/{draft_id}/decision",
            headers=self._headers("admin"),
            json={"en_decision": "approve", "sw_decision": "skip"},
        )
        db = self._db()
        try:
            decisions = db.execute(
                select(AuditLog).where(AuditLog.action == "education.studio.draft_decision")
            ).scalars().all()
            self.assertEqual(len(decisions), 1)
            after = decisions[0].after_json
            self.assertEqual(after["en_decision"], "approve")
            self.assertEqual(after["en_outcome"], "approved")
            self.assertEqual(after["sw_outcome"], "skipped")
            self.assertEqual(decisions[0].actor_user_id, self.users["admin"].id)
        finally:
            db.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
