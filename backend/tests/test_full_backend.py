"""End-to-end backend tests covering all 6 EcoLearn AI modules (Journeys A–F logic)."""

from __future__ import annotations

import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import seed  # noqa: E402
from app.core.config import Settings  # noqa: E402
from app.core.models import (  # noqa: E402
    Assessment,
    Base,
    Building,
    EmissionFactor,
    Lesson,
    QuestionOption,
    User,
)
from app.core.security import AuthenticatedUser, Role  # noqa: E402
from app.core.storage import StorageRouter  # noqa: E402
from app.modules.analytics.router import institutional_dashboard  # noqa: E402
from app.modules.carbon.router import (  # noqa: E402
    CarbonCalculateRequest,
    EmissionFactorCreateRequest,
    add_factor_version,
    calculate_footprint,
    carbon_history,
)
from app.modules.challenges.router import (  # noqa: E402
    ChallengeCreateRequest,
    SubmissionCreateRequest,
    VerifySubmissionRequest,
    create_challenge,
    leaderboard,
    submit_participation,
    verify_submission,
)
from app.modules.education.router import (  # noqa: E402
    AssessmentSubmitRequest,
    AssistantQueryRequest,
    get_assessment_for_learner,
    grounded_assistant,
    submit_assessment,
)
from app.modules.reporting.router import ReportExportRequest, export_csv_report  # noqa: E402
from app.modules.resources.forecasting import DailyBucket, evaluate_meter_series  # noqa: E402
from app.modules.resources.router import (  # noqa: E402
    MeterCreateRequest,
    ReadingCreateRequest,
    VoidReadingRequest,
    create_meter,
    get_meter_forecast,
    log_reading,
    void_reading,
)
from app.modules.waste.router import RecoveryCreateRequest, log_recovery  # noqa: E402
from app.services.ai_gateway import AIGateway  # noqa: E402


def _req(storage: StorageRouter | None = None, gateway: AIGateway | None = None):
    app_state = SimpleNamespace(
        storage_router=storage,
        ai_gateway=gateway or AIGateway(Settings(app_env="test", ai_gateway_enabled=False)),
    )
    req_state = SimpleNamespace(request_id="req_test_001")
    return SimpleNamespace(state=req_state, app=SimpleNamespace(state=app_state))


