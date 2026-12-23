"""Personal coach tests (deterministic, no AI) — Slice 2 education intelligence.

Self-contained (no conftest), in-memory SQLite, direct-call pattern. Covers
priority ordering (due spaced reviews > pathway items > weakest topic >
get-started), the 2/7/16-day review intervals, passing attempts never generating
reviews, STRICT owner scoping, and /coach/next vs /coach/reviews consistency.
"""

from __future__ import annotations

import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from uuid import UUID

from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import seed  # noqa: E402
from app.core.models import (  # noqa: E402
    Assessment,
    Base,
    Institution,
    Lesson,
    Question,
    QuestionOption,
    User,
)
from app.core.security import AuthenticatedUser, Role  # noqa: E402
from app.modules.education.models import AssessmentAttempt, PathwayItem  # noqa: E402
from app.modules.education.router import coach_next, coach_reviews  # noqa: E402


def _attempt(*, user_id: UUID, assessment_id, score: float, days_ago: int, total: int = 3):
    return AssessmentAttempt(
        user_id=user_id,
        assessment_id=assessment_id,
        score_pct=score,
        correct_count=round(score / 100 * total),
        total_questions=total,
        passed=score >= 70,
        answers_json={},
        submitted_at=datetime.now(timezone.utc) - timedelta(days=days_ago),
    )


