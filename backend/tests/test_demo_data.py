"""Offline tests for backend/seed_demo_data.py (in-memory SQLite, NO network).

The Supabase user-provisioning helper (scripts/create_test_users.py) is
deliberately NOT imported or exercised here: tests create the five demo
`users` rows directly and never touch the network. Settings use
demo_mode=True / app_env="test", and seed.CURRICULUM_DIR is pointed at an
empty temp directory so the baseline seed stays fully offline and fast.
"""

from __future__ import annotations

import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest import mock

from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import seed as seed_module  # noqa: E402
import seed_demo_data  # noqa: E402
from app.core.config import Settings  # noqa: E402
from app.core.models import Base, Institution, User  # noqa: E402
from app.modules.challenges.models import ChallengeSubmission  # noqa: E402
from app.modules.education.models import AssessmentAttempt, UserLessonProgress  # noqa: E402
from app.modules.resources.models import ResourceAnomaly, ResourceReading  # noqa: E402
from app.modules.waste.models import WasteCollection, WasteRecoveryRecord  # noqa: E402


def _test_settings(**overrides) -> Settings:
    kwargs: dict = {
        "app_env": "test",
        "demo_mode": True,
        "database_url": "sqlite://",
    }
    kwargs.update(overrides)
    return Settings(**kwargs)