class TestFullBackendFoundation(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:", future=True)
        Base.metadata.create_all(self.engine)
        self.SessionLocal = sessionmaker(bind=self.engine, expire_on_commit=False)
        self.db = self.SessionLocal()

        # These journey tests assert baseline STARTER data. Isolate them from any
        # real curriculum files in seed_data/curriculum by pointing the loader at
        # an empty directory (restores the precondition they were authored under).
        self._curriculum_tmp = tempfile.TemporaryDirectory()
        self._original_curriculum_dir = seed.CURRICULUM_DIR
        seed.CURRICULUM_DIR = Path(self._curriculum_tmp.name)

        # Seed baseline data twice to verify strict idempotency of INSERTIONS
        # (informational curriculum counters — e.g. translations_skipped_approved —
        # may legitimately be non-zero on reruns; rows are preserved, not duplicated).
        insertion_keys = (
            "institutions",
            "departments",
            "buildings",
            "users",
            "topics",
            "lessons",
            "assessments",
            "waste_rules",
            "emission_factors",
            "badges",
            "lessons_inserted",
            "translations_inserted",
            "translations_updated",
            "assessments_inserted",
            "invalid_files",
        )
        first = seed.seed_database(self.db, admin_email="admin@mnuc.ac.ke")
        self.assertGreater(first["topics"], 0)
        second = seed.seed_database(self.db, admin_email="admin@mnuc.ac.ke")
        self.assertTrue(
            all(second[key] == 0 for key in insertion_keys),
            f"Seed not idempotent: {second}",
        )

        self.admin_user = self._make_user("admin@mnuc.ac.ke", Role.ADMIN)
        self.student = self._make_user("student1@mnuc.ac.ke", Role.STUDENT)
        self.student2 = self._make_user("student2@mnuc.ac.ke", Role.STUDENT)
        self.educator = self._make_user("educator@mnuc.ac.ke", Role.EDUCATOR)
        self.waste_staff = self._make_user("waste@mnuc.ac.ke", Role.WASTE_STAFF)
        self.facilities = self._make_user("fac@mnuc.ac.ke", Role.FACILITIES_STAFF)
        self.management = self._make_user("mgmt@mnuc.ac.ke", Role.MANAGEMENT)

    def tearDown(self):
        self.db.close()
        seed.CURRICULUM_DIR = self._original_curriculum_dir
        self._curriculum_tmp.cleanup()

    def _make_user(self, email: str, role: Role) -> AuthenticatedUser:
        existing = self.db.execute(select(User).where(User.email == email)).scalar_one_or_none()
        if existing is None:
            existing = User(
                auth_provider="supabase",
                auth_subject=f"sub-{email}",
                email=email,
                full_name=email.split("@")[0].title(),
                role=role.value,
                is_active=True,
            )
            self.db.add(existing)
            self.db.commit()
            self.db.refresh(existing)
        return AuthenticatedUser(
            id=existing.id,
            email=existing.email,
            role=Role(existing.role),
            is_active=existing.is_active,
            auth_provider=existing.auth_provider,
            auth_subject=existing.auth_subject,
        )

    def test_journey_a_education_redacts_answers_and_grounds_assistant(self):
        quiz = self.db.execute(select(Assessment)).scalar_one()
        dto = get_assessment_for_learner(quiz.id, self.student, self.db)
        for q in dto["questions"]:
            for opt in q["options"]:
                self.assertNotIn("is_correct", opt)

        # Submit wrong answer -> generates remediation pathway
        wrong_opt = (
            self.db.execute(select(QuestionOption).where(QuestionOption.is_correct.is_(False))).scalars().first()
        )
        res = submit_assessment(
            quiz.id,
            AssessmentSubmitRequest(answers={str(wrong_opt.question_id): str(wrong_opt.id)}),
            self.student,
            self.db,
        )
        self.assertFalse(res["passed"])
        self.assertEqual(res["score_pct"], 0.0)
        self.assertGreater(len(res["recommended_lessons"]), 0)

        # Off-topic query declines cleanly
        declined = grounded_assistant(
            AssistantQueryRequest(question="What is the capital of Mars?"),
            _req(),
            self.student,
            self.db,
        )
        self.assertFalse(declined["grounded"])
        self.assertEqual(declined["mode"], "declined_no_approved_source")

        # On-topic query falls back safely to approved lesson citations when gateway disabled
        grounded = grounded_assistant(
            AssistantQueryRequest(question="Why is waste classification not recycling?"),
            _req(),
            self.student,
            self.db,
        )
        self.assertTrue(grounded["grounded"])
        self.assertEqual(grounded["mode"], "extractive_fallback")
        self.assertGreater(len(grounded["citations"]), 0)

    def test_journey_b_waste_recovery_requires_evidence(self):
        # Attempt to mark verified WITHOUT evidence_storage_key -> 422
        with self.assertRaises(HTTPException) as ctx:
            log_recovery(
                RecoveryCreateRequest(
                    category_key="plastic",
                    weight_kg=Decimal("25.5"),
                    recovery_partner="Nairobi Plastics Recycler",
                    mark_verified=True,
                ),
                self.waste_staff,
                self.db,
            )
        self.assertEqual(ctx.exception.status_code, 422)

        # With evidence_storage_key -> succeeds
        ok = log_recovery(
            RecoveryCreateRequest(
                category_key="plastic",
                weight_kg=Decimal("25.5"),
                recovery_partner="Nairobi Plastics Recycler",
                evidence_storage_backend="r2",
                evidence_storage_key="evidence/receipt-001.pdf",
                mark_verified=True,
            ),
            self.waste_staff,
            self.db,
        )
        self.assertTrue(ok["verified"])

    def test_journey_c_resources_cumulative_guard_void_and_tiers(self):
        bldg = self.db.execute(select(Building)).scalars().first()
        meter = create_meter(
            MeterCreateRequest(
                building_id=bldg.id,
                code="WTR-MAIN-01",
                label="Main Water Meter",
                utility_type="water",
                unit="m3",
                reading_kind="cumulative",
            ),
            self.facilities,
            self.db,
        )
        t0 = datetime(2026, 12, 1, 6, 0, tzinfo=timezone.utc)
        r1 = log_reading(
            ReadingCreateRequest(meter_id=meter["id"], recorded_at=t0, value=Decimal("100.0")),
            self.facilities,
            self.db,
        )
        # Decreasing cumulative reading without reset flag -> 422
        with self.assertRaises(HTTPException) as ctx:
            log_reading(
                ReadingCreateRequest(
                    meter_id=meter["id"],
                    recorded_at=t0 + timedelta(days=1),
                    value=Decimal("90.0"),
                ),
                self.facilities,
                self.db,
            )
        self.assertEqual(ctx.exception.status_code, 422)

        # Void first reading non-destructively
        voided = void_reading(UUID(r1["id"]), VoidReadingRequest(reason="Typo on manual clipboard"), self.facilities, self.db)
        self.assertIn("voided_at", voided)

        # <14d returns insufficient_history
        short_fc = get_meter_forecast(UUID(meter["id"]), self.facilities, self.db)
        self.assertEqual(short_fc["status"], "insufficient_history")

        # 20-day series with spike detects open_investigation anomaly
        buckets = [
            DailyBucket(bucket_date=(datetime(2026, 11, 1) + timedelta(days=i)).date().isoformat(), delta=50.0)
            for i in range(19)
        ]
        buckets.append(DailyBucket(bucket_date="2026-11-20", delta=180.0))
        res = evaluate_meter_series(buckets)
        self.assertIn(res.status, {"statistical_baseline", "ml_ready"})
        self.assertGreaterEqual(len(res.anomalies), 1)
        self.assertEqual(res.anomalies[0].bucket_date, "2026-11-20")

    def test_journey_d_carbon_math_and_factor_snapshot_immutability(self):
        calc = calculate_footprint(
            CarbonCalculateRequest(
                scope="individual",
                days_in_period=30,
                transport_mode_key="matatu_bus",
                transport_km_per_day=Decimal("10"),
                electricity_kwh=Decimal("100"),
                waste_kg=Decimal("20"),
                recycled_fraction=Decimal("0.5"),
            ),
            self.student,
            self.db,
        )
        # transport = 10*30*0.105 = 31.5; elec = 100*0.052 = 5.2; waste = 20*(0.5*0.467 + 0.5*0.021) = 4.88
        self.assertAlmostEqual(calc["total_kg_co2e"], 41.58, places=4)
        self.assertEqual(calc["largest_category"], "transport")

        # Adding a new factor version does NOT alter saved historical calculation!
        add_factor_version(
            EmissionFactorCreateRequest(
                category="electricity",
                factor_key="grid_ke",
                label="Kenya Grid Updated",
                value=Decimal("0.090000"),
                unit="kg CO2e/kWh",
                factor_version="2027.0-verified",
                source_citation="Official EPRA PDF 2027",
                verification_status="verified",
            ),
            _req(),
            self.admin_user,
            self.db,
        )
        hist = carbon_history("individual", self.student, self.db)
        self.assertEqual(len(hist), 1)
        self.assertAlmostEqual(hist[0]["total_kg_co2e"], 41.58, places=4)
        # Student 2 cannot see Student 1's history
        hist2 = carbon_history("individual", self.student2, self.db)
        self.assertEqual(len(hist2), 0)
        # Student cannot request institutional carbon history
        with self.assertRaises(HTTPException) as ctx:
            carbon_history("institutional", self.student, self.db)
        self.assertEqual(ctx.exception.status_code, 403)

    def test_journey_e_challenges_no_self_verify_and_double_award_guard(self):
        ch = create_challenge(
            ChallengeCreateRequest(
                title="Campus Plastics Sorting Drive",
                description="Sort clean plastics at CIT block.",
                domain="waste",
                points_reward=50,
                allowed_verifier_roles=[Role.WASTE_STAFF],
            ),
            self.admin_user,
            self.db,
        )
        # Staff submits own entry -> starts self_reported with 0 points
        staff_sub = submit_participation(
            UUID(ch["id"]),
            SubmissionCreateRequest(summary_note="Sorted 5 bottles."),
            self.waste_staff,
            self.db,
        )
        self.assertEqual(staff_sub["points_awarded"], 0)

        # Self-verify MUST fail with 403 even for waste_staff!
        with self.assertRaises(HTTPException) as ctx:
            verify_submission(
                UUID(staff_sub["id"]),
                VerifySubmissionRequest(decision="verified"),
                self.waste_staff,
                self.db,
            )
        self.assertEqual(ctx.exception.status_code, 403)

        # Student submits; wrong-domain verifier (educator) blocked; waste_staff approves once
        st_sub = submit_participation(
            UUID(ch["id"]),
            SubmissionCreateRequest(summary_note="Sorted clean PET containers."),
            self.student,
            self.db,
        )
        with self.assertRaises(HTTPException) as ctx2:
            verify_submission(
                UUID(st_sub["id"]),
                VerifySubmissionRequest(decision="verified"),
                self.educator,
                self.db,
            )
        self.assertEqual(ctx2.exception.status_code, 403)

        approved = verify_submission(
            UUID(st_sub["id"]),
            VerifySubmissionRequest(decision="verified"),
            self.waste_staff,
            self.db,
        )
        self.assertEqual(approved["points_awarded"], 50)

        # Double verify -> 409 conflict (never awards twice!)
        with self.assertRaises(HTTPException) as ctx3:
            verify_submission(
                UUID(st_sub["id"]),
                VerifySubmissionRequest(decision="verified"),
                self.waste_staff,
                self.db,
            )
        self.assertEqual(ctx3.exception.status_code, 409)

        # Verified-resubmission farming guard: a NEW submission for the SAME
        # challenge must not award points again (each resubmission mints a new
        # source_id, which the ledger UNIQUE constraint alone cannot catch).
        farm_sub = submit_participation(
            UUID(ch["id"]),
            SubmissionCreateRequest(summary_note="Sorted 5 more bottles again."),
            self.student,
            self.db,
        )
        with self.assertRaises(HTTPException) as ctx4:
            verify_submission(
                UUID(farm_sub["id"]),
                VerifySubmissionRequest(decision="verified"),
                self.waste_staff,
                self.db,
            )
        self.assertEqual(ctx4.exception.status_code, 409)

        board = leaderboard(self.student, self.db)
        self.assertEqual(len(board), 1)
        self.assertEqual(board[0]["verified_points"], 50)

    def test_journey_f_dashboard_null_not_zero_and_csv_export(self):
        dash = institutional_dashboard(include_synthetic=False, _=self.management, db=self.db)
        kpi_map = {k["key"]: k for k in dash["kpis"]}
        # Fresh DB has NO verified waste recovery -> MUST be None, NEVER 0!
        self.assertIsNone(kpi_map["verified_waste_recovery_kg"]["value"])
        self.assertEqual(kpi_map["verified_waste_recovery_kg"]["status"], "no_verified_data")
        self.assertFalse(dash["contains_synthetic_data"])

        with tempfile.TemporaryDirectory() as tmp:
            storage = StorageRouter(
                Settings(
                    app_env="test",
                    image_storage_backend="local",
                    document_storage_backend="local",
                    local_storage_path=tmp,
                )
            )
            exported = export_csv_report(
                ReportExportRequest(period_start="2026-12-01", period_end="2026-12-31"),
                _req(storage=storage),
                self.management,
                self.db,
            )
            self.assertEqual(exported["report_format"], "csv")


if __name__ == "__main__":
    unittest.main(verbosity=2)
