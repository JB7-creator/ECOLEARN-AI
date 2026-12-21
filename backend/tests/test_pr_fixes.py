"""Regression tests for PR #1 fixes: last-admin protection, waste evidence
integrity, and carbon factor selection (pending factors stay provisional).

Uses the real FastAPI routers, real JWT verification (HS256 test secret), real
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
from app.core.models import Base, Institution, User, EmissionFactor  # noqa: E402
from app.modules.auth.router import router as auth_router  # noqa: E402
from app.modules.waste.router import router as waste_router  # noqa: E402
from app.modules.carbon.router import router as carbon_router  # noqa: E402

TEST_SECRET = "pr-fixes-test-hs256-secret-not-a-real-credential"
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


def _make_app(routers):
    app = FastAPI()
    for router in routers:
        app.include_router(router)
    engine = create_engine(
        "sqlite://",
        future=True,
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)

    def override_get_db():
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_settings] = _test_settings
    return app, SessionLocal, engine


def _make_user(session, email: str, role: str, institution_id) -> User:
    user = User(
        auth_provider="supabase",
        auth_subject=f"sub-{email}",
        email=email,
        full_name=email.split("@")[0].title(),
        role=role,
        is_active=True,
        institution_id=institution_id,
    )
    session.add(user)
    session.commit()
    session.refresh(user)
    return user


def _token_for(user, *, secret: str = TEST_SECRET, expired: bool = False) -> str:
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


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


class TestLastAdminProtection(unittest.TestCase):
    """Administrator cannot remove the institution's final active administrator."""

    def setUp(self):
        self.app, self.SessionLocal, self.engine = _make_app([auth_router])
        self.client = TestClient(self.app)
        session = self.SessionLocal()
        try:
            self.institution = Institution(name="MNUC", code="MNUC")
            session.add(self.institution)
            session.commit()
            session.refresh(self.institution)
            self.admin1 = _make_user(session, "admin1@mnuc.ac.ke", "admin", self.institution.id)
            self.admin2 = _make_user(session, "admin2@mnuc.ac.ke", "admin", self.institution.id)
            self.staff = _make_user(session, "staff@mnuc.ac.ke", "waste_staff", self.institution.id)
        finally:
            session.close()

    def tearDown(self):
        self.client.close()
        self.engine.dispose()

    def _admin_token(self, user) -> str:
        return _token_for(user)

    def test_can_deactivate_non_last_admin(self):
        # Two active admins: deactivating one leaves the other -> allowed.
        r = self.client.patch(
            f"/api/admin/users/{self.admin2.id}",
            json={"is_active": False},
            headers=_auth(self._admin_token(self.admin1)),
        )
        self.assertEqual(r.status_code, 200, r.text)
        self.assertFalse(r.json()["is_active"])

    def test_cannot_deactivate_the_final_active_admin(self):
        # admin2 is already inactive, so admin1 is the final active admin.
        self.client.patch(
            f"/api/admin/users/{self.admin2.id}",
            json={"is_active": False},
            headers=_auth(self._admin_token(self.admin1)),
        )
        r = self.client.patch(
            f"/api/admin/users/{self.admin1.id}",
            json={"is_active": False},
            headers=_auth(self._admin_token(self.admin1)),
        )
        self.assertEqual(r.status_code, 409, r.text)
        self.assertIn("final active administrator", r.json()["detail"])
        # admin1 must still be active.
        db = self.SessionLocal()
        try:
            fresh = db.get(User, self.admin1.id)
            self.assertTrue(fresh.is_active)
        finally:
            db.close()

    def test_cannot_demote_the_final_active_admin(self):
        self.client.patch(
            f"/api/admin/users/{self.admin2.id}",
            json={"is_active": False},
            headers=_auth(self._admin_token(self.admin1)),
        )
        r = self.client.patch(
            f"/api/admin/users/{self.admin1.id}",
            json={"role": "student"},
            headers=_auth(self._admin_token(self.admin1)),
        )
        self.assertEqual(r.status_code, 409, r.text)

    def test_non_admin_cannot_update_users(self):
        r = self.client.patch(
            f"/api/admin/users/{self.staff.id}",
            json={"is_active": False},
            headers=_auth(self._admin_token(self.staff)),
        )
        self.assertEqual(r.status_code, 403, r.text)

    def test_deactivating_a_non_admin_is_allowed(self):
        r = self.client.patch(
            f"/api/admin/users/{self.staff.id}",
            json={"is_active": False},
            headers=_auth(self._admin_token(self.admin1)),
        )
        self.assertEqual(r.status_code, 200, r.text)


