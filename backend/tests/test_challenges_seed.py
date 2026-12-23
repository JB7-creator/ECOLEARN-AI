"""Seed tests for the five green challenges (Module 5).

Self-contained (no conftest), in-memory SQLite, direct-call pattern. Covers:
1. seed_database inserts exactly 5 ACTIVE challenges with the expected
   titles, domains and points;
2. idempotency — a second seed_database run inserts 0 new challenges;
3. every challenge carries non-empty evidence/verification requirements and
   queue-capable verifier roles (no self-verification loopholes).
"""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import seed  # noqa: E402
from app.core.models import Base  # noqa: E402
from app.modules.challenges.models import Challenge  # noqa: E402

EXPECTED_CHALLENGES = {
    "E-Waste Drawer Sweep: Count, Classify, Deliver": ("waste", 60),
    "Two-Stream Segregation Station: One Week": ("waste", 50),
    "Water Anomaly Detective: Three Meter Readings": ("resources", 40),
    "Energy Peak Hunt: Find the Evening Peak Window": ("resources", 40),
    "Food Waste Weigh-In: Three Days, One Action": ("campaign", 45),
}

# Roles that can actually reach the verification queue endpoint (admin also
# passes via enforce_domain_verifier's override). Students and management can
# never verify, so seeding them as verifiers would create a dead challenge.
QUEUE_CAPABLE_ROLES = {"educator", "waste_staff", "facilities_staff", "admin"}


class ChallengesSeedTest(unittest.TestCase):
    def setUp(self):
        self._curriculum_tmp = tempfile.TemporaryDirectory()
        self._original_curriculum_dir = seed.CURRICULUM_DIR
        seed.CURRICULUM_DIR = Path(self._curriculum_tmp.name)

        self.engine = create_engine("sqlite:///:memory:", future=True)
        Base.metadata.create_all(self.engine)
        self.SessionLocal = sessionmaker(bind=self.engine, expire_on_commit=False)
        self.db = self.SessionLocal()
        self.first = seed.seed_database(self.db, admin_email="admin@mnuc.ac.ke")

    def tearDown(self):
        self.db.close()
        self.engine.dispose()
        seed.CURRICULUM_DIR = self._original_curriculum_dir
        self._curriculum_tmp.cleanup()

    def _challenges(self) -> list[Challenge]:
        return self.db.execute(select(Challenge)).scalars().all()

    # ------------------------------------------------------------------
    # 1. Exactly 5 active challenges with expected fields
    # ------------------------------------------------------------------
    def test_exactly_five_active_challenges_with_expected_fields(self):
        challenges = self._challenges()
        self.assertEqual(len(challenges), 5)
        by_title = {c.title: c for c in challenges}
        self.assertEqual(set(by_title), set(EXPECTED_CHALLENGES))
        for title, (domain, points) in EXPECTED_CHALLENGES.items():
            challenge = by_title[title]
            self.assertTrue(challenge.is_active, title)
            self.assertEqual(challenge.domain, domain, title)
            self.assertEqual(challenge.points_reward, points, title)
            self.assertIn(challenge.domain, {"education", "waste", "resources", "campaign"}, title)
        self.assertEqual(self.first["challenges_inserted"], 5)

    # ------------------------------------------------------------------
    # 2. Idempotency: re-run inserts zero challenges
    # ------------------------------------------------------------------
    def test_second_seed_run_inserts_zero_challenges(self):
        second = seed.seed_database(self.db, admin_email="admin@mnuc.ac.ke")
        self.assertEqual(second["challenges_inserted"], 0)
        self.assertEqual(len(self._challenges()), 5)
        self.assertEqual(
            self.db.execute(select(func.count(Challenge.id))).scalar_one(), 5
        )

    # ------------------------------------------------------------------
    # 3. Evidence requirements present, no self-verify loopholes
    # ------------------------------------------------------------------
    def test_evidence_requirements_present_and_no_self_verify_loophole(self):
        challenges = self._challenges()
        self.assertEqual(len(challenges), 5)
        for challenge in challenges:
            self.assertTrue(challenge.description.strip(), challenge.title)
            self.assertIn("Evidence required:", challenge.description, challenge.title)
            # The locked flow: submitters can never verify their own submission,
            # so seed copy must not promise self-verification.
            self.assertNotIn("self-verif", challenge.description.lower(), challenge.title)
            roles = challenge.allowed_verifier_roles or []
            self.assertTrue(roles, challenge.title)
            self.assertTrue(set(roles) <= QUEUE_CAPABLE_ROLES, challenge.title)


if __name__ == "__main__":
    unittest.main(verbosity=2)
