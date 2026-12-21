"""HTTP integration tests for the Carbon module API (auth, RBAC, factors, calc).

Uses the real FastAPI router, real JWT verification (HS256 test secret), real
role loading from the DB, and in-memory SQLite (same models as production).
"""

from __future__ import annotations

import sys
import unittest
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

import jwt as pyjwt
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import Settings, get_settings  # noqa: E402
from app.core.database import get_db  # noqa: E402
from app.core.models import Base, EmissionFactor, User  # noqa: E402
from app.modules.carbon.router import router as carbon_router  # noqa: E402

TEST_SECRET = "carbon-test-hs256-secret-not-a-real-credential"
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
    )


class CarbonApiIntegrationTest(unittest.TestCase):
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
        self.app.include_router(carbon_router)
        self.app.dependency_overrides[get_db] = override_get_db
        self.app.dependency_overrides[get_settings] = _test_settings
        self.client = TestClient(self.app)

        self.users = {
            "student": self._make_user("student@test.local", "student"),
            "student2": self._make_user("student2@test.local", "student"),
            "educator": self._make_user("educator@test.local", "educator"),
            "facilities": self._make_user("facilities@test.local", "facilities_staff"),
            "management": self._make_user("management@test.local", "management"),
            "admin": self._make_user("admin@test.local", "admin"),
        }
        self._seed_factors()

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

    def _seed_factors(self) -> None:
        rows = [
            ("electricity", "grid_ke", "Kenya Grid Electricity", "kg CO2e/kWh", "0.052000", "2026.0-draft", "EPRA test citation", "pending_primary_pdf_check"),
            ("transport", "matatu_bus", "Public Bus / Matatu", "kg CO2e/km", "0.105000", "2026.0-draft", "DEFRA test citation", "pending_primary_pdf_check"),
            ("transport", "bicycle_walk", "Walking or Bicycle", "kg CO2e/km", "0.000000", "2026.0-draft", "Zero tailpipe", "verified"),
            ("waste", "landfill_mixed", "Mixed Landfill Waste", "kg CO2e/kg", "0.467000", "2026.0-draft", "IPCC test citation", "pending_primary_pdf_check"),
            ("waste", "diverted_recycled", "Diverted / Recycled", "kg CO2e/kg", "0.021000", "2026.0-draft", "Sorting estimate", "pending_primary_pdf_check"),
        ]
        db = self.SessionLocal()
        try:
            for category, key, label, unit, value, version, citation, status in rows:
                db.add(
                    EmissionFactor(
                        category=category,
                        factor_key=key,
                        label=label,
                        region="KE",
                        value=Decimal(value),
                        unit=unit,
                        factor_version=version,
                        source_citation=citation,
                        verification_status=status,
                    )
                )
            db.commit()
        finally:
            db.close()

    def _token_for(self, user: User, *, secret: str = TEST_SECRET, expired: bool = False) -> str:
        now = datetime.now(timezone.utc)
        exp = now - timedelta(minutes=1) if expired else now + timedelta(minutes=5)
        return pyjwt.encode(
            {
                "sub": user.auth_subject,
                "email": user.email,
                "aud": TEST_AUDIENCE,
                "iat": now,
                "exp": exp,
            },
            secret,
            algorithm="HS256",
        )

    def _auth(self, key: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._token_for(self.users[key])}"}

    def _payload(self, **overrides):
        payload = {
            "scope": "individual",
            "period_label": "monthly",
            "days_in_period": 30,
            "transport_mode_key": "matatu_bus",
            "transport_km_per_day": 10,
            "electricity_kwh": 100,
            "electricity_factor_key": "grid_ke",
            "waste_kg": 20,
            "recycled_fraction": 0.5,
        }
        payload.update(overrides)
        return payload

    # ------------------------------------------------------------------
    # Authentication
    # ------------------------------------------------------------------
    def test_all_endpoints_require_authentication(self):
        self.assertEqual(self.client.get("/api/carbon/factors").status_code, 401)
        self.assertEqual(self.client.get("/api/carbon/history").status_code, 401)
        self.assertEqual(self.client.post("/api/carbon/calculate", json=self._payload()).status_code, 401)

    def test_rejects_garbage_expired_and_forged_tokens(self):
        headers_cases = [
            {"Authorization": "Bearer not-a-real-token"},
            {"Authorization": f"Bearer {self._token_for(self.users['student'], expired=True)}"},
            {"Authorization": f"Bearer {self._token_for(self.users['student'], secret='attacker-secret')}"},
        ]
        for headers in headers_cases:
            self.assertEqual(self.client.get("/api/carbon/factors", headers=headers).status_code, 401)
            self.assertEqual(self.client.get("/api/carbon/history", headers=headers).status_code, 401)
            self.assertEqual(
                self.client.post("/api/carbon/calculate", json=self._payload(), headers=headers).status_code,
                401,
            )

    # ------------------------------------------------------------------
    # Factors
    # ------------------------------------------------------------------
    def test_authenticated_student_reads_factors_with_version_and_citation(self):
        response = self.client.get("/api/carbon/factors", headers=self._auth("student"))
        self.assertEqual(response.status_code, 200)
        factors = response.json()
        self.assertEqual(len(factors), 5)
        matatu = next(f for f in factors if f["factor_key"] == "matatu_bus")
        self.assertEqual(matatu["factor_version"], "2026.0-draft")
        self.assertEqual(matatu["source_citation"], "DEFRA test citation")
        self.assertEqual(matatu["verification_status"], "pending_primary_pdf_check")
        self.assertAlmostEqual(matatu["value"], 0.105)

    def test_factors_empty_catalogue_returns_empty_list(self):
        db = self.SessionLocal()
        try:
            db.execute(delete(EmissionFactor))
            db.commit()
        finally:
            db.close()
        response = self.client.get("/api/carbon/factors", headers=self._auth("student"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    # ------------------------------------------------------------------
    # Successful calculations + history
    # ------------------------------------------------------------------
    def test_student_individual_calculation_and_history_isolation(self):
        response = self.client.post(
            "/api/carbon/calculate", json=self._payload(), headers=self._auth("student")
        )
        self.assertEqual(response.status_code, 201)
        body = response.json()
        self.assertEqual(body["scope"], "individual")
        self.assertEqual(body["formula_version"], "ecolearn-carbon-v1.0")
        self.assertAlmostEqual(body["total_kg_co2e"], 41.58, places=4)
        self.assertEqual(body["largest_category"], "transport")
        self.assertEqual(len(body["factors_snapshot"]), 4)
        self.assertTrue(all(f["factor_version"] == "2026.0-draft" for f in body["factors_snapshot"]))
        self.assertTrue(all(f["source_citation"] for f in body["factors_snapshot"]))
        self.assertTrue(any("WARNING" in a for a in body["assumptions"]))

        history = self.client.get("/api/carbon/history", headers=self._auth("student"))
        self.assertEqual(history.status_code, 200)
        rows = history.json()
        self.assertEqual(len(rows), 1)
        self.assertAlmostEqual(rows[0]["total_kg_co2e"], 41.58, places=4)
        self.assertEqual(rows[0]["breakdown_kg_co2e"]["transport"], 31.5)
        self.assertEqual(len(rows[0]["factors_snapshot"]), 4)

        other_history = self.client.get("/api/carbon/history", headers=self._auth("student2"))
        self.assertEqual(other_history.status_code, 200)
        self.assertEqual(other_history.json(), [])

    # ------------------------------------------------------------------
    # Authorization
    # ------------------------------------------------------------------
    def test_student_and_educator_cannot_run_institutional_scope(self):
        for role in ("student", "educator"):
            calc = self.client.post(
                "/api/carbon/calculate",
                json=self._payload(scope="institutional"),
                headers=self._auth(role),
            )
            self.assertEqual(calc.status_code, 403)
            hist = self.client.get(
                "/api/carbon/history?scope=institutional", headers=self._auth(role)
            )
            self.assertEqual(hist.status_code, 403)

    def test_facilities_management_admin_can_run_institutional_scope(self):
        for role in ("facilities", "management", "admin"):
            calc = self.client.post(
                "/api/carbon/calculate",
                json=self._payload(scope="institutional", period_label=f"{role}-month"),
                headers=self._auth(role),
            )
            self.assertEqual(calc.status_code, 201, calc.text)
            self.assertEqual(calc.json()["scope"], "institutional")

        # Institutional history is shared across authorized staff roles.
        hist = self.client.get(
            "/api/carbon/history?scope=institutional", headers=self._auth("facilities")
        )
        self.assertEqual(hist.status_code, 200)
        self.assertEqual(len(hist.json()), 3)

    # ------------------------------------------------------------------
    # Missing factors and validation
    # ------------------------------------------------------------------
    def test_missing_transport_factor_returns_404(self):
        response = self.client.post(
            "/api/carbon/calculate",
            json=self._payload(transport_mode_key="does_not_exist"),
            headers=self._auth("student"),
        )
        self.assertEqual(response.status_code, 404)
        self.assertIn("transport:does_not_exist", response.json()["detail"])

    def test_missing_waste_factor_returns_404(self):
        db = self.SessionLocal()
        try:
            db.execute(
                delete(EmissionFactor).where(
                    EmissionFactor.category == "waste",
                    EmissionFactor.factor_key == "landfill_mixed",
                )
            )
            db.commit()
        finally:
            db.close()
        response = self.client.post(
            "/api/carbon/calculate", json=self._payload(), headers=self._auth("student")
        )
        self.assertEqual(response.status_code, 404)
        self.assertIn("waste:landfill_mixed", response.json()["detail"])

    def test_validation_rejects_out_of_range_inputs(self):
        invalid_cases = [
            self._payload(days_in_period=0),
            self._payload(days_in_period=367),
            self._payload(transport_km_per_day=-1),
            self._payload(electricity_kwh=-5),
            self._payload(waste_kg=-1),
            self._payload(recycled_fraction=1.5),
            self._payload(scope="campus"),
        ]
        for payload in invalid_cases:
            response = self.client.post(
                "/api/carbon/calculate", json=payload, headers=self._auth("student")
            )
            self.assertEqual(response.status_code, 422, payload)


if __name__ == "__main__":
    unittest.main()