class TestWasteEvidenceValidation(unittest.TestCase):
    """A manually typed storage key must never establish verified recovery."""

    def setUp(self):
        self.app, self.SessionLocal, self.engine = _make_app([waste_router])
        self.client = TestClient(self.app)
        session = self.SessionLocal()
        try:
            self.institution = Institution(name="MNUC", code="MNUC")
            session.add(self.institution)
            session.commit()
            session.refresh(self.institution)
            self.actor = _make_user(session, "staff@mnuc.ac.ke", "waste_staff", self.institution.id)
        finally:
            session.close()

    def tearDown(self):
        self.client.close()
        self.engine.dispose()

    def test_mark_verified_is_rejected_even_with_typed_key(self):
        r = self.client.post(
            "/api/waste/recovery",
            json={
                "category_key": "plastic",
                "weight_kg": 5,
                "recovery_partner": "Green Recycler",
                "evidence_storage_backend": "local",
                "evidence_storage_key": "evidence/receipt-001.pdf",
                "mark_verified": True,
            },
            headers=_auth(_token_for(self.actor)),
        )
        self.assertEqual(r.status_code, 422, r.text)
        self.assertIn("not yet available", r.json()["detail"])

    def test_unverified_record_is_saved_with_typed_key_reference(self):
        r = self.client.post(
            "/api/waste/recovery",
            json={
                "category_key": "plastic",
                "weight_kg": 5,
                "recovery_partner": "Green Recycler",
                "evidence_storage_backend": "local",
                "evidence_storage_key": "evidence/receipt-001.pdf",
                "mark_verified": False,
            },
            headers=_auth(_token_for(self.actor)),
        )
        self.assertEqual(r.status_code, 201, r.text)
        body = r.json()
        self.assertFalse(body["verified"])
        self.assertEqual(body["weight_kg"], 5.0)

    def test_record_without_mark_verified_is_unverified(self):
        r = self.client.post(
            "/api/waste/recovery",
            json={
                "category_key": "plastic",
                "weight_kg": 3,
                "recovery_partner": "Green Recycler",
            },
            headers=_auth(_token_for(self.actor)),
        )
        self.assertEqual(r.status_code, 201, r.text)
        self.assertFalse(r.json()["verified"])


class TestCarbonFactorSelection(unittest.TestCase):
    """Pending factors cannot silently become authoritative calculation inputs;

    provisional factor information is preserved separately from verified
    calculations via the `provisional` flag.
    """

    def setUp(self):
        self.app, self.SessionLocal, self.engine = _make_app([carbon_router])
        self.client = TestClient(self.app)
        session = self.SessionLocal()
        try:
            self.student = _make_user(session, "student@mnuc.ac.ke", "student", None)
            rows = [
                ("electricity", "grid_ke", "Kenya Grid", "kg CO2e/kWh", "0.052", "2026.0-draft", "EPRA draft", "pending_primary_pdf_check"),
                ("transport", "matatu_bus", "Public Bus", "kg CO2e/km", "0.105", "2026.0-draft", "DEFRA draft", "pending_primary_pdf_check"),
                ("waste", "landfill_mixed", "Landfill", "kg CO2e/kg", "0.467", "2026.0-draft", "IPCC draft", "pending_primary_pdf_check"),
                ("waste", "diverted_recycled", "Diverted", "kg CO2e/kg", "0.021", "2026.0-draft", "Sorting draft", "pending_primary_pdf_check"),
            ]
            for category, key, label, unit, value, version, citation, status in rows:
                session.add(EmissionFactor(
                    category=category, factor_key=key, label=label, region="KE",
                    value=Decimal(value), unit=unit, factor_version=version,
                    source_citation=citation, verification_status=status,
                ))
            session.commit()
        finally:
            session.close()

    def tearDown(self):
        self.client.close()
        self.engine.dispose()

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

    def test_calculation_using_pending_factors_is_marked_provisional(self):
        r = self.client.post(
            "/api/carbon/calculate", json=self._payload(),
            headers=_auth(_token_for(self.student)),
        )
        self.assertEqual(r.status_code, 201, r.text)
        body = r.json()
        self.assertTrue(body["provisional"], body)
        self.assertTrue(any("PROVISIONAL" in a or "WARNING" in a for a in body["assumptions"]), body["assumptions"])
        # History preserves the provisional flag separately.
        h = self.client.get("/api/carbon/history", headers=_auth(_token_for(self.student)))
        self.assertEqual(h.status_code, 200)
        self.assertTrue(h.json()[0]["provisional"])

    def test_calculation_using_only_verified_factors_is_not_provisional(self):
        db = self.SessionLocal()
        try:
            # Remove the starter (pending) factors so only verified versions remain
            # for every factor key the calculation needs; verified rows use a later
            # created_at so they win the "latest" lookup.
            db.execute(
                delete(EmissionFactor).where(
                    EmissionFactor.category.in_(["electricity", "transport", "waste"]),
                    EmissionFactor.factor_key.in_(
                        ["grid_ke", "matatu_bus", "landfill_mixed", "diverted_recycled"]
                    ),
                )
            )
            later = datetime(2026, 6, 1, tzinfo=timezone.utc)
            for cat, key, val, unit in [
                ("electricity", "grid_ke", "0.048", "kg CO2e/kWh"),
                ("transport", "matatu_bus", "0.090", "kg CO2e/km"),
                ("waste", "landfill_mixed", "0.400", "kg CO2e/kg"),
                ("waste", "diverted_recycled", "0.020", "kg CO2e/kg"),
            ]:
                db.add(EmissionFactor(
                    category=cat, factor_key=key, label=f"Verified {key}", region="KE",
                    value=Decimal(val), unit=unit, factor_version="2026.1-verified",
                    source_citation="verified primary PDF", verification_status="verified",
                    created_at=later,
                ))
            db.commit()
        finally:
            db.close()

        r = self.client.post(
            "/api/carbon/calculate", json=self._payload(),
            headers=_auth(_token_for(self.student)),
        )
        self.assertEqual(r.status_code, 201, r.text)
        body = r.json()
        self.assertFalse(body["provisional"], body)
        self.assertFalse(any("PROVISIONAL" in a for a in body["assumptions"]), body["assumptions"])


if __name__ == "__main__":
    unittest.main()
