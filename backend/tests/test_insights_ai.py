"""Management insight AI tests (Slice 3 — analytics governed synthesis).

TEST CLASSIFICATION (mirrors test_analytics_dashboard_rbac.py):
- HTTP tests run through the real FastAPI stack: real JWT verification (HS256),
  real bearer extraction, real DB role loading, real require_roles RBAC.
- MOCKED/ISOLATED: in-memory SQLite (StaticPool), test-scoped Settings, fake
  capturing gateway objects (no provider calls ever leave the process).
- Self-contained (no conftest).

Covers: RBAC (student/educator 403), prompt contains ONLY the official KPI
envelope JSON (captured fake gateway), evidence sanitation of unknown KPI keys,
disabled-gateway honest "unavailable" fallback with ZERO ai_daily_usage rows,
all-providers-failed unavailable path still returning existing rows, real
reserve_daily_slot exhaustion -> 429 shape, and the audited accept/dismiss
decision flow (409 on re-decide).
"""

from __future__ import annotations

import json
import sys
import unittest
from datetime import datetime, timedelta, timezone
from decimal import Decimal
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
from app.modules.ai.models import (  # noqa: E402
    AIDailyUsageModel,
    AIRecommendationModel,
    AIUsageEventModel,
)
from app.modules.ai.service import reserve_daily_slot  # noqa: E402
from app.modules.analytics.router import (  # noqa: E402
    compute_institutional_dashboard,
    router as analytics_router,
)
from app.modules.auth.models import AuditLog, User  # noqa: E402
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
        ai_daily_limit_management=5,
    )
    base.update(overrides)
    return Settings(**base)


class _InsightsGateway:
    """Fake gateway: captures task + messages, validates a payload via the schema."""

    def __init__(self, recommendations=None, error: Exception | None = None):
        self.recommendations = recommendations or []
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
        parsed = schema.model_validate({"recommendations": self.recommendations})
        text = json.dumps({"recommendations": self.recommendations})
        resp = GatewayResponse(
            text=text,
            provider="gemini",
            model="gem-test-insights",
            task=task,
            latency_ms=12,
            attempted_providers=("gemini",),
            fallback_used=False,
        )
        return parsed, resp


