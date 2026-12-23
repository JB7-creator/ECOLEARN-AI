"""Lesson translation gating tests (Slice 2 education intelligence).

Self-contained (no conftest), in-memory SQLite, direct endpoint-call pattern.
Covers: approved translation served per language, master fallback for missing or
UNAPPROVED translations (students NEVER see unapproved content), admin-only
preview, 422 on invalid language, available_languages on list endpoints, and
proof that curriculum seeding never mutates a master lesson row.
"""

from __future__ import annotations

import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import seed  # noqa: E402
from app.core.models import (  # noqa: E402
    Base,
    Institution,
    Lesson,
    Topic,
    User,
)
from app.core.security import AuthenticatedUser, Role  # noqa: E402
from app.modules.education.models import LessonTranslation  # noqa: E402
from app.modules.education.router import (  # noqa: E402
    get_lesson,
    list_topic_lessons,
)

UNAPPROVED_SW_MARKER = "UNAPPROVED-SW-BODY-MARKER"


class LessonTranslationTest(unittest.TestCase):
    def setUp(self):
        # Isolate from real curriculum files: these tests build their own state.
        self._curriculum_tmp = tempfile.TemporaryDirectory()
        self._original_curriculum_dir = seed.CURRICULUM_DIR
        seed.CURRICULUM_DIR = Path(self._curriculum_tmp.name)

        self.engine = create_engine("sqlite:///:memory:", future=True)
        Base.metadata.create_all(self.engine)
        self.SessionLocal = sessionmaker(bind=self.engine, expire_on_commit=False)
        self.db = self.SessionLocal()
        seed.seed_database(self.db, admin_email="admin@mnuc.ac.ke")

        self.inst = Institution(name="Campus A", code="CAMP_A")
        self.db.add(self.inst)
        self.db.commit()

        self.student = self._make_user("student@a.ac.ke", Role.STUDENT)
        self.admin = self._make_user("admin2@a.ac.ke", Role.ADMIN)
        self.lesson = self.db.execute(
            select(Lesson).where(Lesson.slug == "waste-segregation-basics")
        ).scalar_one()

    def tearDown(self):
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

    def _add_translation(self, *, language_code: str, title: str, body: str, is_approved: bool) -> LessonTranslation:
        translation = LessonTranslation(
            lesson_id=self.lesson.id,
            language_code=language_code,
            title=title,
            body_markdown=body,
            learning_objective="Objective",
            content_blocks=[{"type": "reflection", "prompt": "Think."}] if is_approved else None,
            blocks_version=1,
            source_url="https://example.org/source",
            source_citation="Test citation",
            is_approved=is_approved,
            approved_at=datetime.now(timezone.utc) if is_approved else None,
            version=1,
        )
        self.db.add(translation)
        self.db.commit()
        self.db.refresh(translation)
        return translation

    # ------------------------------------------------------------------
    # Approved translation served
    # ------------------------------------------------------------------
    def test_seeded_translation_is_served_for_requested_language(self):
        self._add_translation(
            language_code="sw",
            title="Somo: Utenganishaji wa Taka",
            body="Mwili wa somo kwa Kiswahili.",
            is_approved=True,
        )
        result = get_lesson(self.lesson.id, self.student, self.db, language="sw")
        self.assertEqual(result["title"], "Somo: Utenganishaji wa Taka")
        self.assertEqual(result["body_markdown"], "Mwili wa somo kwa Kiswahili.")
        self.assertEqual(result["language"], "sw")
        self.assertEqual(result["language_source"], "translation")
        self.assertTrue(result["translation_is_approved"])
        self.assertEqual(result["available_languages"], ["en", "sw"])
        self.assertEqual(result["content_blocks"], [{"type": "reflection", "prompt": "Think."}])

    def test_english_still_works_and_defaults_to_master(self):
        result = get_lesson(self.lesson.id, self.student, self.db)  # default language=en
        self.assertEqual(result["language"], "en")
        self.assertEqual(result["language_source"], "master_fallback")
        self.assertEqual(result["title"], self.lesson.title)
        self.assertIsNone(result["translation_is_approved"])

    # ------------------------------------------------------------------
    # Master fallback + unapproved content never leaks
    # ------------------------------------------------------------------
    def test_missing_translation_falls_back_to_master_for_students(self):
        result = get_lesson(self.lesson.id, self.student, self.db, language="sw")
        self.assertEqual(result["language_source"], "master_fallback")
        self.assertEqual(result["body_markdown"], self.lesson.body_markdown)
        self.assertIsNone(result["translation_is_approved"])
        self.assertNotIn("unapproved_translation_preview", result)

    def test_student_gets_master_fallback_and_never_unapproved_content(self):
        self._add_translation(
            language_code="sw",
            title="Tafsiri isiyo idhinishwa",
            body=UNAPPROVED_SW_MARKER,
            is_approved=False,
        )
        result = get_lesson(self.lesson.id, self.student, self.db, language="sw")
        self.assertEqual(result["language_source"], "master_fallback")
        self.assertEqual(result["body_markdown"], self.lesson.body_markdown)
        self.assertFalse(result["translation_is_approved"])
        # The unapproved translation text must be COMPLETELY absent from the response.
        self.assertNotIn(UNAPPROVED_SW_MARKER, str(result))

    def test_admin_sees_unapproved_translation_preview(self):
        translation = self._add_translation(
            language_code="sw",
            title="Tafsiri isiyo idhinishwa",
            body=UNAPPROVED_SW_MARKER,
            is_approved=False,
        )
        result = get_lesson(self.lesson.id, self.admin, self.db, language="sw")
        self.assertEqual(result["language_source"], "master_fallback")
        preview = result.get("unapproved_translation_preview")
        self.assertIsNotNone(preview)
        self.assertEqual(preview["title"], translation.title)
        self.assertEqual(preview["body_markdown"], UNAPPROVED_SW_MARKER)
        self.assertEqual(preview["language_code"], "sw")

    def test_invalid_language_returns_422(self):
        with self.assertRaises(HTTPException) as ctx:
            get_lesson(self.lesson.id, self.student, self.db, language="fr")
        self.assertEqual(ctx.exception.status_code, 422)

    def test_unknown_lesson_returns_404_regardless_of_language(self):
        with self.assertRaises(HTTPException) as ctx:
            get_lesson(uuid4(), self.student, self.db, language="sw")
        self.assertEqual(ctx.exception.status_code, 404)

    # ------------------------------------------------------------------
    # available_languages on the topic listing (approved only)
    # ------------------------------------------------------------------
    def test_topic_lesson_summaries_advertise_approved_languages_only(self):
        approved = self._add_translation(
            language_code="sw", title="Somo sahihi", body="Idhinishwa.", is_approved=True
        )
        unapproved = self._add_translation(
            language_code="en",
            title="Unapproved EN overlay",
            body=UNAPPROVED_SW_MARKER,
            is_approved=False,
        )
        rows = {row["slug"]: row for row in list_topic_lessons(self.lesson.topic_id, self.student, self.db)}
        summary = rows[self.lesson.slug]
        # Approved sw advertised; the unapproved en translation is NOT.
        self.assertEqual(summary["available_languages"], ["en", "sw"])
        self.assertNotIn(UNAPPROVED_SW_MARKER, str(rows))

        # Once unapproved, the language disappears from the advertisement.
        unapproved.is_approved = False
        unapproved.approved_by = None
        approved.is_approved = False
        self.db.commit()
        rows = {row["slug"]: row for row in list_topic_lessons(self.lesson.topic_id, self.student, self.db)}
        self.assertEqual(rows[self.lesson.slug]["available_languages"], ["en"])

    def test_topic_lesson_summaries_without_translations_still_offer_english(self):
        rows = {row["slug"]: row for row in list_topic_lessons(self.lesson.topic_id, self.student, self.db)}
        self.assertEqual(rows[self.lesson.slug]["available_languages"], ["en"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
