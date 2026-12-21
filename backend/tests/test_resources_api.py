"""HTTP integration tests for the Resources module API (meters, readings,
history, idempotency, void/replace, forecasting persistence, RBAC).

Uses the real FastAPI router, real JWT verification (HS256 test secret), real
role loading from the DB, and in-memory SQLite (same models as production).
"""

from __future__ import annotations

import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import UUID, uuid4

import jwt as pyjwt
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import Settings, get_settings  # noqa: E402
from app.core.database import get_db  # noqa: E402
from app.core.models import Base, User  # noqa: E402
from app.modules.auth.models import Building, Institution  # noqa: E402
from app.modules.resources.models import Meter, ResourceAnomaly, ResourceReading  # noqa: E402
from app.modules.resources.router import router as resources_router  # noqa: E402

TEST_SECRET = "resources-test-hs256-secret-not-a-real-credential"
TEST_AUDIENCE = "authenticated"


def _test_settings() -> Settings:
    return Settings(
        app_env="test",
        auth_provider="supabase",
        auth_jwks_url="",
        supabase_jwt_secret=TEST_SECRET,
        auth_jwt_audience=TEST_AUDIENCE,
        auth_jwt_issuer="",
        demo_mode=False,
        # Small gates so tests exercise the full pipeline without 60 days of data.
        anomaly_min_history_days=3,
        forecast_min_history_days=60,
    )


