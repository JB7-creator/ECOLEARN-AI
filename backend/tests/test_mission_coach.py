"""AI mission coach tests (Slice 3 — challenges recommend-only coach).

TEST CLASSIFICATION (mirrors test_analytics_dashboard_rbac.py):
- HTTP tests run through the real FastAPI stack: real JWT verification (HS256),
  real bearer extraction, real DB role loading, real require_roles RBAC.
- MOCKED/ISOLATED: in-memory SQLite (StaticPool), test-scoped Settings, fake
  capturing gateway objects (no provider calls ever leave the process).
- Self-contained (no conftest).

Covers: RBAC (non-student 403), insufficient honest data short-circuit (zero AI
calls), recommend-only guarantee (no enrollment, no points, no participation
rows), strictly own-data scoping (a second user's attempts never influence
suggestions), AI failure -> deterministic ranking fallback from active
candidates and the user's OWN weakest topics, disabled gateway with zero quota
rows, already-submitted challenge exclusion, and real reserve_daily_slot
exhaustion -> 429 shape.
"""

from __future__ import annotations

import json
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

import jwt as pyjwt
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import Settings, get_settings  # noqa: E402
from app.core.database import get_db  # noqa: E402
from app.core.models import Base  # noqa: E402
from app.modules.ai.models import AIDailyUsageModel, AIUsageEventModel  # noqa: E402
from app.modules.ai.service import reserve_daily_slot  # noqa: E402
from app.modules.auth.models import User  # noqa: E402
from app.modules.challenges.models import Challenge, ChallengeSubmission, PointLedger  # noqa: E402
from app.modules.challenges.router import router as challenges_router  # noqa: E402
from app.modules.education.models import Assessment, AssessmentAttempt, Topic  # noqa: E402
from app.services.ai_gateway import AIGatewayUnavailableError, AITask, GatewayResponse  # noqa: E402

TEST_SECRET = "unit-test-hs256-secret-not-a-real-credential"
TEST_AUDIENCE = "authenticated"


def _test_settings(**overrides) -> Settings:
    base = dict(
        app_env="test",
        _env_file=None,
        auth_provider="supabase",
        auth_jwks_url="",
        supabase_jwt_secret=TEST_SECRET,
        auth_jwt_audience=TEST_AUDIENCE,
        auth_jwt_issuer="",
        demo_mode=False,
        ai_gateway_enabled=True,
        ai_daily_limit_student=5,
    )
    base.update(overrides)
    return Settings(**base)


class _CoachGateway:
    """Fake gateway: captures task + messages, validates a payload via the schema."""

    def __init__(self, suggestions=None, error: Exception | None = None):
        self.suggestions = suggestions or []
        self.error = error
        self.calls = 0
        self.captured_tasks: list[AITask] = []
        self.captured_messages: list[list[dict]] = []

    def generate_json(self, task, messages, schema, *, temperature=0.0, max_tokens=800):
        self.calls += 1
        self.captured_tasks.append(task)
        self.captured_messages.append([dict(m) for m in messages])
        if self.error is not None:
            raise self.error
        parsed = schema.model_validate({"suggestions": self.suggestions})
        resp = GatewayResponse(
            text=json.dumps({"suggestions": self.suggestions}),
            provider="groq",
            model="groq-test-coach",
            task=task,
            latency_ms=8,
            attempted_providers=("groq",),
            fallback_used=False,
        )
        return parsed, resp


