"""Integration tests for institutional reporting & period-filtered CSV exports.

Covers:
- Authentication (401) and RBAC authorization (403) on GET /api/reports,
  POST /api/reports/export, and GET /api/reports/{report_id}/download.
- Strict date validation (format, calendar validity, start <= end, partial range).
- Real Africa/Nairobi period filtering across all 7 institutional KPIs, including
  UTC+3 midnight boundary crossing and null != 0 CSV semantics.
- Synthetic data disclosure (include_synthetic=false/true, demo_mode=true, and
  period-scoped synthetic detection).
- Local streamed CSV download AND temporary signed URL JSON download.
- Missing report (404), missing backing file (404), and storage failure (502).
- Audit logging and report history metadata.
"""

from __future__ import annotations

import csv
import io
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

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
from app.core.models import (  # noqa: E402
    Assessment,
    AssessmentAttempt,
    AuditLog,
    Base,
    Building,
    CarbonCalculation,
    Challenge,
    ChallengeSubmission,
    Institution,
    Meter,
    PointLedger,
    ResourceAnomaly,
    ResourceReading,
    Topic,
    User,
    WasteClassification,
    WasteRecoveryRecord,
)
from app.core.storage import BaseStorageAdapter, StorageCategory, StorageRouter, StoredObject  # noqa: E402
from app.modules.analytics.router import router as analytics_router  # noqa: E402
from app.modules.reporting.models import GeneratedReport  # noqa: E402
from app.modules.reporting.router import router as reporting_router  # noqa: E402

TEST_SECRET = "unit-test-hs256-secret-not-a-real-credential"
TEST_AUDIENCE = "authenticated"


def _make_settings(*, demo_mode: bool = False, storage_path: str = "") -> Settings:
    return Settings(
        app_env="test",
        auth_provider="supabase",
        auth_jwks_url="",
        supabase_jwt_secret=TEST_SECRET,
        auth_jwt_audience=TEST_AUDIENCE,
        auth_jwt_issuer="",
        demo_mode=demo_mode,
        image_storage_backend="local",
        document_storage_backend="local",
        local_storage_path=storage_path,
    )


class _SignedUrlAdapter(BaseStorageAdapter):
    name = "b2"

    def __init__(self, *, fail_put: bool = False, fail_sign: bool = False) -> None:
        self.fail_put = fail_put
        self.fail_sign = fail_sign
        self.objects: dict[str, bytes] = {}

    def put(self, key: str, data: bytes, content_type: str, category: StorageCategory) -> StoredObject:
        if self.fail_put:
            raise RuntimeError("Simulated upstream B2 outage")
        self.objects[key] = data
        return StoredObject(
            backend=self.name,
            key=key,
            content_type=content_type,
            size_bytes=len(data),
            category=category,
        )

    def signed_url(self, key: str, expires_in: int, resource_type: str = "raw") -> str | None:
        if self.fail_sign:
            raise RuntimeError("Simulated signing failure")
        return f"https://signed.example.test/{key}?expires={expires_in}&sig=abc123"

    def get_bytes(self, key: str) -> bytes:
        raise NotImplementedError

    def delete(self, key: str) -> None:
        self.objects.pop(key, None)


class _StubStorageRouter:
    def __init__(self, adapter: BaseStorageAdapter) -> None:
        self._adapter = adapter

    def adapter_for(self, category: StorageCategory) -> BaseStorageAdapter:
        return self._adapter

    def _build_adapter(self, backend: str) -> BaseStorageAdapter:
        if backend == self._adapter.name:
            return self._adapter
        raise RuntimeError(f"Backend {backend} unavailable")

    def store_document(
        self,
        raw: bytes,
        declared_content_type: str | None = None,
        namespace: str = "reports",
    ) -> StoredObject:
        key = f"{namespace}/{uuid4().hex}.csv"
        return self._adapter.put(key, raw, declared_content_type or "text/csv", "document")


