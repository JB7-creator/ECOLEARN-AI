"""Facilities anomaly AI explanation tests (Slice 3 — resources governed explainer).

TEST CLASSIFICATION (mirrors test_analytics_dashboard_rbac.py):
- HTTP tests run through the real FastAPI stack: real JWT verification (HS256),
  real bearer extraction, real DB role loading, real require_roles RBAC.
- MOCKED/ISOLATED: in-memory SQLite (StaticPool), test-scoped Settings, fake
  capturing gateway objects (no provider calls ever leave the process).
- Self-contained (no conftest).

Covers: RBAC (non-facilities 403), fixed disclaimer on BOTH the AI and
deterministic-fallback paths, never claims a confirmed fault (sanitation),
cross-institution anomaly -> 404, read-only guarantee (no meter corrections, no
work orders, no anomaly status change), disabled gateway with zero quota rows,
and real reserve_daily_slot exhaustion -> 429 shape.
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
from app.core.models import Base, Institution  # noqa: E402
from app.modules.ai.models import AIDailyUsageModel, AIUsageEventModel  # noqa: E402
from app.modules.ai.service import reserve_daily_slot  # noqa: E402
from app.modules.auth.models import Building, User  # noqa: E402
from app.modules.resources.models import (  # noqa: E402
    Meter,
    ResourceAnomaly,
    ResourceReading,
)
from app.modules.resources.router import (  # noqa: E402
    ANOMALY_EXPLANATION_DISCLAIMER,
    router as resources_router,
)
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
        ai_daily_limit_facilities_staff=5,
    )
    base.update(overrides)
    return Settings(**base)


class _AnomalyGateway:
    """Fake gateway: captures task + messages, validates a payload via the schema."""

    def __init__(self, payload=None, error: Exception | None = None):
        self.payload = payload or {"possible_causes": ["x"], "inspection_checklist": ["y"]}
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
        parsed = schema.model_validate(self.payload)
        resp = GatewayResponse(
            text=json.dumps(self.payload),
            provider="gemini",
            model="gem-test-facilities",
            task=task,
            latency_ms=9,
            attempted_providers=("gemini",),
            fallback_used=False,
        )
        return parsed, resp


class FacilitiesAIExplanationTest(unittest.TestCase):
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
        self.gateway = _AnomalyGateway()
        self.app = FastAPI()
        self.app.include_router(resources_router)
        self.app.dependency_overrides[get_db] = override_get_db
        self.app.dependency_overrides[get_settings] = lambda: self.settings
        self.app.state.ai_gateway = self.gateway
        self.client = TestClient(self.app)

        self.inst_a = self._make_institution("Inst A", "INST_A")
        self.inst_b = self._make_institution("Inst B", "INST_B")
        self.facilities = self._make_user("facilities@test.local", "facilities_staff", self.inst_a.id)
        self.admin = self._make_user("admin@test.local", "admin", self.inst_a.id)
        self.management = self._make_user("mgmt@test.local", "management", self.inst_a.id)
        self.student = self._make_user("student@test.local", "student", self.inst_a.id)
        self.facilities_b = self._make_user("facilities-b@test.local", "facilities_staff", self.inst_b.id)

        self.building = self._make_building("BLDG_A", "Main Block", self.inst_a.id)
        self.building_b = self._make_building("BLDG_B", "Other Block", self.inst_b.id)
        self.meter = self._make_meter("MTR-A-1", self.building.id, "water", "m3")
        self.anomaly = self._make_anomaly(self.meter.id, observed="180.0", expected="42.0")

    def tearDown(self) -> None:
        self.client.close()
        self.engine.dispose()

    def _make_institution(self, name: str, code: str) -> Institution:
        db = self.SessionLocal()
        try:
            inst = Institution(name=name, code=code)
            db.add(inst)
            db.commit()
            db.refresh(inst)
            return inst
        finally:
            db.close()

    def _make_building(self, code: str, name: str, institution_id) -> Building:
        db = self.SessionLocal()
        try:
            building = Building(institution_id=institution_id, code=code, name=name)
            db.add(building)
            db.commit()
            db.refresh(building)
            return building
        finally:
            db.close()

    def _make_user(self, email: str, role: str, institution_id) -> User:
        db = self.SessionLocal()
        try:
            user = User(
                institution_id=institution_id,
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

    def _make_meter(self, code: str, building_id, utility_type: str, unit: str) -> Meter:
        db = self.SessionLocal()
        try:
            meter = Meter(
                building_id=building_id,
                code=code,
                label=f"Meter {code}",
                utility_type=utility_type,
                unit=unit,
            )
            db.add(meter)
            db.commit()
            db.refresh(meter)
            return meter
        finally:
            db.close()

    def _make_anomaly(
        self,
        meter_id,
        *,
        observed: str,
        expected: str,
        status_value: str = "open_investigation",
    ) -> ResourceAnomaly:
        db = self.SessionLocal()
        try:
            anomaly = ResourceAnomaly(
                meter_id=meter_id,
                bucket_date="2026-12-20",
                observed_delta=Decimal(observed),
                expected_value=Decimal(expected),
                upper_bound=Decimal("60.0"),
                detector_method="rolling_median_mad_v1",
                severity_score=0.72,
                explanation=(
                    "Observed 180.00 exceeded upper robust bound 60.00 (prior median 42.00). "
                    "Indicator for physical investigation — not proof of a leak or fault."
                ),
                anomaly_status=status_value,
            )
            db.add(anomaly)
            db.commit()
            db.refresh(anomaly)
            return anomaly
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

    def _explain(self, user: User, anomaly_id=None):
        return self.client.post(
            f"/api/resources/anomalies/{anomaly_id or self.anomaly.id}/ai-explanation",
            headers=self._headers(user),
        )

    # ------------------------------------------------------------------
    # RBAC + scoping
    # ------------------------------------------------------------------
    def test_non_facilities_roles_get_403(self):
        for user in (self.student, self.management):
            response = self._explain(user)
            self.assertEqual(response.status_code, 403, msg=user.role)
        self.assertEqual(self.gateway.calls, 0)

    def test_facilities_staff_and_admin_get_200(self):
        self.gateway = _AnomalyGateway(
            payload={
                "possible_causes": ["Irrigation may have run longer than scheduled"],
                "inspection_checklist": ["Check the irrigation controller schedule"],
            }
        )
        self.app.state.ai_gateway = self.gateway
        for user in (self.facilities, self.admin):
            response = self._explain(user)
            self.assertEqual(response.status_code, 200, msg=user.role)
            self.assertEqual(response.json()["source"], "ai")

    def test_cross_institution_anomaly_returns_404(self):
        # An anomaly in institution B is indistinguishable from a missing one.
        meter_b = self._make_meter("MTR-B-1", self.building_b.id, "water", "m3")
        anomaly_b = self._make_anomaly(meter_b.id, observed="90.0", expected="10.0")
        response = self._explain(self.facilities, anomaly_id=anomaly_b.id)
        self.assertEqual(response.status_code, 404)
        self.assertEqual(self.gateway.calls, 0)

    def test_unknown_anomaly_returns_404(self):
        response = self._explain(self.facilities, anomaly_id="00000000-0000-0000-0000-000000000000")
        self.assertEqual(response.status_code, 404)

    def test_unauthenticated_gets_401(self):
        response = self.client.post(
            f"/api/resources/anomalies/{self.anomaly.id}/ai-explanation"
        )
        self.assertEqual(response.status_code, 401)

    # ------------------------------------------------------------------
    # Fixed disclaimer on BOTH paths + no confirmed-fault claims
    # ------------------------------------------------------------------
    def test_ai_path_carries_fixed_disclaimer_and_grounds_on_anomaly_facts(self):
        self.gateway = _AnomalyGateway(
            payload={
                "possible_causes": ["Irrigation may have run longer than scheduled"],
                "inspection_checklist": ["Check the irrigation controller schedule"],
            }
        )
        self.app.state.ai_gateway = self.gateway
        response = self._explain(self.facilities)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["source"], "ai")
        self.assertEqual(body["disclaimer"], ANOMALY_EXPLANATION_DISCLAIMER)
        self.assertEqual(
            body["disclaimer"], "This is an indication for investigation — not a confirmed fault."
        )
        # Grounded ONLY on the anomaly row facts + repo reference text.
        self.assertEqual(self.gateway.captured_tasks[0], AITask.GROUNDED_RAG_EXPLAIN)
        user_content = json.loads(self.gateway.captured_messages[0][1]["content"])
        self.assertEqual(user_content["anomaly_facts"]["meter_code"], "MTR-A-1")
        self.assertEqual(user_content["anomaly_facts"]["utility_type"], "water")
        self.assertEqual(user_content["anomaly_facts"]["observed_delta"], 180.0)
        self.assertEqual(user_content["anomaly_facts"]["expected_value"], 42.0)
        self.assertEqual(user_content["anomaly_facts"]["upper_bound"], 60.0)
        self.assertEqual(user_content["anomaly_facts"]["bucket_date"], "2026-12-20")
        self.assertEqual(user_content["anomaly_facts"]["detector_method"], "rolling_median_mad_v1")

    def test_ai_output_claiming_confirmed_fault_is_dropped(self):
        self.gateway = _AnomalyGateway(
            payload={
                "possible_causes": [
                    "Confirmed fault in the main line",
                    "A possible leak — physical inspection is required before confirming anything",
                ],
                "inspection_checklist": ["Walk the building for open taps"],
            }
        )
        self.app.state.ai_gateway = self.gateway
        response = self._explain(self.facilities)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["source"], "ai")  # structure survived sanitation
        self.assertNotIn("Confirmed fault in the main line", body["possible_causes"])
        self.assertIn("physical inspection", body["possible_causes"][0])
        self.assertEqual(body["disclaimer"], ANOMALY_EXPLANATION_DISCLAIMER)

    def test_fully_confirmed_fault_ai_output_falls_back_deterministically(self):
        self.gateway = _AnomalyGateway(
            payload={
                "possible_causes": ["Confirmed leak in the riser"],
                "inspection_checklist": ["Confirmed fault — replace the meter"],
            }
        )
        self.app.state.ai_gateway = self.gateway
        response = self._explain(self.facilities)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["source"], "deterministic_fallback")
        self.assertEqual(body["disclaimer"], ANOMALY_EXPLANATION_DISCLAIMER)
        self.assertGreater(len(body["possible_causes"]), 0)
        self.assertGreater(len(body["inspection_checklist"]), 0)
        for text in [*body["possible_causes"], *body["inspection_checklist"]]:
            self.assertNotIn("confirmed leak", text.lower())
            self.assertNotIn("confirmed fault", text.lower())

    def test_gateway_disabled_uses_deterministic_fallback_with_zero_quota(self):
        self.settings = _test_settings(ai_gateway_enabled=False)
        self.gateway = _AnomalyGateway(
            error=AIGatewayUnavailableError("External AI gateway is disabled.", attempted=[])
        )
        self.app.state.ai_gateway = self.gateway
        response = self._explain(self.facilities)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["source"], "deterministic_fallback")
        self.assertEqual(body["disclaimer"], ANOMALY_EXPLANATION_DISCLAIMER)
        self.assertEqual(self.gateway.calls, 1)  # short-circuit still runs invoke()
        db = self.SessionLocal()
        try:
            self.assertEqual(db.execute(select(AIDailyUsageModel)).scalars().all(), [])
            self.assertEqual(db.execute(select(AIUsageEventModel)).scalars().all(), [])
        finally:
            db.close()

    def test_gateway_unavailable_falls_back_with_disclaimer(self):
        self.gateway = _AnomalyGateway(
            error=AIGatewayUnavailableError("All providers failed.", attempted=["gemini"])
        )
        self.app.state.ai_gateway = self.gateway
        response = self._explain(self.facilities)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["source"], "deterministic_fallback")
        self.assertEqual(body["disclaimer"], ANOMALY_EXPLANATION_DISCLAIMER)

    def test_deterministic_fallback_is_typed_by_utility(self):
        meter = self._make_meter("MTR-A-E1", self.building.id, "electricity", "kWh")
        anomaly = self._make_anomaly(meter.id, observed="900.0", expected="200.0")
        self.settings = _test_settings(ai_gateway_enabled=False)
        self.gateway = _AnomalyGateway(
            error=AIGatewayUnavailableError("External AI gateway is disabled.", attempted=[])
        )
        self.app.state.ai_gateway = self.gateway
        response = self._explain(self.facilities, anomaly_id=anomaly.id)
        self.assertEqual(response.status_code, 200)
        checklist = response.json()["inspection_checklist"]
        self.assertTrue(any("distribution board" in item.lower() for item in checklist))

    # ------------------------------------------------------------------
    # Recommend/explain-only: no writes of any kind
    # ------------------------------------------------------------------
    def test_explanation_never_writes_readings_or_changes_anomaly(self):
        db = self.SessionLocal()
        try:
            readings_before = len(db.execute(select(ResourceReading)).scalars().all())
            anomalies_before = len(db.execute(select(ResourceAnomaly)).scalars().all())
        finally:
            db.close()
        self.gateway = _AnomalyGateway(
            payload={
                "possible_causes": ["Irrigation may have run longer than scheduled"],
                "inspection_checklist": ["Check the irrigation controller schedule"],
            }
        )
        self.app.state.ai_gateway = self.gateway
        response = self._explain(self.facilities)
        self.assertEqual(response.status_code, 200)
        db = self.SessionLocal()
        try:
            readings_after = len(db.execute(select(ResourceReading)).scalars().all())
            anomalies_after = len(db.execute(select(ResourceAnomaly)).scalars().all())
            refreshed = db.get(ResourceAnomaly, self.anomaly.id)
            self.assertEqual(readings_after, readings_before)  # no meter corrections
            self.assertEqual(anomalies_after, anomalies_before)  # no work orders / new rows
            self.assertEqual(refreshed.anomaly_status, "open_investigation")  # untouched
            self.assertIsNone(refreshed.investigation_note)
        finally:
            db.close()

    # ------------------------------------------------------------------
    # Rate limiting (real reserve_daily_slot exhaustion)
    # ------------------------------------------------------------------
    def test_rate_limited_facilities_explanation_maps_to_http_429(self):
        self.settings = _test_settings(ai_daily_limit_facilities_staff=1)
        db = self.SessionLocal()
        try:
            reserve_daily_slot(
                db,
                user_id=self.facilities.id,
                role="facilities_staff",
                settings=self.settings,
            )
            db.commit()
        finally:
            db.close()
        response = self._explain(self.facilities)
        self.assertEqual(response.status_code, 429)
        detail = response.json()["detail"]
        self.assertEqual(detail["limit"], 1)
        self.assertEqual(detail["used"], 1)
        self.assertIn("T", detail["reset_at"])  # isoformat
        self.assertEqual(detail["timezone"], self.settings.ai_rate_limit_timezone)
        self.assertEqual(self.gateway.calls, 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