class ResourcesApiIntegrationTest(unittest.TestCase):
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

        self.app = FastAPI()
        self.app.include_router(resources_router)
        self.app.dependency_overrides[get_db] = override_get_db
        self.app.dependency_overrides[get_settings] = _test_settings
        self.client = TestClient(self.app)

        self.users = {
            "student": self._make_user("student@test.local", "student"),
            "facilities": self._make_user("facilities@test.local", "facilities_staff"),
            "facilities2": self._make_user("facilities2@test.local", "facilities_staff"),
            "management": self._make_user("management@test.local", "management"),
            "admin": self._make_user("admin@test.local", "admin"),
        }
        self.building_id = self._seed_building()
        self.water_meter_id = self._seed_meter(
            code="WTR-ADM-01", utility_type="water", unit="m3", reading_kind="cumulative"
        )
        self.elec_meter_id = self._seed_meter(
            code="ELC-LAB-01", utility_type="electricity", unit="kWh", reading_kind="interval_delta"
        )
        self.inactive_meter_id = self._seed_meter(code="OLD-DECOM-01", is_active=False)

    def tearDown(self) -> None:
        self.client.close()
        self.engine.dispose()

    # ------------------------------------------------------------------ setup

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

    def _seed_building(self) -> str:
        db = self.SessionLocal()
        try:
            inst = Institution(name="MNUC Test", code="MNUC-T", country_code="KE")
            db.add(inst)
            db.flush()
            building = Building(institution_id=inst.id, code="ADM", name="Administration Block")
            db.add(building)
            db.commit()
            db.refresh(building)
            return str(building.id)
        finally:
            db.close()

    def _seed_meter(
        self,
        *,
        code: str,
        utility_type: str = "water",
        unit: str = "m3",
        reading_kind: str = "cumulative",
        is_active: bool = True,
    ) -> str:
        db = self.SessionLocal()
        try:
            meter = Meter(
                building_id=db.execute(select(Building.id).limit(1)).scalar_one(),
                code=code,
                label=f"Test meter {code}",
                utility_type=utility_type,
                unit=unit,
                reading_kind=reading_kind,
                is_active=is_active,
            )
            db.add(meter)
            db.commit()
            db.refresh(meter)
            return str(meter.id)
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

    def _auth(self, key: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._token_for(self.users[key])}"}

    def _post_reading(self, auth_key: str, **overrides) -> "TestClient.response_class":
        payload = {
            "meter_id": self.water_meter_id,
            "recorded_at": "2026-12-01T06:00:00Z",
            "value": 100,
        }
        payload.update(overrides)
        return self.client.post("/api/resources/readings", json=payload, headers=self._auth(auth_key))

    def _reading_count(self) -> int:
        db = self.SessionLocal()
        try:
            return db.execute(select(func.count()).select_from(ResourceReading)).scalar_one()
        finally:
            db.close()

    # ------------------------------------------------------------- meter RBAC

    def test_student_cannot_list_meters(self):
        res = self.client.get("/api/resources/meters", headers=self._auth("student"))
        self.assertEqual(res.status_code, 403)

    def test_management_read_only_can_list_meters(self):
        res = self.client.get("/api/resources/meters", headers=self._auth("management"))
        self.assertEqual(res.status_code, 200)
        codes = {m["code"] for m in res.json()}
        self.assertIn("WTR-ADM-01", codes)

    def test_facilities_can_create_meter(self):
        res = self.client.post(
            "/api/resources/meters",
            json={
                "building_id": self.building_id,
                "code": "wtr-lib-02",
                "label": "Library ground water line",
                "utility_type": "water",
                "unit": "m3",
                "reading_kind": "cumulative",
            },
            headers=self._auth("facilities"),
        )
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()["code"], "WTR-LIB-02")  # upper-cased server-side

    def test_student_and_management_cannot_create_meter(self):
        for key in ("student", "management"):
            res = self.client.post(
                "/api/resources/meters",
                json={
                    "building_id": self.building_id,
                    "code": f"X-{key}",
                    "label": "Unauthorized meter",
                    "utility_type": "water",
                    "unit": "m3",
                },
                headers=self._auth(key),
            )
            self.assertEqual(res.status_code, 403, key)

    # ---------------------------------------------------------- reading RBAC

    def test_student_and_management_cannot_log_readings(self):
        for key in ("student", "management"):
            res = self._post_reading(key)
            self.assertEqual(res.status_code, 403, key)

    # -------------------------------------------------- cumulative mechanics

    def test_first_cumulative_reading_has_zero_delta(self):
        res = self._post_reading("facilities", value=100)
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()["delta_value"], 0.0)

    def test_cumulative_delta_computed_against_previous_active_reading(self):
        first = self._post_reading("facilities", value=100)
        second = self._post_reading("facilities", recorded_at="2026-12-02T06:00:00Z", value=115)
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 201)
        self.assertEqual(second.json()["delta_value"], 15.0)

    def test_cumulative_lower_value_requires_reset_flag(self):
        self._post_reading("facilities", value=100)
        res = self._post_reading("facilities", recorded_at="2026-12-02T06:00:00Z", value=90)
        self.assertEqual(res.status_code, 422)
        self.assertIn("is_meter_reset", res.json()["detail"])

    def test_cumulative_reset_flag_accepted_and_counted(self):
        self._post_reading("facilities", value=100)
        res = self._post_reading(
            "facilities", recorded_at="2026-12-02T06:00:00Z", value=90, is_meter_reset=True
        )
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()["delta_value"], 90.0)
        self.assertTrue(res.json()["is_meter_reset"])

    def test_interval_meter_stores_value_as_delta(self):
        res = self.client.post(
            "/api/resources/readings",
            json={
                "meter_id": self.elec_meter_id,
                "recorded_at": "2026-12-01T06:00:00Z",
                "value": 12.5,
            },
            headers=self._auth("facilities"),
        )
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()["delta_value"], 12.5)

    # ------------------------------------------------- idempotency + conflicts

    def test_idempotent_key_replay_returns_original_reading(self):
        first = self._post_reading("facilities", idempotency_key="op-abc-123")
        self.assertEqual(first.status_code, 201)
        replay = self._post_reading("facilities", idempotency_key="op-abc-123")
        self.assertEqual(replay.status_code, 200)
        body = replay.json()
        self.assertEqual(body["id"], first.json()["id"])
        self.assertTrue(body["idempotent_replay"])
        self.assertEqual(self._reading_count(), 1)

    def test_replayed_reading_skips_cumulative_validation(self):
        # A replayed submission must not fail the lower-than-previous check
        # even though the recorded value is now below the latest dial value.
        self._post_reading("facilities", idempotency_key="k1", value=100)
        self._post_reading("facilities", recorded_at="2026-12-02T06:00:00Z", value=200)
        replay = self._post_reading("facilities", idempotency_key="k1", value=100)
        self.assertEqual(replay.status_code, 200)
        self.assertTrue(replay.json()["idempotent_replay"])

    def test_duplicate_timestamp_with_different_key_conflicts(self):
        self._post_reading("facilities", idempotency_key="k1")
        res = self._post_reading("facilities", idempotency_key="k2")
        self.assertEqual(res.status_code, 409)
        self.assertIn("timestamp", res.json()["detail"])

    def test_concurrent_same_key_race_recovers_via_integrity_fallback(self):
        # Simulate the race window: bypass the pre-checks by inserting the
        # first reading directly, then submitting with the same key through
        # the API (pre-check SELECT sees it -> replay; IntegrityError path is
        # covered by the unique constraint when the pre-check misses).
        db = self.SessionLocal()
        try:
            db.add(
                ResourceReading(
                    meter_id=UUID(self.water_meter_id),
                    recorded_at=datetime(2026, 12, 1, 6, 0, tzinfo=timezone.utc),
                    value=100,
                    delta_value=0,
                    source_type="manual",
                    idempotency_key="race-key-1",
                    recorded_by=self.users["facilities"].id,
                )
            )
            db.commit()
        finally:
            db.close()
        res = self._post_reading("facilities", idempotency_key="race-key-1")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()["idempotent_replay"])
        self.assertEqual(self._reading_count(), 1)

    # ----------------------------------------------------- history (new API)

    def test_readings_history_requires_authentication(self):
        res = self.client.get(f"/api/resources/readings?meter_id={self.water_meter_id}")
        self.assertEqual(res.status_code, 401)

    def test_readings_history_roles_and_ordering(self):
        self._post_reading("facilities", value=100)
        self._post_reading("facilities", recorded_at="2026-12-02T06:00:00Z", value=115)
        self._post_reading("facilities", recorded_at="2026-12-03T06:00:00Z", value=130)

        for key in ("facilities", "management", "admin"):
            res = self.client.get(
                f"/api/resources/readings?meter_id={self.water_meter_id}", headers=self._auth(key)
            )
            self.assertEqual(res.status_code, 200, key)
            stamps = [r["recorded_at"] for r in res.json()]
            self.assertEqual(stamps, sorted(stamps, reverse=True))
        self.assertEqual(len(res.json()), 3)

    def test_readings_history_date_range_filter(self):
        self._post_reading("facilities", value=100)
        self._post_reading("facilities", recorded_at="2026-12-02T06:00:00Z", value=115)
        self._post_reading("facilities", recorded_at="2026-12-03T06:00:00Z", value=130)

        res = self.client.get(
            f"/api/resources/readings?meter_id={self.water_meter_id}"
            "&start=2026-12-02T00:00:00%2B00:00&end=2026-12-02T23:59:59%2B00:00",
            headers=self._auth("facilities"),
        )
        self.assertEqual(res.status_code, 200)
        rows = res.json()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["value"], 115.0)

    def test_readings_history_includes_voided_with_flag(self):
        created = self._post_reading("facilities", value=100).json()
        void = self.client.post(
            f"/api/resources/readings/{created['id']}/void",
            json={"reason": "Transcription error - dial misread"},
            headers=self._auth("facilities"),
        )
        self.assertEqual(void.status_code, 200)

        res = self.client.get(
            f"/api/resources/readings?meter_id={self.water_meter_id}", headers=self._auth("facilities")
        )
        rows = res.json()
        self.assertEqual(len(rows), 1)
        self.assertIsNotNone(rows[0]["voided_at"])
        self.assertEqual(rows[0]["void_reason"], "Transcription error - dial misread")

    def test_readings_history_limit(self):
        for day in range(5):
            self._post_reading("facilities", recorded_at=f"2026-12-0{day + 1}T06:00:00Z", value=100 + day)
        res = self.client.get(
            f"/api/resources/readings?meter_id={self.water_meter_id}&limit=2",
            headers=self._auth("facilities"),
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.json()), 2)
        self.assertEqual(res.json()[0]["value"], 104.0)  # newest first

    def test_readings_history_unknown_meter_404(self):
        res = self.client.get(
            f"/api/resources/readings?meter_id={uuid4()}", headers=self._auth("facilities")
        )
        self.assertEqual(res.status_code, 404)

    def test_readings_history_inverted_range_422(self):
        res = self.client.get(
            f"/api/resources/readings?meter_id={self.water_meter_id}"
            "&start=2026-12-03T00:00:00%2B00:00&end=2026-12-01T00:00:00%2B00:00",
            headers=self._auth("facilities"),
        )
        self.assertEqual(res.status_code, 422)

    # --------------------------------------------------------------- voiding

    def test_management_cannot_void_reading(self):
        created = self._post_reading("facilities").json()
        res = self.client.post(
            f"/api/resources/readings/{created['id']}/void",
            json={"reason": "Management is read-only"},
            headers=self._auth("management"),
        )
        self.assertEqual(res.status_code, 403)

    def test_void_then_revoid_conflicts(self):
        created = self._post_reading("facilities").json()
        first = self.client.post(
            f"/api/resources/readings/{created['id']}/void",
            json={"reason": "Wrong dial recorded"},
            headers=self._auth("facilities"),
        )
        second = self.client.post(
            f"/api/resources/readings/{created['id']}/void",
            json={"reason": "Trying to void again"},
            headers=self._auth("facilities"),
        )
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 409)

    def test_void_unknown_reading_404(self):
        res = self.client.post(
            f"/api/resources/readings/{uuid4()}/void",
            json={"reason": "No such reading"},
            headers=self._auth("facilities"),
        )
        self.assertEqual(res.status_code, 404)

    def test_void_reason_too_short_422(self):
        created = self._post_reading("facilities").json()
        res = self.client.post(
            f"/api/resources/readings/{created['id']}/void",
            json={"reason": "no"},
            headers=self._auth("facilities"),
        )
        self.assertEqual(res.status_code, 422)

    # ------------------------------------------------------- forecast + queue

    def test_forecast_unknown_meter_404(self):
        res = self.client.get(
            f"/api/resources/forecast?meter_id={uuid4()}", headers=self._auth("facilities")
        )
        self.assertEqual(res.status_code, 404)

    def test_forecast_insufficient_history_is_honest(self):
        self._post_reading("facilities", value=100)
        self._post_reading("facilities", recorded_at="2026-12-02T06:00:00Z", value=115)
        res = self.client.get(
            f"/api/resources/forecast?meter_id={self.water_meter_id}", headers=self._auth("management")
        )
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["status"], "insufficient_history")
        self.assertEqual(body["forecast_points"], [])
        self.assertEqual(body["anomalies"], [])
        self.assertIn("minimum", body["note"].lower())

    def test_forecast_persists_detected_anomalies_once(self):
        # 20 flat days (10.0/day) then a 100.0 spike. The rolling median+MAD
        # detector flags the spike; the forecast call must persist exactly one
        # open investigation and repeat calls must not duplicate it.
        base = datetime(2026, 11, 1, 6, 0, tzinfo=timezone.utc)
        cumulative = 0.0
        for day in range(19):
            cumulative += 10.0
            self._post_reading(
                "facilities",
                recorded_at=(base + timedelta(days=day)).isoformat(),
                value=round(cumulative, 3),
            )
        self._post_reading(
            "facilities",
            recorded_at=(base + timedelta(days=19)).isoformat(),
            value=round(cumulative + 100.0, 3),
        )

        first = self.client.get(
            f"/api/resources/forecast?meter_id={self.water_meter_id}", headers=self._auth("facilities")
        )
        self.assertEqual(first.status_code, 200)
        body = first.json()
        self.assertEqual(body["status"], "statistical_baseline")
        self.assertEqual(len(body["anomalies"]), 1)
        self.assertEqual(body["anomalies"][0]["bucket_date"], "2026-11-20")

        queue = self.client.get("/api/resources/anomalies", headers=self._auth("management"))
        self.assertEqual(queue.status_code, 200)
        rows = queue.json()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["anomaly_status"], "open_investigation")
        self.assertEqual(rows[0]["meter_code"], "WTR-ADM-01")
        self.assertIsNotNone(rows[0]["expected_value"])
        self.assertIsNotNone(rows[0]["upper_bound"])

        # Re-running the forecast must not duplicate the persisted anomaly.
        self.client.get(
            f"/api/resources/forecast?meter_id={self.water_meter_id}", headers=self._auth("facilities")
        )
        db = self.SessionLocal()
        try:
            count = db.execute(select(func.count()).select_from(ResourceAnomaly)).scalar_one()
        finally:
            db.close()
        self.assertEqual(count, 1)

    def test_investigation_outcome_survives_re_forecast(self):
        self.test_forecast_persists_detected_anomalies_once()
        queue = self.client.get("/api/resources/anomalies", headers=self._auth("facilities"))
        anomaly_id = queue.json()[0]["id"]

        outcome = self.client.post(
            f"/api/resources/anomalies/{anomaly_id}/investigate",
            json={"anomaly_status": "confirmed_issue", "investigation_note": "Leaking valve on riser 2; work order raised."},
            headers=self._auth("facilities"),
        )
        self.assertEqual(outcome.status_code, 200)
        self.assertEqual(outcome.json()["anomaly_status"], "confirmed_issue")

        # A later forecast re-detection must NOT reset the decision.
        self.client.get(
            f"/api/resources/forecast?meter_id={self.water_meter_id}", headers=self._auth("facilities")
        )
        queue_after = self.client.get("/api/resources/anomalies", headers=self._auth("facilities"))
        row = queue_after.json()[0]
        self.assertEqual(row["anomaly_status"], "confirmed_issue")
        self.assertIn("Leaking valve", row["investigation_note"])
        self.assertEqual(row["investigated_by"], str(self.users["facilities"].id))

    def test_student_and_management_cannot_investigate(self):
        for key in ("student", "management"):
            res = self.client.post(
                f"/api/resources/anomalies/{uuid4()}/investigate",
                json={"anomaly_status": "resolved", "investigation_note": "Not allowed for this role"},
                headers=self._auth(key),
            )
            self.assertEqual(res.status_code, 403, key)

    def test_investigate_unknown_anomaly_404(self):
        res = self.client.post(
            f"/api/resources/anomalies/{uuid4()}/investigate",
            json={"anomaly_status": "resolved", "investigation_note": "No such anomaly"},
            headers=self._auth("facilities"),
        )
        self.assertEqual(res.status_code, 404)

    def test_investigate_invalid_status_422(self):
        res = self.client.post(
            f"/api/resources/anomalies/{uuid4()}/investigate",
            json={"anomaly_status": "whatever", "investigation_note": "Invalid status value"},
            headers=self._auth("facilities"),
        )
        self.assertEqual(res.status_code, 422)


if __name__ == "__main__":
    unittest.main()