class DemoDataGeneratorTest(unittest.TestCase):
    def setUp(self) -> None:
        self.engine = create_engine(
            "sqlite://",
            future=True,
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.SessionLocal = sessionmaker(bind=self.engine, expire_on_commit=False)

        # Keep the baseline seed offline: empty curriculum dir in a temp folder.
        tmp = tempfile.TemporaryDirectory()
        empty_curriculum = Path(tmp.name) / "curriculum"
        empty_curriculum.mkdir()
        patcher = mock.patch.object(seed_module, "CURRICULUM_DIR", empty_curriculum)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(tmp.cleanup)

        with self.SessionLocal() as db:
            seed_module.seed_database(db, admin_email="bootstrap-admin@ecolearn.test")
            institution = db.execute(select(Institution).limit(1)).scalar_one()
            for email, role, full_name in seed_demo_data.DEMO_USERS:
                db.add(
                    User(
                        institution_id=institution.id,
                        auth_provider="supabase",
                        auth_subject=f"test-{email}",
                        email=email,
                        full_name=full_name,
                        role=role,
                        is_active=True,
                    )
                )
            db.commit()
        self.settings = _test_settings()

    def tearDown(self) -> None:
        self.engine.dispose()

    def _run_generator(self, **kwargs) -> dict:
        with self.SessionLocal() as db:
            return seed_demo_data.seed_demo_data(db, self.settings, **kwargs)

    def _table_count(self, model) -> int:
        with self.SessionLocal() as db:
            return db.execute(select(func.count(model.id))).scalar() or 0

    # ---------------------------------------------------------------- tests

    def test_generator_populates_all_tables_and_rerun_inserts_nothing(self) -> None:
        first = self._run_generator()

        self.assertGreaterEqual(first["meters_created"], 4)
        self.assertGreaterEqual(first["readings_inserted"], 4 * 90)
        self.assertGreaterEqual(first["anomalies_inserted"], 2)
        self.assertGreaterEqual(first["waste_collections_inserted"], 12 * 3 * 7)
        self.assertGreaterEqual(first["waste_recoveries_inserted"], 12 * 3 * 6)
        self.assertGreaterEqual(first["attempts_inserted"], 5 * 2)
        self.assertGreaterEqual(first["lesson_progress_inserted"], 5)
        self.assertEqual(first["challenge_submissions_inserted"], 5)
        self.assertEqual(first["warnings"], [])

        db_counts = {
            ResourceReading: self._table_count(ResourceReading),
            ResourceAnomaly: self._table_count(ResourceAnomaly),
            WasteCollection: self._table_count(WasteCollection),
            WasteRecoveryRecord: self._table_count(WasteRecoveryRecord),
            AssessmentAttempt: self._table_count(AssessmentAttempt),
            UserLessonProgress: self._table_count(UserLessonProgress),
            ChallengeSubmission: self._table_count(ChallengeSubmission),
        }

        # Re-run: everything is check-before-insert, so nothing new appears.
        second = self._run_generator()
        for key, value in second.items():
            if key.endswith("_inserted"):
                self.assertEqual(value, 0, f"expected no new rows for {key!r}, got {value}")
        self.assertEqual(second["meters_skipped_existing_history"], 4)

        self.assertEqual(self._table_count(ResourceReading), db_counts[ResourceReading])
        self.assertEqual(self._table_count(ResourceAnomaly), db_counts[ResourceAnomaly])
        self.assertEqual(self._table_count(WasteCollection), db_counts[WasteCollection])
        self.assertEqual(self._table_count(WasteRecoveryRecord), db_counts[WasteRecoveryRecord])
        self.assertEqual(self._table_count(AssessmentAttempt), db_counts[AssessmentAttempt])
        self.assertEqual(self._table_count(UserLessonProgress), db_counts[UserLessonProgress])
        self.assertEqual(self._table_count(ChallengeSubmission), db_counts[ChallengeSubmission])

        # Synthetic labeling is row-level on readings and recovery records.
        with self.SessionLocal() as db:
            bad_readings = db.execute(
                select(func.count(ResourceReading.id)).where(
                    ResourceReading.source_type != "synthetic_demo"
                )
            ).scalar()
            bad_recoveries = db.execute(
                select(func.count(WasteRecoveryRecord.id)).where(
                    WasteRecoveryRecord.source_type != "synthetic_demo"
                )
            ).scalar()
        self.assertEqual(bad_readings, 0)
        self.assertEqual(bad_recoveries, 0)

    def test_generator_refuses_when_demo_mode_false(self) -> None:
        settings = _test_settings(demo_mode=False)
        with self.SessionLocal() as db:
            with self.assertRaises(RuntimeError) as ctx:
                seed_demo_data.seed_demo_data(db, settings)
        self.assertIn("DEMO_MODE", str(ctx.exception))
        # Refusal happens before any write.
        self.assertEqual(self._table_count(ResourceReading), 0)
        self.assertEqual(self._table_count(WasteCollection), 0)

    def test_generator_refuses_production_env(self) -> None:
        # A pydantic-validated Settings can never carry app_env="production"
        # together with demo_mode=True (the model validator refuses it), so the
        # generator's own gate is exercised via post-construction mutation —
        # the defense-in-depth path it exists for.
        settings = _test_settings()
        settings.app_env = "production"
        with self.SessionLocal() as db:
            with self.assertRaises(RuntimeError):
                seed_demo_data.seed_demo_data(db, settings)
        self.assertEqual(self._table_count(ResourceReading), 0)

    def test_sample_attempts_exist_for_every_test_user_with_an_old_sub_threshold_score(self) -> None:
        self._run_generator()
        with self.SessionLocal() as db:
            users = {
                u.email.lower(): u
                for u in db.execute(
                    select(User).where(
                        User.email.in_([email for email, _r, _f in seed_demo_data.DEMO_USERS])
                    )
                ).scalars()
            }
            for email, _role, _full_name in seed_demo_data.DEMO_USERS:
                user = users[email]
                attempts = (
                    db.execute(
                        select(AssessmentAttempt)
                        .where(AssessmentAttempt.user_id == user.id)
                        .order_by(AssessmentAttempt.submitted_at)
                    )
                    .scalars()
                    .all()
                )
                self.assertGreaterEqual(len(attempts), 2, f"no attempts for {email}")
                oldest = attempts[0]
                self.assertLess(
                    oldest.score_pct,
                    70,
                    f"oldest attempt for {email} must be the spaced-review case (<70%)",
                )
                self.assertLessEqual(
                    attempts[-1].score_pct, oldest.score_pct + 100
                )  # sanity: scores within range
                for attempt in attempts:
                    # score/correct/total stay mathematically consistent.
                    self.assertEqual(
                        attempt.score_pct,
                        round(100.0 * attempt.correct_count / attempt.total_questions, 2),
                    )

    def test_anomaly_rows_exist_and_are_left_unresolved(self) -> None:
        self._run_generator()
        with self.SessionLocal() as db:
            anomalies = db.execute(select(ResourceAnomaly)).scalars().all()
        self.assertGreaterEqual(len(anomalies), 2)
        for anomaly in anomalies:
            self.assertEqual(anomaly.anomaly_status, "open_investigation")
            self.assertIsNone(anomaly.investigated_by)
            self.assertIsNone(anomaly.investigation_note)
            self.assertEqual(anomaly.detector_method, "rolling_median_mad_v1")

    def test_dry_run_counts_but_writes_nothing(self) -> None:
        planned = self._run_generator(persist=False)
        self.assertGreater(planned["readings_inserted"], 0)
        self.assertGreater(planned["waste_recoveries_inserted"], 0)
        self.assertEqual(self._table_count(ResourceReading), 0)
        self.assertEqual(self._table_count(WasteCollection), 0)
        self.assertEqual(self._table_count(WasteRecoveryRecord), 0)
        self.assertEqual(self._table_count(ResourceAnomaly), 0)
        self.assertEqual(self._table_count(AssessmentAttempt), 0)

        # The dry run did not consume idempotency: a real run afterwards works.
        real = self._run_generator()
        self.assertGreater(real["readings_inserted"], 0)

    def test_missing_demo_users_are_skipped_with_warning_not_crash(self) -> None:
        # Simulate create_test_users.py not having run: no demo users exist.
        with self.SessionLocal() as db:
            db.execute(
                User.__table__.delete().where(
                    User.email.in_([email for email, _r, _f in seed_demo_data.DEMO_USERS])
                )
            )
            db.commit()
        counters = self._run_generator()
        self.assertGreater(counters["readings_inserted"], 0)  # fallback actor used
        self.assertGreaterEqual(len(counters["warnings"]), 5)
        self.assertEqual(counters["attempts_inserted"], 0)


if __name__ == "__main__":
    unittest.main()