class CoachTest(unittest.TestCase):
    def setUp(self):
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
        self.other = self._make_user("other@a.ac.ke", Role.STUDENT)

        self.quiz = self.db.execute(select(Assessment)).scalar_one()  # starter quiz (waste topic)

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

    def _second_topic_quiz(self) -> Assessment:
        """A second quiz in the water-conservation topic for weakest-topic tests."""
        topic = self.db.execute(select(Lesson).where(Lesson.slug == "water-anomaly-investigation")).scalar_one()
        quiz = Assessment(topic_id=topic.topic_id, title="Water Check", assessment_kind="quiz",
                          pass_threshold_pct=70.0)
        self.db.add(quiz)
        self.db.flush()
        question = Question(assessment_id=quiz.id, prompt="Water?", explanation="Because.", sort_order=1)
        self.db.add(question)
        self.db.flush()
        self.db.add_all([
            QuestionOption(question_id=question.id, label="A", is_correct=True),
            QuestionOption(question_id=question.id, label="B", is_correct=False),
        ])
        self.db.commit()
        self.db.refresh(quiz)
        return quiz

    # ------------------------------------------------------------------
    # Fresh user
    # ------------------------------------------------------------------
    def test_fresh_user_gets_get_started_first_approved_lesson(self):
        result = coach_next(self.student, self.db)
        self.assertEqual(result["status"], "ok")
        recommendation = result["recommendation"]
        self.assertEqual(recommendation["kind"], "start_lesson")
        self.assertEqual(recommendation["reason_code"], "get_started")
        self.assertEqual(recommendation["reason_text"], "Start your first EcoLearn lesson.")
        # Ordered by topic title then lesson title: kenya-grid-context (Renewable Energy) wins.
        expected = self.db.execute(
            select(Lesson).where(Lesson.slug == "kenya-grid-context")
        ).scalar_one()
        self.assertEqual(recommendation["lesson_id"], str(expected.id))
        self.assertIn("lesson_id", recommendation["basis"])
        self.assertIn("topic_id", recommendation["basis"])

    def test_no_recommendation_when_everything_completed(self):
        from app.modules.education.models import UserLessonProgress

        lessons = self.db.execute(select(Lesson)).scalars().all()
        for lesson in lessons:
            self.db.add(
                UserLessonProgress(
                    user_id=self.student.id, lesson_id=lesson.id, completed=True,
                    completed_at=datetime.now(timezone.utc),
                )
            )
        self.db.commit()
        result = coach_next(self.student, self.db)
        self.assertIsNone(result["recommendation"])
        self.assertEqual(result["status"], "no_recommendation")

    # ------------------------------------------------------------------
    # Spaced reviews
    # ------------------------------------------------------------------
    def test_weak_attempt_three_days_ago_is_due_for_review(self):
        self.db.add(_attempt(user_id=self.student.id, assessment_id=self.quiz.id, score=40, days_ago=3))
        self.db.commit()
        result = coach_next(self.student, self.db)
        recommendation = result["recommendation"]
        self.assertEqual(recommendation["kind"], "review_quiz")
        self.assertEqual(recommendation["reason_code"], "spaced_review")
        self.assertEqual(recommendation["priority"], 1)
        self.assertEqual(recommendation["title"], f"Review: {self.quiz.title}")
        self.assertIn("You scored 40% 3 days ago", recommendation["reason_text"])
        self.assertEqual(recommendation["evidence"]["score_pct"], 40)
        self.assertEqual(recommendation["evidence"]["interval_days"], 2)
        self.assertEqual(recommendation["evidence"]["attempt_count"], 1)

    def test_recent_attempt_is_not_due(self):
        self.db.add(_attempt(user_id=self.student.id, assessment_id=self.quiz.id, score=40, days_ago=1))
        self.db.commit()
        result = coach_next(self.student, self.db)
        # Not due -> falls through to the get-started fallback.
        self.assertEqual(result["recommendation"]["kind"], "start_lesson")
        self.assertEqual(coach_reviews(self.student, self.db), [])

    def test_passing_attempt_never_generates_a_review(self):
        self.db.add(_attempt(user_id=self.student.id, assessment_id=self.quiz.id, score=100, days_ago=30))
        self.db.commit()
        self.assertEqual(coach_reviews(self.student, self.db), [])

    def test_second_and_third_attempt_intervals(self):
        # 2nd attempt (score 50, 8 days ago — the most recent of two): interval 7 -> due.
        self.db.add(_attempt(user_id=self.student.id, assessment_id=self.quiz.id, score=40, days_ago=20))
        self.db.add(_attempt(user_id=self.student.id, assessment_id=self.quiz.id, score=50, days_ago=8))
        self.db.commit()
        reviews = coach_reviews(self.student, self.db)
        self.assertEqual(len(reviews), 1)
        self.assertEqual(reviews[0]["evidence"]["interval_days"], 7)
        self.assertEqual(reviews[0]["evidence"]["score_pct"], 50)  # latest attempt wins

        def _reset_attempts():
            for attempt_row in self.db.execute(select(AssessmentAttempt)).scalars().all():
                self.db.delete(attempt_row)
            self.db.commit()

        # 3rd attempt (score 45, 17 days ago — most recent of three): interval 16 -> due.
        _reset_attempts()
        self.db.add(_attempt(user_id=self.student.id, assessment_id=self.quiz.id, score=50, days_ago=60))
        self.db.add(_attempt(user_id=self.student.id, assessment_id=self.quiz.id, score=50, days_ago=30))
        self.db.add(_attempt(user_id=self.student.id, assessment_id=self.quiz.id, score=45, days_ago=17))
        self.db.commit()
        reviews = coach_reviews(self.student, self.db)
        self.assertEqual(len(reviews), 1)
        self.assertEqual(reviews[0]["evidence"]["interval_days"], 16)

        # 3rd attempt 15 days ago is NOT due (interval 16).
        _reset_attempts()
        self.db.add(_attempt(user_id=self.student.id, assessment_id=self.quiz.id, score=50, days_ago=60))
        self.db.add(_attempt(user_id=self.student.id, assessment_id=self.quiz.id, score=50, days_ago=45))
        self.db.add(_attempt(user_id=self.student.id, assessment_id=self.quiz.id, score=45, days_ago=15))
        self.db.commit()
        self.assertEqual(coach_reviews(self.student, self.db), [])

    # ------------------------------------------------------------------
    # Pathway items
    # ------------------------------------------------------------------
    def test_unresolved_pathway_item_becomes_start_lesson(self):
        lesson = self.db.execute(select(Lesson).where(Lesson.slug == "waste-segregation-basics")).scalar_one()
        self.db.add(
            PathwayItem(
                user_id=self.student.id,
                topic_id=lesson.topic_id,
                lesson_id=lesson.id,
                reason_code="weak_assessment_score",
                reason_text="Scored 33.3% on 'Waste Segregation & Honesty Check'.",
            )
        )
        self.db.commit()
        result = coach_next(self.student, self.db)
        recommendation = result["recommendation"]
        self.assertEqual(recommendation["priority"], 2)
        self.assertEqual(recommendation["kind"], "start_lesson")
        self.assertEqual(recommendation["reason_code"], "weak_assessment_score")
        self.assertEqual(recommendation["lesson_id"], str(lesson.id))
        self.assertEqual(recommendation["title"], lesson.title)

    def test_completed_pathway_lesson_is_skipped(self):
        from app.modules.education.models import UserLessonProgress

        lesson = self.db.execute(select(Lesson).where(Lesson.slug == "waste-segregation-basics")).scalar_one()
        self.db.add(
            PathwayItem(
                user_id=self.student.id,
                topic_id=lesson.topic_id,
                lesson_id=lesson.id,
                reason_code="weak_assessment_score",
                reason_text="Scored low.",
            )
        )
        self.db.add(
            UserLessonProgress(
                user_id=self.student.id, lesson_id=lesson.id, completed=True,
                completed_at=datetime.now(timezone.utc),
            )
        )
        self.db.commit()
        result = coach_next(self.student, self.db)
        self.assertNotEqual(result["recommendation"].get("lesson_id"), str(lesson.id))

    # ------------------------------------------------------------------
    # Weakest topic
    # ------------------------------------------------------------------
    def test_weakest_topic_selects_first_uncompleted_lesson(self):
        water_quiz = self._second_topic_quiz()
        # Recent attempts (1 day ago -> never due) so weak-topic is the top candidate.
        self.db.add(_attempt(user_id=self.student.id, assessment_id=self.quiz.id, score=40, days_ago=1))
        self.db.add(_attempt(user_id=self.student.id, assessment_id=water_quiz.id, score=90, days_ago=1))
        self.db.commit()
        result = coach_next(self.student, self.db)
        recommendation = result["recommendation"]
        self.assertEqual(recommendation["priority"], 3)
        self.assertEqual(recommendation["reason_code"], "weak_topic")
        self.assertIn("Your average in Waste Management & Circularity is 40%", recommendation["reason_text"])
        expected = self.db.execute(
            select(Lesson).where(Lesson.slug == "waste-segregation-basics")
        ).scalar_one()
        self.assertEqual(recommendation["lesson_id"], str(expected.id))

    # ------------------------------------------------------------------
    # Owner scoping
    # ------------------------------------------------------------------
    def test_coaching_is_strictly_scoped_to_the_calling_user(self):
        # User A has a weak, due attempt; user B has NO data at all.
        self.db.add(_attempt(user_id=self.student.id, assessment_id=self.quiz.id, score=40, days_ago=3))
        self.db.commit()

        a_next = coach_next(self.student, self.db)["recommendation"]
        b_next = coach_next(self.other, self.db)["recommendation"]

        self.assertEqual(a_next["kind"], "review_quiz")
        # B must NEVER see A's attempt-derived recommendation.
        self.assertEqual(b_next["kind"], "start_lesson")
        self.assertEqual(b_next["reason_code"], "get_started")
        self.assertNotIn("review", b_next["title"].lower())
        self.assertEqual(coach_reviews(self.other, self.db), [])

    def test_next_and_reviews_are_consistent(self):
        self.db.add(_attempt(user_id=self.student.id, assessment_id=self.quiz.id, score=40, days_ago=3))
        self.db.add(_attempt(user_id=self.other.id, assessment_id=self.quiz.id, score=30, days_ago=5))
        self.db.commit()
        reviews = coach_reviews(self.student, self.db)
        self.assertEqual(len(reviews), 1)
        next_recommendation = coach_next(self.student, self.db)["recommendation"]
        self.assertEqual(next_recommendation, reviews[0])


if __name__ == "__main__":
    unittest.main(verbosity=2)
