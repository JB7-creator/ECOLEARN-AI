"""RBAC + null-semantics tests for GET /api/analytics/dashboard.

TEST CLASSIFICATION (explicit, per integration review requirements)
------------------------------------------------------------------
These are INTEGRATION-LEVEL tests through the real FastAPI HTTP stack:
- Real JWT verification (PyJWT HS256 signing/verification, real crypto).
- Real bearer-scheme extraction, real DB role loading (get_current_user).
- Real require_roles RBAC dependency and the real analytics router code.
- Real JSON response serialization.

MOCKED/ISOLATED pieces (declared honestly):
- The database is in-memory SQLite instead of Supabase PostgreSQL (same
  SQLAlchemy models; the existing suite uses the same pattern).
- Settings are test-scoped: HS256 symmetric secret instead of the live
  ES256 JWKS endpoint. The live asymmetric path was verified separately
  against real Supabase (see scripts/create_supabase_auth_users.py flow).
"""

from __future__ import annotations

import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

import jwt as pyjwt
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import Settings  # noqa: E402
from app.core.database import get_db  # noqa: E402
from app.core.models import Base  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.modules.analytics.router import router as analytics_router  # noqa: E402
from app.modules.auth.models import User  # noqa: E402

TEST_SECRET = "unit-test-hs256-secret-not-a-real-credential"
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


class AnalyticsDashboardRBACTest(unittest.TestCase):
    def setUp(self) -> None:
        # StaticPool + shared in-memory SQLite: TestClient executes requests on
        # a different thread, and plain :memory: would give each thread a fresh
        # empty database. One shared connection keeps the schema visible to all.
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
        self.app.include_router(analytics_router)
        self.app.dependency_overrides[get_db] = override_get_db
        self.app.dependency_overrides[get_settings] = _test_settings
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

    # ------------------------------------------------------------------
    # Authentication (401)
    # ------------------------------------------------------------------
    def test_dashboard_requires_authentication(self):
        response = self.client.get("/api/analytics/dashboard")
        self.assertEqual(response.status_code, 401)
        self.assertIn("detail", response.json())

    def test_dashboard_rejects_garbage_bearer_token(self):
        response = self.client.get(
            "/api/analytics/dashboard",
            headers={"Authorization": "Bearer not-a-real-token"},
        )
        self.assertEqual(response.status_code, 401)

    def test_verify_access_token_rejects_wrong_signature(self):
        from app.core.security import verify_access_token

        now = datetime.now(timezone.utc)
        forged = pyjwt.encode(
            {"sub": "sub-admin@test.local", "aud": TEST_AUDIENCE, "exp": now + timedelta(minutes=5)},
            "attacker-secret-not-the-signing-key",
            algorithm="HS256",
        )
        with self.assertRaises(Exception):
            verify_access_token(forged, _test_settings())

    # ------------------------------------------------------------------
    # Authorization (403) — students/staff must never see institutional analytics
    # ------------------------------------------------------------------
    def test_dashboard_rejects_student(self):
        response = self.client.get(
            "/api/analytics/dashboard",
            headers={"Authorization": f"Bearer {self._token_for(self.users['student'])}"},
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["detail"], "Insufficient permissions for this resource.")

    def test_dashboard_rejects_educator(self):
        response = self.client.get(
            "/api/analytics/dashboard",
            headers={"Authorization": f"Bearer {self._token_for(self.users['educator'])}"},
        )
        self.assertEqual(response.status_code, 403)

    def test_expired_token_is_rejected(self):
        now = datetime.now(timezone.utc)
        expired = pyjwt.encode(
            {
                "sub": self.users["admin"].auth_subject,
                "aud": TEST_AUDIENCE,
                "exp": now - timedelta(minutes=1),
            },
            TEST_SECRET,
            algorithm="HS256",
        )
        response = self.client.get(
            "/api/analytics/dashboard",
            headers={"Authorization": f"Bearer {expired}"},
        )
        self.assertEqual(response.status_code, 401)

    # ------------------------------------------------------------------
    # Authorized access (200) + null != zero semantics
    # ------------------------------------------------------------------
    def test_management_can_load_dashboard(self):
        response = self.client.get(
            "/api/analytics/dashboard",
            headers={"Authorization": f"Bearer {self._token_for(self.users['management'])}"},
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertIn("contains_synthetic_data", body)
        self.assertIn("include_synthetic_applied", body)
        self.assertIsInstance(body["kpis"], list)
        self.assertTrue(len(body["kpis"]) > 0)

    def test_admin_can_load_dashboard(self):
        response = self.client.get(
            "/api/analytics/dashboard",
            headers={"Authorization": f"Bearer {self._token_for(self.users['admin'])}"},
        )
        self.assertEqual(response.status_code, 200)

    def test_empty_database_returns_null_not_zero(self):
        response = self.client.get(
            "/api/analytics/dashboard",
            headers={"Authorization": f"Bearer {self._token_for(self.users['management'])}"},
        )
        self.assertEqual(response.status_code, 200)
        kpi_map = {k["key"]: k for k in response.json()["kpis"]}

        # No verified waste recovery records -> value MUST be null, never 0.
        recovery = kpi_map["verified_waste_recovery_kg"]
        self.assertIsNone(recovery["value"])
        self.assertEqual(recovery["status"], "no_verified_data")

        # Carbon with no institutional calculations -> null, never 0.
        carbon = kpi_map["institutional_carbon_kg_co2e"]
        self.assertIsNone(carbon["value"])

        # Zero open investigations is a MEASURED zero (COUNT query) -> 0 + "ok".
        investigations = kpi_map["open_resource_investigations"]
        self.assertEqual(investigations["value"], 0)
        self.assertEqual(investigations["status"], "ok")

        # Traceability fields are present for every KPI.
        for kpi in kpi_map.values():
            self.assertIn("data_source", kpi)
            self.assertIn("period", kpi)
            self.assertIn("calculation_method", kpi)
            self.assertIn("contains_synthetic_data", kpi)

    def test_include_synthetic_query_param_is_accepted(self):
        response = self.client.get(
            "/api/analytics/dashboard?include_synthetic=true",
            headers={"Authorization": f"Bearer {self._token_for(self.users['management'])}"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["include_synthetic_applied"])

    def test_inactive_account_is_rejected(self):
        db = self.SessionLocal()
        try:
            user = db.execute(
                select_user_by_email("mgmt@test.local")
            ).scalar_one_or_none()
            user.is_active = False
            db.commit()
        finally:
            db.close()
        response = self.client.get(
            "/api/analytics/dashboard",
            headers={"Authorization": f"Bearer {self._token_for(self.users['management'])}"},
        )
        self.assertEqual(response.status_code, 401)


def select_user_by_email(email: str):
    from sqlalchemy import select

    from app.modules.auth.models import User

    return select(User).where(User.email == email)


if __name__ == "__main__":
    unittest.main(verbosity=2)