class ReportingAPITest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.settings = _make_settings(demo_mode=False, storage_path=self.tmpdir.name)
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
        self.app.state.storage_router = StorageRouter(self.settings)
        self.app.include_router(analytics_router)
        self.app.include_router(reporting_router)
        self.app.dependency_overrides[get_db] = override_get_db
        self.app.dependency_overrides[get_settings] = lambda: self.settings
        self.client = TestClient(self.app)

        self.users = {
            "admin": self._make_user("admin@test.local", "admin", "Campus Admin"),
            "management": self._make_user("mgmt@test.local", "management", "Sustainability Director"),
            "student": self._make_user("student@test.local", "student", "Jane Student"),
            "educator": self._make_user("educator@test.local", "educator", "Prof Educator"),
            "waste_staff": self._make_user("waste@test.local", "waste_staff", "Waste Officer"),
            "facilities_staff": self._make_user("fac@test.local", "facilities_staff", "Facilities Lead"),
        }

    def tearDown(self) -> None:
        self.client.close()
        self.engine.dispose()
        self.tmpdir.cleanup()

    def _make_user(self, email: str, role: str, full_name: str) -> User:
        user = User(
            auth_provider="supabase",
            auth_subject=f"sub-{email}",
            email=email,
            full_name=full_name,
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

    def _headers(self, role: str) -> dict[str, str]:
        user = self.users[role]
        now = datetime.now(timezone.utc)
        token = pyjwt.encode(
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
        return {"Authorization": f"Bearer {token}"}

    def _parse_csv_rows(self, text: str) -> dict[str, dict[str, str]]:
        reader = csv.DictReader(io.StringIO(text))
        return {row["key"]: row for row in reader}

    def _seed_period_fixtures(self) -> None:
        db = self.SessionLocal()
        try:
            inst = Institution(name="Mama Ngina University College", code="MNUC")
            db.add(inst)
            db.flush()
            bldg = Building(institution_id=inst.id, code="CIT-01", name="CIT Block")
            db.add(bldg)
            db.flush()

            meter = Meter(
                building_id=bldg.id,
                code="WTR-01",
                label="Main Water",
                utility_type="water",
                unit="m3",
                reading_kind="cumulative",
            )
            topic = Topic(slug="waste-101", title="Waste 101", description="Basics", sdg_tags=["SDG 12"])
            challenge = Challenge(
                title="Sort Plastics",
                description="Clean PET",
                domain="waste",
                points_reward=40,
                allowed_verifier_roles=["waste_staff"],
                created_by=self.users["admin"].id,
            )
            db.add_all([meter, topic, challenge])
            db.flush()

            assessment = Assessment(topic_id=topic.id, title="Quiz 1", assessment_kind="quiz")
            db.add(assessment)
            db.flush()

            # Timestamps (remember Africa/Nairobi is UTC+3):
            # 2026-11-30 21:30 UTC == 2026-12-01 00:30 EAT (INSIDE Dec 1!)
            # 2026-11-30 20:59 UTC == 2026-11-30 23:59 EAT (BEFORE Dec 1!)
            # 2026-12-02 20:59 UTC == 2026-12-02 23:59 EAT (INSIDE Dec 2!)
            # 2026-12-02 21:00 UTC == 2026-12-03 00:00 EAT (AFTER Dec 2!)
            before_utc = datetime(2026, 11, 30, 20, 59, tzinfo=timezone.utc)
            in_boundary_utc = datetime(2026, 11, 30, 21, 30, tzinfo=timezone.utc)
            in_mid_utc = datetime(2026, 12, 2, 10, 0, tzinfo=timezone.utc)
            in_end_utc = datetime(2026, 12, 2, 20, 59, tzinfo=timezone.utc)
            after_utc = datetime(2026, 12, 2, 21, 0, tzinfo=timezone.utc)

            # 1. Verified waste recovery (10 before, 15.5 inside real, 100 inside synthetic, 25 after)
            db.add_all(
                [
                    WasteRecoveryRecord(
                        category_key="plastic",
                        weight_kg=Decimal("10.000"),
                        recovery_partner="Recycler A",
                        evidence_storage_key="ev/before.pdf",
                        source_type="manual",
                        recorded_by=self.users["waste_staff"].id,
                        verified_by=self.users["admin"].id,
                        recovered_at=before_utc,
                    ),
                    WasteRecoveryRecord(
                        category_key="plastic",
                        weight_kg=Decimal("15.500"),
                        recovery_partner="Recycler A",
                        evidence_storage_key="ev/in.pdf",
                        source_type="manual",
                        recorded_by=self.users["waste_staff"].id,
                        verified_by=self.users["admin"].id,
                        recovered_at=in_boundary_utc,
                    ),
                    WasteRecoveryRecord(
                        category_key="paper",
                        weight_kg=Decimal("100.000"),
                        recovery_partner="Demo Partner",
                        evidence_storage_key="ev/synth.pdf",
                        source_type="synthetic_demo",
                        recorded_by=self.users["waste_staff"].id,
                        verified_by=self.users["admin"].id,
                        recovered_at=in_mid_utc,
                    ),
                    WasteRecoveryRecord(
                        category_key="glass",
                        weight_kg=Decimal("25.000"),
                        recovery_partner="Recycler B",
                        evidence_storage_key="ev/after.pdf",
                        source_type="manual",
                        recorded_by=self.users["waste_staff"].id,
                        verified_by=self.users["admin"].id,
                        recovered_at=after_utc,
                    ),
                    # Synthetic record OUTSIDE period (Nov 2026) to verify period-scoped flag
                    WasteRecoveryRecord(
                        category_key="paper",
                        weight_kg=Decimal("50.000"),
                        recovery_partner="Old Demo",
                        evidence_storage_key="ev/old-synth.pdf",
                        source_type="synthetic_demo",
                        recorded_by=self.users["waste_staff"].id,
                        verified_by=self.users["admin"].id,
                        recovered_at=datetime(2026, 11, 15, 9, 0, tzinfo=timezone.utc),
                    ),
                ]
            )

            # 2. Waste classifications (1 before, 2 inside, 1 after)
            for idx, ts in enumerate([before_utc, in_boundary_utc, in_end_utc, after_utc]):
                db.add(
                    WasteClassification(
                        user_id=self.users["student"].id,
                        category_key="plastic",
                        confidence=0.9,
                        top2_margin=0.4,
                        model_version="v1",
                        image_storage_backend="local",
                        image_storage_key=f"img/{idx}.jpg",
                        created_at=ts,
                    )
                )

            # 3. Resource readings (1 before, 1 inside real, 1 inside synth, 1 voided inside, 1 after)
            db.add_all(
                [
                    ResourceReading(
                        meter_id=meter.id,
                        recorded_at=before_utc,
                        value=Decimal("10"),
                        source_type="manual",
                        recorded_by=self.users["facilities_staff"].id,
                    ),
                    ResourceReading(
                        meter_id=meter.id,
                        recorded_at=in_boundary_utc,
                        value=Decimal("12"),
                        source_type="manual",
                        recorded_by=self.users["facilities_staff"].id,
                    ),
                    ResourceReading(
                        meter_id=meter.id,
                        recorded_at=in_mid_utc,
                        value=Decimal("15"),
                        source_type="synthetic_demo",
                        recorded_by=self.users["facilities_staff"].id,
                    ),
                    ResourceReading(
                        meter_id=meter.id,
                        recorded_at=in_end_utc,
                        value=Decimal("19"),
                        source_type="manual",
                        voided_at=in_end_utc,
                        void_reason="typo",
                        recorded_by=self.users["facilities_staff"].id,
                    ),
                    ResourceReading(
                        meter_id=meter.id,
                        recorded_at=after_utc,
                        value=Decimal("20"),
                        source_type="manual",
                        recorded_by=self.users["facilities_staff"].id,
                    ),
                ]
            )

            # 4. Resource anomalies (bucket_date YYYY-MM-DD in Africa/Nairobi)
            db.add_all(
                [
                    ResourceAnomaly(
                        meter_id=meter.id,
                        bucket_date="2026-11-30",
                        observed_delta=Decimal("50"),
                        detector_method="seasonal_naive",
                        explanation="Outside before",
                        anomaly_status="open_investigation",
                    ),
                    ResourceAnomaly(
                        meter_id=meter.id,
                        bucket_date="2026-12-01",
                        observed_delta=Decimal("60"),
                        detector_method="seasonal_naive",
                        explanation="Inside day 1",
                        anomaly_status="open_investigation",
                    ),
                    ResourceAnomaly(
                        meter_id=meter.id,
                        bucket_date="2026-12-02",
                        observed_delta=Decimal("70"),
                        detector_method="seasonal_naive",
                        explanation="Inside day 2",
                        anomaly_status="open_investigation",
                    ),
                    ResourceAnomaly(
                        meter_id=meter.id,
                        bucket_date="2026-12-03",
                        observed_delta=Decimal("80"),
                        detector_method="seasonal_naive",
                        explanation="Outside after",
                        anomaly_status="open_investigation",
                    ),
                ]
            )

            # 5. Institutional carbon calculations (1 before, 1 inside, 1 individual inside ignored, 1 after)
            db.add_all(
                [
                    CarbonCalculation(
                        user_id=self.users["management"].id,
                        scope="institutional",
                        period_label="Nov",
                        formula_version="v1",
                        inputs_json={},
                        breakdown_json={},
                        factors_snapshot_json=[],
                        assumptions_json=[],
                        recommendations_json=[],
                        total_kg_co2e=Decimal("999.0000"),
                        largest_category="electricity",
                        created_at=before_utc,
                    ),
                    CarbonCalculation(
                        user_id=self.users["management"].id,
                        scope="institutional",
                        period_label="Dec 1",
                        formula_version="v1",
                        inputs_json={},
                        breakdown_json={},
                        factors_snapshot_json=[],
                        assumptions_json=[],
                        recommendations_json=[],
                        total_kg_co2e=Decimal("42.5000"),
                        largest_category="electricity",
                        created_at=in_boundary_utc,
                    ),
                    CarbonCalculation(
                        user_id=self.users["student"].id,
                        scope="individual",
                        period_label="Dec 2",
                        formula_version="v1",
                        inputs_json={},
                        breakdown_json={},
                        factors_snapshot_json=[],
                        assumptions_json=[],
                        recommendations_json=[],
                        total_kg_co2e=Decimal("5.0000"),
                        largest_category="transport",
                        created_at=in_mid_utc,
                    ),
                    CarbonCalculation(
                        user_id=self.users["management"].id,
                        scope="institutional",
                        period_label="Dec 3",
                        formula_version="v1",
                        inputs_json={},
                        breakdown_json={},
                        factors_snapshot_json=[],
                        assumptions_json=[],
                        recommendations_json=[],
                        total_kg_co2e=Decimal("123.0000"),
                        largest_category="electricity",
                        created_at=after_utc,
                    ),
                ]
            )

            # 6. Assessment attempts (50% before, 80% & 90% inside, 20% after)
            for pct, ts in [(50.0, before_utc), (80.0, in_boundary_utc), (90.0, in_end_utc), (20.0, after_utc)]:
                db.add(
                    AssessmentAttempt(
                        user_id=self.users["student"].id,
                        assessment_id=assessment.id,
                        score_pct=pct,
                        correct_count=1,
                        total_questions=1,
                        passed=pct >= 70.0,
                        submitted_at=ts,
                    )
                )

            # 7. Point ledger & pending submissions
            db.add_all(
                [
                    PointLedger(
                        user_id=self.users["student"].id,
                        source_type="challenge",
                        source_id="before",
                        points=10,
                        awarded_by=self.users["waste_staff"].id,
                        created_at=before_utc,
                    ),
                    PointLedger(
                        user_id=self.users["student"].id,
                        source_type="challenge",
                        source_id="inside",
                        points=40,
                        awarded_by=self.users["waste_staff"].id,
                        created_at=in_boundary_utc,
                    ),
                    PointLedger(
                        user_id=self.users["student"].id,
                        source_type="challenge",
                        source_id="after",
                        points=75,
                        awarded_by=self.users["waste_staff"].id,
                        created_at=after_utc,
                    ),
                    ChallengeSubmission(
                        challenge_id=challenge.id,
                        user_id=self.users["student"].id,
                        summary_note="Pending inside",
                        verification_status="self_reported",
                        created_at=in_mid_utc,
                    ),
                    ChallengeSubmission(
                        challenge_id=challenge.id,
                        user_id=self.users["student"].id,
                        summary_note="Pending after",
                        verification_status="self_reported",
                        created_at=after_utc,
                    ),
                ]
            )
            db.commit()
        finally:
            db.close()

    # ------------------------------------------------------------------
    # Authentication & Authorization
    # ------------------------------------------------------------------
    def test_unauthenticated_requests_rejected_401(self) -> None:
        self.assertEqual(self.client.get("/api/reports").status_code, 401)
        self.assertEqual(
            self.client.post(
                "/api/reports/export",
                json={"period_start": "2026-12-01", "period_end": "2026-12-02"},
            ).status_code,
            401,
        )
        self.assertEqual(self.client.get(f"/api/reports/{uuid4()}/download").status_code, 401)

    def test_unauthorized_roles_rejected_403(self) -> None:
        created = self.client.post(
            "/api/reports/export",
            headers=self._headers("management"),
            json={"period_start": "2026-12-01", "period_end": "2026-12-02"},
        )
        self.assertEqual(created.status_code, 201)
        report_id = created.json()["id"]

        for role in ("student", "educator", "waste_staff", "facilities_staff"):
            headers = self._headers(role)
            self.assertEqual(self.client.get("/api/reports", headers=headers).status_code, 403, role)
            self.assertEqual(
                self.client.post(
                    "/api/reports/export",
                    headers=headers,
                    json={"period_start": "2026-12-01", "period_end": "2026-12-02"},
                ).status_code,
                403,
                role,
            )
            self.assertEqual(
                self.client.get(f"/api/reports/{report_id}/download", headers=headers).status_code,
                403,
                role,
            )

    def test_admin_can_list_export_and_download(self) -> None:
        res = self.client.post(
            "/api/reports/export",
            headers=self._headers("admin"),
            json={"period_start": "2026-12-01", "period_end": "2026-12-02"},
        )
        self.assertEqual(res.status_code, 201)
        report_id = res.json()["id"]
        listed = self.client.get("/api/reports", headers=self._headers("admin"))
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.json()[0]["id"], report_id)
        dl = self.client.get(f"/api/reports/{report_id}/download", headers=self._headers("admin"))
        self.assertEqual(dl.status_code, 200)

    # ------------------------------------------------------------------
    # Date validation
    # ------------------------------------------------------------------
    def test_invalid_date_ranges_return_422(self) -> None:
        bad_payloads = [
            {"period_start": "2026-12-31", "period_end": "2026-12-01"},
            {"period_start": "2026-02-31", "period_end": "2026-03-01"},
            {"period_start": "2026-13-01", "period_end": "2026-12-31"},
            {"period_start": "12/01/2026", "period_end": "2026-12-02"},
        ]
        for payload in bad_payloads:
            res = self.client.post(
                "/api/reports/export",
                headers=self._headers("management"),
                json=payload,
            )
            self.assertEqual(res.status_code, 422, f"Expected 422 for {payload}")

        partial = self.client.get(
            "/api/analytics/dashboard?period_start=2026-12-01",
            headers=self._headers("management"),
        )
        self.assertEqual(partial.status_code, 422)

    # ------------------------------------------------------------------
    # Period filtering & Africa/Nairobi UTC+3 boundary
    # ------------------------------------------------------------------
    def test_export_applies_nairobi_period_filter_and_excludes_synthetic(self) -> None:
        self._seed_period_fixtures()

        res = self.client.post(
            "/api/reports/export",
            headers=self._headers("management"),
            json={"period_start": "2026-12-01", "period_end": "2026-12-02", "include_synthetic": False},
        )
        self.assertEqual(res.status_code, 201)
        meta = res.json()
        self.assertEqual(meta["period"], "2026-12-01 to 2026-12-02 (Africa/Nairobi)")
        self.assertEqual(meta["row_count"], 7)
        self.assertFalse(meta["include_synthetic"])
        self.assertFalse(meta["contains_synthetic_data"])
        self.assertEqual(meta["generated_by_name"], "Sustainability Director")
        self.assertEqual(meta["filename"], "ecolearn_report_2026-12-01_2026-12-02.csv")

        dl = self.client.get(f"/api/reports/{meta['id']}/download", headers=self._headers("management"))
        self.assertEqual(dl.status_code, 200)
        self.assertEqual(dl.headers["content-type"], "text/csv; charset=utf-8")
        self.assertEqual(dl.headers["x-content-type-options"], "nosniff")
        self.assertEqual(dl.headers["cache-control"], "no-store")
        self.assertIn("ecolearn_report_2026-12-01_2026-12-02.csv", dl.headers["content-disposition"])

        rows = self._parse_csv_rows(dl.text)
        # Every row carries the exact requested period (never all_time!)
        for row in rows.values():
            self.assertEqual(row["period"], "2026-12-01 to 2026-12-02 (Africa/Nairobi)")
            self.assertEqual(row["contains_synthetic_data"], "False")

        # 2026-11-30 21:30 UTC == 2026-12-01 00:30 EAT (included); before/after/synthetic excluded
        self.assertAlmostEqual(float(rows["verified_waste_recovery_kg"]["value"]), 15.5, places=3)
        self.assertEqual(rows["waste_items_classified"]["value"], "2")
        self.assertEqual(rows["active_meter_readings"]["value"], "1")
        self.assertEqual(rows["open_resource_investigations"]["value"], "2")
        self.assertAlmostEqual(float(rows["institutional_carbon_kg_co2e"]["value"]), 42.5, places=4)
        self.assertAlmostEqual(float(rows["assessment_average_score_pct"]["value"]), 85.0, places=2)
        self.assertEqual(rows["verified_challenge_points"]["value"], "40")
        self.assertIn("1 self-reported pending", rows["verified_challenge_points"]["calculation_method"])

        # Audit log created atomically
        db = self.SessionLocal()
        try:
            audit = db.execute(select(AuditLog).where(AuditLog.action == "report.exported.csv")).scalar_one()
            self.assertEqual(audit.entity_id, "2026-12-01_2026-12-02")
            self.assertEqual(audit.after_json["contains_synthetic_data"], False)
        finally:
            db.close()

    def test_export_includes_synthetic_when_requested_and_discloses_it(self) -> None:
        self._seed_period_fixtures()

        res = self.client.post(
            "/api/reports/export",
            headers=self._headers("management"),
            json={"period_start": "2026-12-01", "period_end": "2026-12-02", "include_synthetic": True},
        )
        self.assertEqual(res.status_code, 201)
        meta = res.json()
        self.assertTrue(meta["include_synthetic"])
        self.assertTrue(meta["contains_synthetic_data"])

        dl = self.client.get(f"/api/reports/{meta['id']}/download", headers=self._headers("management"))
        rows = self._parse_csv_rows(dl.text)
        # 15.5 real + 100.0 synthetic = 115.5 kg
        self.assertAlmostEqual(float(rows["verified_waste_recovery_kg"]["value"]), 115.5, places=3)
        self.assertEqual(rows["verified_waste_recovery_kg"]["contains_synthetic_data"], "True")
        # 1 real + 1 synthetic = 2 active readings (voided excluded)
        self.assertEqual(rows["active_meter_readings"]["value"], "2")
        self.assertEqual(rows["active_meter_readings"]["contains_synthetic_data"], "True")

    def test_synthetic_flag_is_scoped_to_requested_period(self) -> None:
        self._seed_period_fixtures()
        # Only synthetic data exists on 2026-11-15; Dec 3 only has real data.
        res = self.client.post(
            "/api/reports/export",
            headers=self._headers("management"),
            json={"period_start": "2026-12-03", "period_end": "2026-12-03", "include_synthetic": True},
        )
        self.assertEqual(res.status_code, 201)
        self.assertTrue(res.json()["include_synthetic_applied"])
        self.assertFalse(res.json()["contains_synthetic_data"])

    def test_empty_period_writes_blank_null_cells_not_zero(self) -> None:
        self._seed_period_fixtures()
        res = self.client.post(
            "/api/reports/export",
            headers=self._headers("management"),
            json={"period_start": "2025-01-01", "period_end": "2025-01-02"},
        )
        self.assertEqual(res.status_code, 201)
        dl = self.client.get(f"/api/reports/{res.json()['id']}/download", headers=self._headers("management"))
        rows = self._parse_csv_rows(dl.text)
        self.assertEqual(rows["verified_waste_recovery_kg"]["value"], "")
        self.assertEqual(rows["verified_waste_recovery_kg"]["status"], "no_verified_data")
        self.assertEqual(rows["institutional_carbon_kg_co2e"]["value"], "")
        self.assertEqual(rows["open_resource_investigations"]["value"], "0")
        self.assertEqual(rows["open_resource_investigations"]["status"], "ok")

    def test_demo_mode_forces_synthetic_disclosure(self) -> None:
        self._seed_period_fixtures()
        demo_settings = _make_settings(demo_mode=True, storage_path=self.tmpdir.name)
        self.app.dependency_overrides[get_settings] = lambda: demo_settings
        try:
            res = self.client.post(
                "/api/reports/export",
                headers=self._headers("management"),
                json={"period_start": "2026-12-01", "period_end": "2026-12-02", "include_synthetic": False},
            )
        finally:
            self.app.dependency_overrides[get_settings] = lambda: self.settings
        self.assertEqual(res.status_code, 201)
        self.assertTrue(res.json()["include_synthetic_applied"])
        self.assertTrue(res.json()["contains_synthetic_data"])

    # ------------------------------------------------------------------
    # Signed URL download, missing reports & storage failures
    # ------------------------------------------------------------------
    def test_signed_url_download_returns_temporary_url_and_no_store(self) -> None:
        adapter = _SignedUrlAdapter()
        self.app.state.storage_router = _StubStorageRouter(adapter)

        created = self.client.post(
            "/api/reports/export",
            headers=self._headers("management"),
            json={"period_start": "2026-12-01", "period_end": "2026-12-02"},
        )
        self.assertEqual(created.status_code, 201)
        report_id = created.json()["id"]
        self.assertEqual(created.json()["storage_backend"], "b2")

        dl = self.client.get(f"/api/reports/{report_id}/download", headers=self._headers("management"))
        self.assertEqual(dl.status_code, 200)
        self.assertEqual(dl.headers["cache-control"], "no-store")
        body = dl.json()
        self.assertEqual(body["report_id"], report_id)
        self.assertEqual(body["expires_in_seconds"], 300)
        self.assertEqual(body["filename"], "ecolearn_report_2026-12-01_2026-12-02.csv")
        self.assertTrue(body["download_url"].startswith("https://signed.example.test/reports/"))

    def test_missing_report_and_missing_file_return_404(self) -> None:
        missing = self.client.get(f"/api/reports/{uuid4()}/download", headers=self._headers("management"))
        self.assertEqual(missing.status_code, 404)

        invalid_uuid = self.client.get("/api/reports/not-a-uuid/download", headers=self._headers("management"))
        self.assertEqual(invalid_uuid.status_code, 422)

        # Create DB row pointing to a nonexistent local file
        db = self.SessionLocal()
        try:
            orphan = GeneratedReport(
                generated_by=self.users["management"].id,
                report_format="csv",
                period_start="2026-12-01",
                period_end="2026-12-02",
                filters_json={"include_synthetic": False},
                storage_backend="local",
                storage_key="reports/does-not-exist.csv",
            )
            db.add(orphan)
            db.commit()
            db.refresh(orphan)
            orphan_id = str(orphan.id)
        finally:
            db.close()

        res = self.client.get(f"/api/reports/{orphan_id}/download", headers=self._headers("management"))
        self.assertEqual(res.status_code, 404)

    def test_storage_upload_and_signing_failures_return_502(self) -> None:
        self.app.state.storage_router = _StubStorageRouter(_SignedUrlAdapter(fail_put=True))
        fail_export = self.client.post(
            "/api/reports/export",
            headers=self._headers("management"),
            json={"period_start": "2026-12-01", "period_end": "2026-12-02"},
        )
        self.assertEqual(fail_export.status_code, 502)

        adapter = _SignedUrlAdapter(fail_sign=False)
        self.app.state.storage_router = _StubStorageRouter(adapter)
        created = self.client.post(
            "/api/reports/export",
            headers=self._headers("management"),
            json={"period_start": "2026-12-01", "period_end": "2026-12-02"},
        )
        self.assertEqual(created.status_code, 201)
        report_id = created.json()["id"]

        adapter.fail_sign = True
        fail_dl = self.client.get(f"/api/reports/{report_id}/download", headers=self._headers("management"))
        self.assertEqual(fail_dl.status_code, 502)


if __name__ == "__main__":
    unittest.main(verbosity=2)