class InsightsAITest(unittest.TestCase):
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
        self.gateway = _InsightsGateway()
        self.app = FastAPI()
        self.app.include_router(analytics_router)
        self.app.dependency_overrides[get_db] = override_get_db
        self.app.dependency_overrides[get_settings] = lambda: self.settings
        self.app.state.ai_gateway = self.gateway
        self.client = TestClient(self.app)

        self.users = {
            "admin": self._make_user("admin@test.local", "admin"),
            "management": self._make_user("mgmt@test.local", "management"),
            "student": self._make_user("student@test.local", "student"),
            "educator": self._make_user("educator@test.local", "educator"),
        }

    def tearDown(self) -> None:
        self.client.close()
        self.engine.dispose()

    def _make_user(self, email: str, role: str) -> User:
        user = User(
            auth_provider="supabase",
            auth_subject=f"sub-{email}",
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

    def _stored_rows(self):
        db = self.SessionLocal()
        try:
            return db.execute(select(AIRecommendationModel)).scalars().all()
        finally:
            db.close()

    # ------------------------------------------------------------------
    # RBAC
    # ------------------------------------------------------------------
    def test_insights_endpoints_require_authentication(self):
        self.assertEqual(self.client.post("/api/analytics/insights/refresh").status_code, 401)
        self.assertEqual(self.client.get("/api/analytics/insights").status_code, 401)

    def test_student_gets_403_on_insights_endpoints(self):
        refresh = self.client.post("/api/analytics/insights/refresh", headers=self._headers("student"))
        listing = self.client.get("/api/analytics/insights", headers=self._headers("student"))
        decision = self.client.post(
            "/api/analytics/insights/00000000-0000-0000-0000-000000000000/decision",
            headers=self._headers("student"),
            json={"action": "accept"},
        )
        self.assertEqual(refresh.status_code, 403)
        self.assertEqual(listing.status_code, 403)
        self.assertEqual(decision.status_code, 403)
        self.assertEqual(self.gateway.calls, 0)

    def test_educator_gets_403_on_insights_endpoints(self):
        refresh = self.client.post("/api/analytics/insights/refresh", headers=self._headers("educator"))
        listing = self.client.get("/api/analytics/insights", headers=self._headers("educator"))
        self.assertEqual(refresh.status_code, 403)
        self.assertEqual(listing.status_code, 403)

    # ------------------------------------------------------------------
    # Prompt contains ONLY the official envelope JSON
    # ------------------------------------------------------------------
    def test_prompt_user_message_is_exactly_the_envelope_json(self):
        self.gateway = _InsightsGateway(
            recommendations=[
                {
                    "title": "Investigate meter spike",
                    "body": "Open investigations rose while readings stay low; investigate meters.",
                    "evidence": [{"kpi_key": "open_resource_investigations"}],
                    "suggested_owner_role": "facilities_staff",
                }
            ]
        )
        self.app.state.ai_gateway = self.gateway
        response = self.client.post("/api/analytics/insights/refresh", headers=self._headers("management"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.gateway.calls, 1)
        # The AI task is the deep-reasoning route (no new task invented).
        self.assertEqual(self.gateway.captured_tasks[0], AITask.DEEP_REASONING_SYNTHESIS)
        sent = self.gateway.captured_messages[0]
        # The user message parses as JSON and equals the official envelope exactly.
        db = self.SessionLocal()
        try:
            expected_envelope = compute_institutional_dashboard(db=db, include_synthetic=False)
        finally:
            db.close()
        parsed_user_content = json.loads(sent[1]["content"])
        self.assertEqual(parsed_user_content, expected_envelope)
        # Every envelope KPI is traceable.
        self.assertEqual(
            {kpi["key"] for kpi in parsed_user_content["kpis"]},
            {kpi["key"] for kpi in expected_envelope["kpis"]},
        )
        body = response.json()
        self.assertEqual(body["status"], "ok")
        rows = self._stored_rows()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].status, "proposed")  # "pending" == undecided/proposed
        self.assertEqual(rows[0].kind, "management_insight")

    def test_unknown_kpi_evidence_is_sanitized_and_values_come_from_envelope(self):
        self.gateway = _InsightsGateway(
            recommendations=[
                {
                    "title": "Grounded recommendation",
                    "body": "Open investigations indicate meters worth a physical walkthrough.",
                    "evidence": [{"kpi_key": "open_resource_investigations"}],
                    "suggested_owner_role": "facilities_staff",
                },
                {
                    "title": "Invented recommendation",
                    "body": "This one cites a KPI the envelopes never contained at all.",
                    "evidence": [{"kpi_key": "made_up_kpi_key"}],
                },
            ]
        )
        self.app.state.ai_gateway = self.gateway
        response = self.client.post("/api/analytics/insights/refresh", headers=self._headers("management"))
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertIn("message", body)  # honest note about the dropped recommendation
        rows = self._stored_rows()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].title, "Grounded recommendation")
        evidence = rows[0].evidence_json
        self.assertEqual(len(evidence), 1)
        self.assertEqual(evidence[0]["kpi_key"], "open_resource_investigations")
        # The cited VALUE is copied from the envelope (0 measured investigations),
        # never from model text.
        self.assertEqual(evidence[0]["value"], 0)
        self.assertIn("period", evidence[0])
        self.assertIn("calculation_method", evidence[0])

    # ------------------------------------------------------------------
    # Disabled gateway / all providers failed: honest unavailable
    # ------------------------------------------------------------------
    def test_gateway_disabled_returns_unavailable_with_zero_quota_rows(self):
        self.settings = _test_settings(ai_gateway_enabled=False)
        self.gateway = _InsightsGateway(
            error=AIGatewayUnavailableError("External AI gateway is disabled.", attempted=[])
        )
        self.app.state.ai_gateway = self.gateway
        response = self.client.post("/api/analytics/insights/refresh", headers=self._headers("management"))
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "unavailable")
        self.assertIn("unavailable", body["message"].lower())
        self.assertEqual(body["recommendations"], [])  # NOTHING fabricated
        self.assertEqual(self.gateway.calls, 1)  # short-circuit still runs invoke()
        db = self.SessionLocal()
        try:
            self.assertEqual(db.execute(select(AIDailyUsageModel)).scalars().all(), [])
            self.assertEqual(db.execute(select(AIUsageEventModel)).scalars().all(), [])
        finally:
            db.close()

    def test_all_providers_failed_returns_existing_rows_without_fabrication(self):
        existing = AIRecommendationModel(
            kind="management_insight",
            status="proposed",
            title="Previously stored insight",
            body="Stored before the outage.",
            evidence_json=[],
        )
        db = self.SessionLocal()
        try:
            db.add(existing)
            db.commit()
        finally:
            db.close()
        self.gateway = _InsightsGateway(
            error=AIGatewayUnavailableError("All providers failed.", attempted=["gemini"])
        )
        self.app.state.ai_gateway = self.gateway
        response = self.client.post("/api/analytics/insights/refresh", headers=self._headers("management"))
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "unavailable")
        self.assertEqual(len(body["recommendations"]), 1)
        self.assertEqual(body["recommendations"][0]["title"], "Previously stored insight")
        # Only the pre-existing row exists — no fabricated rows were added.
        self.assertEqual(len(self._stored_rows()), 1)

    def test_schema_invalid_ai_output_stores_nothing_and_reports_unavailable(self):
        self.gateway = _InsightsGateway(
            recommendations=[
                {
                    "title": "Missing evidence recommendation",
                    "body": "No evidence list at all should fail the strict schema.",
                }
            ]
        )
        self.app.state.ai_gateway = self.gateway
        response = self.client.post("/api/analytics/insights/refresh", headers=self._headers("management"))
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "unavailable")
        self.assertEqual(body["recommendations"], [])

    # ------------------------------------------------------------------
    # Rate limiting (real reserve_daily_slot exhaustion)
    # ------------------------------------------------------------------
    def test_rate_limited_management_refresh_maps_to_http_429(self):
        self.settings = _test_settings(ai_daily_limit_management=1)
        db = self.SessionLocal()
        try:
            reserve_daily_slot(
                db, user_id=self.users["management"].id, role="management", settings=self.settings
            )
            db.commit()
        finally:
            db.close()
        response = self.client.post("/api/analytics/insights/refresh", headers=self._headers("management"))
        self.assertEqual(response.status_code, 429)
        detail = response.json()["detail"]
        self.assertEqual(detail["limit"], 1)
        self.assertEqual(detail["used"], 1)
        self.assertIn("T", detail["reset_at"])  # isoformat
        self.assertEqual(detail["timezone"], self.settings.ai_rate_limit_timezone)
        self.assertEqual(self.gateway.calls, 0)

    # ------------------------------------------------------------------
    # Decision flow (accept/dismiss, 409, audit)
    # ------------------------------------------------------------------
    def _seed_one_row(self) -> str:
        row = AIRecommendationModel(
            kind="management_insight",
            status="proposed",
            title="Decide me",
            body="A recommendation awaiting a management decision.",
            evidence_json=[],
        )
        db = self.SessionLocal()
        try:
            db.add(row)
            db.commit()
            db.refresh(row)
            return str(row.id)
        finally:
            db.close()

    def test_decision_accept_updates_status_and_writes_audit(self):
        insight_id = self._seed_one_row()
        response = self.client.post(
            f"/api/analytics/insights/{insight_id}/decision",
            headers=self._headers("management"),
            json={"action": "accept"},
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "accepted")
        self.assertIsNotNone(body["decided_at"])
        # Audited with the same audit-log pattern used elsewhere.
        db = self.SessionLocal()
        try:
            entry = db.execute(
                select(AuditLog).where(AuditLog.action == "analytics.insight.decided")
            ).scalar_one()
            self.assertEqual(entry.entity_type, "ai_recommendation")
            self.assertEqual(entry.entity_id, insight_id)
            self.assertEqual(entry.after_json["status"], "accepted")
        finally:
            db.close()

    def test_decision_dismiss_and_conflict_on_second_decision(self):
        insight_id = self._seed_one_row()
        first = self.client.post(
            f"/api/analytics/insights/{insight_id}/decision",
            headers=self._headers("admin"),
            json={"action": "dismiss"},
        )
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json()["status"], "dismissed")
        second = self.client.post(
            f"/api/analytics/insights/{insight_id}/decision",
            headers=self._headers("admin"),
            json={"action": "accept"},
        )
        self.assertEqual(second.status_code, 409)

    def test_decision_unknown_insight_404(self):
        response = self.client.post(
            "/api/analytics/insights/00000000-0000-0000-0000-000000000000/decision",
            headers=self._headers("management"),
            json={"action": "accept"},
        )
        self.assertEqual(response.status_code, 404)

    def test_list_insights_newest_first_includes_decided(self):
        db = self.SessionLocal()
        try:
            base = datetime(2026, 12, 20, 8, 0, 0, tzinfo=timezone.utc)
            for idx, status_value in enumerate(("proposed", "accepted", "dismissed")):
                db.add(
                    AIRecommendationModel(
                        kind="management_insight",
                        status=status_value,
                        title=f"Insight {idx}",
                        body="Body text.",
                        evidence_json=[],
                        created_at=base + timedelta(minutes=idx),
                    )
                )
            db.commit()
        finally:
            db.close()
        response = self.client.get("/api/analytics/insights", headers=self._headers("management"))
        self.assertEqual(response.status_code, 200)
        rows = response.json()
        self.assertEqual([r["title"] for r in rows], ["Insight 2", "Insight 1", "Insight 0"])
        self.assertEqual([r["status"] for r in rows], ["dismissed", "accepted", "proposed"])

    def test_missing_kpis_are_labeled_missing_never_zero(self):
        # Empty DB: verified_waste_recovery_kg etc. are NULL (missing), never 0.
        self.gateway = _InsightsGateway(
            recommendations=[
                {
                    "title": "Any insight",
                    "body": "Recommendation body regardless of the missing-data note.",
                    "evidence": [{"kpi_key": "open_resource_investigations"}],
                }
            ]
        )
        self.app.state.ai_gateway = self.gateway
        response = self.client.post("/api/analytics/insights/refresh", headers=self._headers("management"))
        self.assertEqual(response.status_code, 200)
        row = self._stored_rows()[0]
        self.assertIn("missing", (row.missing_data_note or "").lower())
        self.assertIn("verified_waste_recovery_kg", row.missing_data_note)


if __name__ == "__main__":
    unittest.main(verbosity=2)
