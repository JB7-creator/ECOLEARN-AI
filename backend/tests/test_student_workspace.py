"""Tests for student profile editing, persistent notifications, and /api/student/overview."""

from __future__ import annotations

import sys
import unittest
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.models import (  # noqa: E402
    AuditLog,
    Base,
    CarbonCalculation,
    Challenge,
    ChallengeSubmission,
    Institution,
    Lesson,
    Notification,
    Topic,
    User,
    UserLessonProgress,
    WasteClassification,
)
from app.core.security import AuthenticatedUser, Role  # noqa: E402
from app.modules.auth.router import (  # noqa: E402
    SelfProfilePatchRequest,
    get_me,
    update_my_profile,
)
from app.modules.challenges.router import (  # noqa: E402
    VerifySubmissionRequest,
    verify_submission,
)
from app.modules.notifications.router import (  # noqa: E402
    get_unread_count,
    list_notifications,
    mark_all_notifications_read,
    mark_notification_read,
)
from app.modules.student.router import get_student_overview  # noqa: E402


class TestStudentWorkspaceBackend(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite:///:memory:", future=True)
        Base.metadata.create_all(engine)
        self.db = sessionmaker(bind=engine, expire_on_commit=False)()
        inst = Institution(name="MNUC", code="MNUC")
        self.db.add(inst)
        self.db.flush()

        self.student = User(
            institution_id=inst.id,
            auth_provider="supabase",
            auth_subject="sub-student-1",
            email="student1@mnuc.ac.ke",
            full_name="Amina Ochieng",
            role="student",
            is_active=True,
        )
        self.other_student = User(
            institution_id=inst.id,
            auth_provider="supabase",
            auth_subject="sub-student-2",
            email="student2@mnuc.ac.ke",
            full_name="Brian Kamau",
            role="student",
            is_active=True,
        )
        self.waste_staff = User(
            institution_id=inst.id,
            auth_provider="supabase",
            auth_subject="sub-staff-1",
            email="waste@mnuc.ac.ke",
            full_name="Waste Officer",
            role="waste_staff",
            is_active=True,
        )
        self.db.add_all([self.student, self.other_student, self.waste_staff])
        self.db.commit()

        self.student_actor = self._actor(self.student)
        self.other_actor = self._actor(self.other_student)
        self.staff_actor = self._actor(self.waste_staff)

    def tearDown(self):
        self.db.close()

    def _actor(self, user: User) -> AuthenticatedUser:
        return AuthenticatedUser(
            id=user.id,
            email=user.email,
            role=Role(user.role),
            is_active=user.is_active,
            auth_provider=user.auth_provider,
            auth_subject=user.auth_subject,
            institution_id=user.institution_id,
        )

    def test_profile_get_and_self_update_audit_logged(self):
        req = SimpleNamespace(state=SimpleNamespace(request_id="req_profile_1"))
        me = get_me(self.student_actor, self.db)
        self.assertEqual(me["full_name"], "Amina Ochieng")
        self.assertEqual(me["role"], "student")

        updated = update_my_profile(
            SelfProfilePatchRequest(full_name="  Amina   Wanjiku  "),
            req,
            self.student_actor,
            self.db,
        )
        self.assertEqual(updated["full_name"], "Amina Wanjiku")
        self.assertEqual(updated["role"], "student")

        audit = self.db.execute(
            select(AuditLog).where(AuditLog.action == "auth.profile.updated")
        ).scalar_one()
        self.assertEqual(audit.before_json["full_name"], "Amina Ochieng")
        self.assertEqual(audit.after_json["full_name"], "Amina Wanjiku")

    def test_profile_rejects_blank_whitespace_name(self):
        req = SimpleNamespace(state=SimpleNamespace(request_id="req_profile_blank"))
        with self.assertRaises(HTTPException) as ctx:
            update_my_profile(
                SelfProfilePatchRequest(full_name="    "),
                req,
                self.student_actor,
                self.db,
            )
        self.assertEqual(ctx.exception.status_code, 422)

    def test_challenge_verify_and_reject_emit_owned_notifications(self):
        ch = Challenge(
            title="Clean Plastics Audit",
            description="Sort PET bottles cleanly.",
            domain="waste",
            points_reward=25,
            allowed_verifier_roles=["waste_staff"],
            created_by=self.waste_staff.id,
        )
        self.db.add(ch)
        self.db.flush()

        sub_ok = ChallengeSubmission(
            challenge_id=ch.id,
            user_id=self.student.id,
            summary_note="Sorted 15 PET bottles into blue bin.",
            verification_status="self_reported",
        )
        sub_rej = ChallengeSubmission(
            challenge_id=ch.id,
            user_id=self.student.id,
            summary_note="Unclear entry.",
            verification_status="self_reported",
        )
        self.db.add_all([sub_ok, sub_rej])
        self.db.commit()

        # Verify first submission
        res = verify_submission(
            sub_ok.id,
            VerifySubmissionRequest(decision="verified", verification_note="Confirmed at gate"),
            self.staff_actor,
            self.db,
        )
        self.assertEqual(res["points_awarded"], 25)

        # Reject second submission
        verify_submission(
            sub_rej.id,
            VerifySubmissionRequest(decision="rejected", verification_note="Missing location"),
            self.staff_actor,
            self.db,
        )

        # Student sees exactly 2 unread notifications; other student sees 0
        inbox = list_notifications(False, 30, self.student_actor, self.db)
        self.assertEqual(inbox["unread_count"], 2)
        self.assertEqual(len(inbox["items"]), 2)
        types = {item["notification_type"] for item in inbox["items"]}
        self.assertEqual(types, {"challenge_verified", "challenge_rejected"})

        other_inbox = list_notifications(False, 30, self.other_actor, self.db)
        self.assertEqual(other_inbox["unread_count"], 0)
        self.assertEqual(other_inbox["items"], [])

        # IDOR protection: other student cannot mark student's notification read
        first_id = inbox["items"][0]["id"]
        with self.assertRaises(HTTPException) as ctx:
            mark_notification_read(
                self.db.execute(select(Notification.id)).scalars().first(),
                self.other_actor,
                self.db,
            )
        self.assertEqual(ctx.exception.status_code, 403)

        # Student marks one read, then read-all
        from uuid import UUID

        after_one = mark_notification_read(UUID(first_id), self.student_actor, self.db)
        self.assertEqual(after_one["unread_count"], 1)
        self.assertEqual(get_unread_count(self.student_actor, self.db)["unread_count"], 1)

        after_all = mark_all_notifications_read(self.student_actor, self.db)
        self.assertEqual(after_all["unread_count"], 0)
        self.assertEqual(after_all["updated_count"], 1)

    def test_student_overview_is_owned_approved_and_honest(self):
        topic = Topic(
            slug="waste-management",
            title="Waste Management",
            description="Segregation basics",
            sdg_tags=["SDG 12"],
        )
        self.db.add(topic)
        self.db.flush()

        approved = Lesson(
            topic_id=topic.id,
            slug="segregation-101",
            title="Segregation 101",
            body_markdown="Approved content.",
            source_ref="UNEP",
            is_approved=True,
            estimated_minutes=6,
        )
        unapproved = Lesson(
            topic_id=topic.id,
            slug="draft-secret",
            title="Draft Secret",
            body_markdown="Not approved.",
            source_ref="Draft",
            is_approved=False,
            estimated_minutes=8,
        )
        self.db.add_all([approved, unapproved])
        self.db.flush()

        self.db.add(
            UserLessonProgress(
                user_id=self.student.id,
                lesson_id=approved.id,
                completed=True,
                completed_at=datetime.now(timezone.utc),
            )
        )
        # Other student's waste scan & carbon calc must NEVER leak into self.student's overview
        self.db.add(
            WasteClassification(
                user_id=self.other_student.id,
                category_key="plastic",
                confidence=0.9,
                top2_margin=0.6,
                needs_human_review=False,
                model_version="v1",
                image_storage_backend="local",
                image_storage_key="other.jpg",
            )
        )
        self.db.add(
            CarbonCalculation(
                user_id=self.other_student.id,
                scope="individual",
                period_label="monthly",
                formula_version="v1",
                inputs_json={},
                breakdown_json={"transport": 10},
                factors_snapshot_json=[],
                assumptions_json=[],
                recommendations_json=[],
                total_kg_co2e=Decimal("10.0000"),
                largest_category="transport",
            )
        )
        ch = Challenge(
            title="Self-report test",
            description="Should give 0 pts until verified",
            domain="waste",
            points_reward=50,
            allowed_verifier_roles=["waste_staff"],
            created_by=self.waste_staff.id,
        )
        self.db.add(ch)
        self.db.flush()
        self.db.add(
            ChallengeSubmission(
                challenge_id=ch.id,
                user_id=self.student.id,
                summary_note="Submitted but unverified",
                verification_status="self_reported",
            )
        )
        self.db.commit()

        overview = get_student_overview(self.student_actor, self.db)
        self.assertEqual(overview["education"]["total_approved_lessons"], 1)
        self.assertEqual(overview["education"]["completed_lessons"], 1)
        self.assertEqual(overview["education"]["completion_pct"], 100.0)
        self.assertEqual(overview["challenges"]["pending_count"], 1)
        self.assertEqual(overview["challenges"]["verified_points"], 0)
        self.assertEqual(overview["waste"]["classifications_count"], 0)
        self.assertIsNone(overview["carbon"]["latest_total_kg_co2e"])
        self.assertNotIn("institutional", str(overview).lower())

    def test_gamification_quiz_three_points_badges_ledger_and_certificates(self):
        from app.core.models import Assessment, Badge, Certificate, Question, QuestionOption
        from app.modules.challenges.awards import sync_user_awards
        from app.modules.challenges.router import (
            list_badges_with_progress,
            my_certificates,
            my_point_ledger,
            my_standing,
            my_submissions,
        )
        from app.modules.education.router import AssessmentSubmitRequest, submit_assessment

        topic = Topic(slug="climate-change", title="Climate Change", description="GHG", sdg_tags=["SDG 13"])
        self.db.add(topic)
        self.db.flush()
        lesson = Lesson(
            topic_id=topic.id,
            slug="climate-101",
            title="Climate 101",
            body_markdown="Content.",
            source_ref="IPCC",
            is_approved=True,
            estimated_minutes=5,
        )
        badge = Badge(
            code="first_verified",
            title="Action Starter",
            description="First points earned",
            min_verified_points=1,
        )
        assess = Assessment(
            topic_id=topic.id,
            title="Climate Quiz",
            assessment_kind="quiz",
            pass_threshold_pct=70.0,
            is_active=True,
        )
        self.db.add_all([lesson, badge, assess])
        self.db.flush()
        q = Question(assessment_id=assess.id, prompt="What warms Earth?", sort_order=1)
        self.db.add(q)
        self.db.flush()
        opt_ok = QuestionOption(question_id=q.id, label="Greenhouse gases", is_correct=True)
        opt_no = QuestionOption(question_id=q.id, label="Nothing", is_correct=False)
        self.db.add_all([opt_ok, opt_no])
        self.db.add(
            UserLessonProgress(
                user_id=self.student.id,
                lesson_id=lesson.id,
                completed=True,
                completed_at=datetime.now(timezone.utc),
            )
        )
        self.db.commit()

        # First pass -> awards +3 pts, unlocks badge AND topic mastery certificate
        first = submit_assessment(
            assess.id,
            AssessmentSubmitRequest(answers={str(q.id): str(opt_ok.id)}),
            self.student_actor,
            self.db,
        )
        self.assertTrue(first["passed"])
        self.assertEqual(first["points_awarded"], 3)
        self.assertIn("Action Starter", first["newly_earned_badges"])
        self.assertEqual(len(first["newly_issued_certificates"]), 1)

        # Retake pass -> 0 duplicate points, 0 duplicate awards
        second = submit_assessment(
            assess.id,
            AssessmentSubmitRequest(answers={str(q.id): str(opt_ok.id)}),
            self.student_actor,
            self.db,
        )
        self.assertEqual(second["points_awarded"], 0)
        self.assertEqual(second["newly_earned_badges"], [])
        self.assertEqual(second["newly_issued_certificates"], [])

        badges_res = list_badges_with_progress(self.student_actor, self.db)
        self.assertEqual(badges_res["total_points"], 3)
        self.assertTrue(badges_res["items"][0]["earned"])

        ledger = my_point_ledger(self.student_actor, self.db)
        self.assertEqual(ledger["quiz_points"], 3)
        self.assertEqual(ledger["challenge_points"], 0)
        self.assertEqual(ledger["items"][0]["award_kind"], "quiz_pass")

        certs = my_certificates(self.student_actor, self.db)
        self.assertEqual(len(certs), 1)
        self.assertTrue(certs[0]["verification_code"].startswith("TOP-"))

        standing = my_standing(self.student_actor, self.db)
        self.assertEqual(standing["rank"], 1)
        self.assertEqual(standing["total_points"], 3)
        self.assertEqual(standing["badge_count"], 1)
        self.assertEqual(standing["certificate_count"], 1)

        # Verify submission note is visible in my_submissions
        ch = Challenge(
            title="Reuse Check",
            description="Submit note",
            domain="waste",
            points_reward=20,
            allowed_verifier_roles=["waste_staff"],
            created_by=self.waste_staff.id,
        )
        self.db.add(ch)
        self.db.flush()
        sub = ChallengeSubmission(
            challenge_id=ch.id,
            user_id=self.student.id,
            summary_note="Missing photo",
            verification_status="self_reported",
        )
        self.db.add(sub)
        self.db.commit()
        verify_submission(
            sub.id,
            VerifySubmissionRequest(decision="rejected", verification_note="Please add clear photo."),
            self.staff_actor,
            self.db,
        )
        mine = my_submissions(self.student_actor, self.db)
        self.assertEqual(mine[0]["verification_note"], "Please add clear photo.")
        self.assertEqual(mine[0]["points_awarded"], 0)

        # Idempotent sync safety
        again = sync_user_awards(self.db, self.student.id, notify=False)
        self.assertEqual(again["badges"], [])
        self.assertEqual(again["certificates"], [])
        self.assertEqual(self.db.query(Certificate).count(), 1)


if __name__ == "__main__":
    unittest.main()