class MissionCoachTest(unittest.TestCase):
    def setUp(self) -> None:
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

        self.settings = _test_settings()
        self.gateway = _CoachGateway()
        self.app = FastAPI()
        self.app.include_router(challenges_router)
        self.app.dependency_overrides[get_db] = override_get_db
        self.app.dependency_overrides[get_settings] = lambda: self.settings
        self.app.state.ai_gateway = self.gateway
        self.client = TestClient(self.app)

        self.student_a = self._make_user("student-a@test.local", "student")
        self.student_b = self._make_user("student-b@test.local", "student")
        self.educator = self._make_user("educator@test.local", "educator")
        self.admin = self._make_user("admin@test.local", "admin")
        self.management = self._make_user("mgmt@test.local", "management")

        self.topic_water = self._make_topic("water-conservation", "Water Conservation")
        self.topic_energy = self._make_topic("renewable-energy", "Renewable Energy")
        self.assessment_water = self._make_assessment(self.topic_water.id, "Water Quiz")
        self.assessment_energy = self._make_assessment(self.topic_energy.id, "Energy Quiz")

        self.challenge_edu = self._make_challenge(
            "Water-saving week", "education", "Reduce dorm water use", 50
        )
        self.challenge_campaign = self._make_challenge(
            "Green campus campaign", "campaign", "Campus-wide green drive", 80
        )

    def tearDown(self) -> None:
        self.client.close()
        self.engine.dispose()

    def _make_user(self, email: str, role: str) -> User:
        db = self.SessionLocal()
        try:
            user = User(
                auth_provider="supabase",
                auth_subject=f"sub-{email}",
                email=email,
                full_name=email.split("@")[0].title(),
                role=role,
                is_active=True,
            )
            db.add(user)
            db.commit()
            db.refresh(user)
            return user
        finally:
            db.close()

    def _make_topic(self, slug: str, title: str) -> Topic:
        db = self.SessionLocal()
        try:
            topic = Topic(slug=slug, title=title, description="desc", sdg_tags=[])
            db.add(topic)
            db.commit()
            db.refresh(topic)
            return topic
        finally:
            db.close()

    def _make_assessment(self, topic_id, title: str) -> Assessment:
        db = self.SessionLocal()
        try:
            assessment = Assessment(topic_id=topic_id, title=title, assessment_kind="quiz")
            db.add(assessment)
            db.commit()
            db.refresh(assessment)
            return assessment
        finally:
            db.close()

    def _make_challenge(self, title: str, domain: str, description: str, points: int) -> Challenge:
        db = self.SessionLocal()
        try:
            challenge = Challenge(
                title=title,
                description=description,
                domain=domain,
                points_reward=points,
                allowed_verifier_roles=["educator"],
                created_by=self.admin.id,
            )
            db.add(challenge)
            db.commit()
            db.refresh(challenge)
            return challenge
        finally:
            db.close()

    def _add_attempt(self, user: User, assessment: Assessment, score_pct: float) -> None:
        db = self.SessionLocal()
        try:
            db.add(
                AssessmentAttempt(
                    user_id=user.id,
                    assessment_id=assessment.id,
                    score_pct=score_pct,
                    correct_count=1,
                    total_questions=2,
                    passed=score_pct >= 70.0,
                    answers_json={},
                )
            )
            db.commit()
        finally:
            db.close()

    def _add_submission(self, user: User, challenge: Challenge) -> None:
        db = self.SessionLocal()
        try:
            db.add(
                ChallengeSubmission(
                    challenge_id=challenge.id,
                    user_id=user.id,
                    summary_note="Already took part in this one.",
                    verification_status="self_reported",
                )
            )
            db.commit()
        finally:
            db.close()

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

    def _headers(self, user: User) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._token_for(user)}"}

    def _coach(self, user: User):
        return self.client.get("/api/challenges/ai-mission-coach", headers=self._headers(user))

    def _counts(self):
        db = self.SessionLocal()
        try:
            return {
                "submissions": len(db.execute(select(ChallengeSubmission)).scalars().all()),
                "points": len(db.execute(select(PointLedger)).scalars().all()),
            }
        finally:
            db.close()

    # ------------------------------------------------------------------
    # RBAC
    # ------------------------------------------------------------------
    def test_non_student_roles_get_403(self):
        for user in (self.educator, self.admin, self.management):
            response = self._coach(user)
            self.assertEqual(response.status_code, 403, msg=user.role)
        self.assertEqual(self.gateway.calls, 0)

    def test_unauthenticated_gets_401(self):
        response = self.client.get("/api/challenges/ai-mission-coach")
        self.assertEqual(response.status_code, 401)

    # ------------------------------------------------------------------
    # Insufficient personal data: honest short-circuit, zero AI
    # ------------------------------------------------------------------
    def test_insufficient_data_short_circuits_before_ai_with_honest_message(self):
        response = self._coach(self.student_b)  # no attempts, no progress
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "insufficient_data")
        self.assertEqual(body["suggestions"], [])
        self.assertIn("no assessment attempts", body["message"].lower())
        self.assertEqual(self.gateway.calls, 0)  # never called the model
        db = self.SessionLocal()
        try:
            self.assertEqual(db.execute(select(AIDailyUsageModel)).scalars().all(), [])
        finally:
            db.close()

    # ------------------------------------------------------------------
    # Recommend-only: no enrollment, no points, no participation rows
    # ------------------------------------------------------------------
    def test_ai_suggestions_are_recommend_only(self):
        self._add_attempt(self.student_a, self.assessment_water, 40.0)
        self.gateway = _CoachGateway(
            suggestions=[
                {
                    "mission_id": str(self.challenge_edu.id),
                    "campaign_id": str(self.challenge_edu.id),
                    "reason": "Weakest topic is water; this challenge builds that skill.",
                    "basis": {"weakest_topic": "water"},
                },
                {
                    "mission_id": str(self.challenge_campaign.id),
                    "campaign_id": str(self.challenge_campaign.id),
                    "reason": "An active campaign you can join.",
                    "basis": {},
                },
            ]
        )
        self.app.state.ai_gateway = self.gateway
        before = self._counts()
        response = self._coach(self.student_a)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["source"], "ai")
        self.assertEqual(len(body["suggestions"]), 2)
        for suggestion in body["suggestions"]:
            self.assertIn("mission_id", suggestion)
            self.assertIn("campaign_id", suggestion)
            self.assertIn("reason", suggestion)
            self.assertIn("basis", suggestion)
        # The AI task is the fast route (no new task invented).
        self.assertEqual(self.gateway.captured_tasks[0], AITask.FAST_ROUTE_JSON)
        after = self._counts()
        self.assertEqual(after["submissions"], before["submissions"])  # no participation rows
        self.assertEqual(after["points"], before["points"])  # no points awarded
        db = self.SessionLocal()
        try:
            challenges = db.execute(select(Challenge)).scalars().all()
            for challenge in challenges:
                self.assertTrue(challenge.is_active)  # nothing mutated
        finally:
            db.close()

    def test_suggestions_outside_candidate_pool_are_sanitized(self):
        self._add_attempt(self.student_a, self.assessment_water, 40.0)
        self.gateway = _CoachGateway(
            suggestions=[
                {
                    "mission_id": str(self.challenge_edu.id),
                    "campaign_id": str(self.challenge_edu.id),
                    "reason": "Real candidate.",
                    "basis": {},
                },
                {
                    "mission_id": "invented-mission-42",
                    "campaign_id": "invented-campaign-42",
                    "reason": "The model invented this mission id.",
                    "basis": {},
                },
            ]
        )
        self.app.state.ai_gateway = self.gateway
        response = self._coach(self.student_a)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["source"], "ai")
        self.assertEqual(len(body["suggestions"]), 1)
        self.assertEqual(body["suggestions"][0]["mission_id"], str(self.challenge_edu.id))

    # ------------------------------------------------------------------
    # Strictly own-data scoping
    # ------------------------------------------------------------------
    def test_second_users_attempts_never_influence_suggestions(self):
        # Student A is weak at water; student B is weak at energy ONLY.
        self._add_attempt(self.student_a, self.assessment_water, 30.0)
        self._add_attempt(self.student_b, self.assessment_energy, 95.0)
        self.gateway = _CoachGateway(
            suggestions=[
                {
                    "mission_id": str(self.challenge_edu.id),
                    "campaign_id": str(self.challenge_edu.id),
                    "reason": "Based on your own weakest topic.",
                    "basis": {},
                }
            ]
        )
        self.app.state.ai_gateway = self.gateway
        response = self._coach(self.student_a)
        self.assertEqual(response.status_code, 200)
        user_content = self.gateway.captured_messages[0][1]["content"]
        own_data = json.loads(user_content)
        topic_titles = [t["topic_title"] for t in own_data["weakest_topics"]]
        self.assertIn("Water Conservation", topic_titles)
        self.assertNotIn("Renewable Energy", topic_titles)  # B's data never leaks in
        self.assertEqual(own_data["completed_lesson_count"], 0)

    def test_already_submitted_challenge_is_never_suggested(self):
        self._add_attempt(self.student_a, self.assessment_water, 40.0)
        self._add_submission(self.student_a, self.challenge_edu)
        self.gateway = _CoachGateway(error=AIGatewayUnavailableError("All providers failed.", attempted=["groq"]))
        self.app.state.ai_gateway = self.gateway
        response = self._coach(self.student_a)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["source"], "deterministic_fallback")
        mission_ids = [s["mission_id"] for s in body["suggestions"]]
        self.assertNotIn(str(self.challenge_edu.id), mission_ids)

    # ------------------------------------------------------------------
    # AI failure -> deterministic ranking fallback from own data
    # ------------------------------------------------------------------
    def test_ai_failure_falls_back_to_deterministic_ranking(self):
        self._add_attempt(self.student_a, self.assessment_water, 35.0)
        self.gateway = _CoachGateway(error=AIGatewayUnavailableError("All providers failed.", attempted=["groq"]))
        self.app.state.ai_gateway = self.gateway
        response = self._coach(self.student_a)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["source"], "deterministic_fallback")
        suggestions = body["suggestions"]
        self.assertEqual(len(suggestions), 2)  # both active candidates
        # Education-domain challenge ranks first, aligned to the OWN weakest topic.
        self.assertEqual(suggestions[0]["mission_id"], str(self.challenge_edu.id))
        self.assertIn("Water Conservation", suggestions[0]["reason"])
        self.assertEqual(suggestions[0]["basis"]["average_score_pct"], 35.0)
        before = self._counts()
        self.assertEqual(before["submissions"], 0)
        self.assertEqual(before["points"], 0)

    def test_schema_invalid_ai_output_falls_back_deterministically(self):
        self._add_attempt(self.student_a, self.assessment_water, 35.0)
        # Suggestions referencing unknown missions only -> sanitized to empty -> fallback.
        self.gateway = _CoachGateway(
            suggestions=[{"mission_id": "ghost", "reason": "Invented mission.", "basis": {}}]
        )
        self.app.state.ai_gateway = self.gateway
        response = self._coach(self.student_a)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["source"], "deterministic_fallback")
        self.assertGreater(len(body["suggestions"]), 0)

    # ------------------------------------------------------------------
    # Governance
    # ------------------------------------------------------------------
    def test_gateway_disabled_uses_fallback_with_zero_quota_rows(self):
        self._add_attempt(self.student_a, self.assessment_water, 35.0)
        self.settings = _test_settings(ai_gateway_enabled=False)
        self.gateway = _CoachGateway(
            error=AIGatewayUnavailableError("External AI gateway is disabled.", attempted=[])
        )
        self.app.state.ai_gateway = self.gateway
        response = self._coach(self.student_a)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["source"], "deterministic_fallback")
        self.assertEqual(self.gateway.calls, 1)  # short-circuit still runs invoke()
        db = self.SessionLocal()
        try:
            self.assertEqual(db.execute(select(AIDailyUsageModel)).scalars().all(), [])
            self.assertEqual(db.execute(select(AIUsageEventModel)).scalars().all(), [])
        finally:
            db.close()

    def test_rate_limited_student_coach_maps_to_http_429(self):
        self._add_attempt(self.student_a, self.assessment_water, 35.0)
        self.settings = _test_settings(ai_daily_limit_student=1)
        db = self.SessionLocal()
        try:
            reserve_daily_slot(
                db, user_id=self.student_a.id, role="student", settings=self.settings
            )
            db.commit()
        finally:
            db.close()
        response = self._coach(self.student_a)
        self.assertEqual(response.status_code, 429)
        detail = response.json()["detail"]
        self.assertEqual(detail["limit"], 1)
        self.assertEqual(detail["used"], 1)
        self.assertIn("T", detail["reset_at"])  # isoformat
        self.assertEqual(detail["timezone"], self.settings.ai_rate_limit_timezone)
        self.assertEqual(self.gateway.calls, 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
