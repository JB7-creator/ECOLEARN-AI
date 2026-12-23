"""Idempotent DEMO dataset generator for EcoLearn AI (synthetic, clearly labeled).

Usage (from backend/ or the repo root — .env is located automatically):
    python seed_demo_data.py             # insert demo rows (requires DEMO_MODE=true)
    python seed_demo_data.py --dry-run   # compute + count only, writes nothing

RUN ORDER:  python seed.py  ->  python scripts/create_test_users.py  ->  THIS SCRIPT.
The five demo app-users must already exist (this script never fabricates auth
identities); users that are missing are skipped with an honest warning.

WHAT IT GENERATES (relative to ``date.today()``, for the FIRST institution):
- 4 campus meters (2 electricity kWh, 2 water m3 — seed.py seeds buildings but
  NOT meters, so meters are created here, idempotently by unique code) with 90
  days of DAILY readings: weekday/weekend variation, mild downward improvement
  trend, monthly seasonality, plus two designed spike episodes (a ~3.8x
  electricity spike for 3 days about 12 days ago; a weekend water spike).
  Anomaly rows are produced by the REAL production detector
  (``resources.forecasting._mad_anomaly_check``) so facilities staff get
  authentic open investigations for the AI explainer, exactly as the
  /forecast endpoint would have created them (left unresolved).
- 12 weeks of weekly waste collection logs per building across all seeded
  streams (general + 6 recyclables) with an IMPROVING diversion trend
  (42% -> ~70%), plus evidence-backed recovery records for the diverted
  streams so the verified_waste_recovery_kg KPI tells a real story.
- For EACH of the 5 demo users: 2-3 assessment attempts on seeded quizzes
  (consistent score/correct-count math; every user's OLDEST attempt scores
  below the 70% pass threshold — the spaced-review case for the coach),
  1-2 completed lessons, and 1 self-reported challenge submission.
  PointLedger is NEVER written (points come only from staff-verified
  submissions; demo submissions stay self_reported).

SYNTHETIC DATA LABELING (verified against app/modules/analytics/router.py):
- Row-level: every ResourceReading and WasteRecoveryRecord uses
  ``source_type="synthetic_demo"`` — the exact value the analytics KPI
  envelopes, the forecast engine, and the waste router filter on (DB CHECK
  constraints enforce the allowed values). ResourceAnomaly has NO source
  column; its rows derive from synthetic readings and the /forecast endpoint
  reports ``contains_synthetic_data=true`` from those readings.
- Envelope-level: ``compute_institutional_dashboard`` counts synthetic_demo
  rows to set ``contains_synthetic_data`` per KPI and only includes them when
  ``settings.demo_mode`` (or include_synthetic) is true.
- Verified synthetic recovery rows (verified_by set + demo evidence key) are
  intentional and safe: the analytics service detects exactly this combination
  to raise the flag, and with demo_mode=false the rows are excluded from
  official KPIs by source_type regardless of verification state. Education and
  challenge rows have no synthetic marker anywhere in the schema (documented
  limitation — identified by their demo@ecolearn.test owners).

SAFETY:
- HARD GATE: refuses to run unless settings.demo_mode is true.
- Refuses to run when settings.app_env == "production".
- Idempotent: check-before-insert everywhere; re-running inserts nothing new.
- Never touches ml/, seed.py, models, routers, or migrations.
"""

from __future__ import annotations

import argparse
import math
import random
import sys
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.database import get_engine
from app.core.models import (
    Assessment,
    AssessmentAttempt,
    Building,
    Challenge,
    ChallengeSubmission,
    Institution,
    Lesson,
    Meter,
    Question,
    ResourceAnomaly,
    ResourceReading,
    User,
    UserLessonProgress,
    WasteCollection,
    WasteRecoveryRecord,
)
from app.modules.resources.forecasting import DailyBucket, _mad_anomaly_check
from seed import BUILDINGS, WASTE_RULES

NAIROBI_TZ = ZoneInfo("Africa/Nairobi")
SYNTHETIC_SOURCE = "synthetic_demo"
READING_DAYS = 90
WASTE_WEEKS = 12

# The five demo/test users (single source of truth; scripts/create_test_users.py
# imports this tuple). Emails use the .test TLD — never real inboxes.
DEMO_USERS: tuple[tuple[str, str, str], ...] = (
    ("demo.student@ecolearn.test", "student", "Demo Student"),
    ("demo.educator@ecolearn.test", "educator", "Demo Educator"),
    ("demo.management@ecolearn.test", "management", "Demo Manager"),
    ("demo.facilities@ecolearn.test", "facilities_staff", "Demo Facilities Officer"),
    ("demo.waste@ecolearn.test", "waste_staff", "Demo Waste Officer"),
)

# Meters created by THIS script (seed.py seeds buildings only). Building codes
# reference seed.BUILDINGS. base_daily respects the meter unit (kWh vs m3) and
# plausible campus magnitudes.
DEMO_METERS: tuple[dict[str, object], ...] = (
    {"code": "ELC-ADMIN-01", "building": "ADMIN", "label": "Administration Block — Main Electricity Feed", "utility_type": "electricity", "unit": "kWh", "base_daily": 265.0},
    {"code": "ELC-LABCIT-01", "building": "LAB_CIT", "label": "Computing & Innovation Block — Electricity Feed", "utility_type": "electricity", "unit": "kWh", "base_daily": 340.0},
    {"code": "WTR-ADMIN-01", "building": "ADMIN", "label": "Administration Block — Water Main", "utility_type": "water", "unit": "m3", "base_daily": 30.0},
    {"code": "WTR-HOSTELA-01", "building": "HOSTEL_A", "label": "Student Residence Block A — Water Main", "utility_type": "water", "unit": "m3", "base_daily": 48.0},
)

# Designed anomaly episodes. Electricity: a 3.8x spike lasting 3 days ~12 days
# ago (an "evening event load left running" story). Water: the most recent
# FULLY COMPLETED weekend, 4.2x the natural weekend-day value (an "irrigation /
# hose left running" story). The production MAD detector must flag these —
# determinism is guaranteed by seeded RNG below (verified by tests).
SPIKE_EPISODES: tuple[dict[str, object], ...] = (
    {"meter_code": "ELC-ADMIN-01", "start_offset_days": -12, "length_days": 3, "factor": 3.8},
    {"meter_code": "WTR-HOSTELA-01", "anchor": "last_completed_weekend", "length_days": 2, "factor": 4.2},
)

# Weekly waste tonnage per building code (seed.BUILDINGS), tuned with noise.
WEEKLY_WASTE_KG: dict[str, float] = {"ADMIN": 58.0, "LAB_CIT": 74.0, "HOSTEL_A": 92.0}
# Share of diverted (recovered) kg per recyclable stream — sums to 1.0.
STREAM_SHARES: dict[str, float] = {
    "plastic": 0.30, "paper": 0.22, "cardboard": 0.18,
    "metal": 0.08, "glass": 0.07, "e_waste": 0.15,
}
GENERAL_STREAM = "general_waste"
# Weekly diversion rate: improves from 42% (oldest week) to ~70% (latest week).
WASTE_DIVERSION_START = 0.42
WASTE_DIVERSION_WEEKLY_STEP = 0.025

# Per-user attempt schedules: (days_ago, fraction_of_total_questions_correct).
# Every user's OLDEST attempt is deliberately below the 70% pass threshold so
# the AI coach has a spaced-review case; later attempts show improvement.
ATTEMPT_SCHEDULES: tuple[tuple[tuple[int, float], ...], ...] = (
    ((26, 1 / 3), (12, 2 / 3), (3, 1.0)),   # student
    ((22, 1 / 3), (8, 1.0)),                # educator
    ((18, 1 / 3), (6, 1.0)),                # management
    ((24, 1 / 3), (10, 2 / 3), (4, 1.0)),   # facilities_staff
    ((20, 1 / 3), (7, 1.0)),                # waste_staff
)
LESSONS_COMPLETED_PER_USER: tuple[int, ...] = (2, 2, 1, 1, 1)

DEMO_SUBMISSION_NOTES: dict[str, str] = {
    "waste": (
        "Demo submission (synthetic): swept the administration block e-waste drawer, "
        "classified the devices per NEMA Table 4.1, and delivered them to the collection "
        "point. Awaiting staff verification."
    ),
    "resources": (
        "Demo submission (synthetic): logged three consecutive water meter readings and "
        "wrote the investigation note for the flagged spike window. Awaiting staff verification."
    ),
    "campaign": (
        "Demo submission (synthetic): three-day canteen food-waste weigh-in with a "
        "prevention proposal for the student body. Awaiting staff verification."
    ),
    "education": (
        "Demo submission (synthetic): completed the linked lesson activity and shared the "
        "summary with the class. Awaiting staff verification."
    ),
}


def _load_settings() -> Settings:
    """Resolve Settings from the repo's .env regardless of the caller's CWD.

    seed.py relies on CWD-relative ".env"; this script is also run from the
    repo root, where backend/.env does not exist. backend/.env wins if present,
    then the repo-root .env, then plain environment variables / defaults.
    """
    backend_dir = Path(__file__).resolve().parent
    for candidate in (backend_dir / ".env", backend_dir.parent / ".env"):
        if candidate.is_file():
            return Settings(_env_file=str(candidate))
    return Settings(_env_file=None)


def _nairobi_utc(day: date, hour: int, minute: int) -> datetime:
    """Africa/Nairobi wall-clock time on ``day`` converted to UTC.

    Matches the analytics service bucketing convention (09:00 Nairobi stays on
    the same Africa/Nairobi calendar date in UTC terms).
    """
    return datetime.combine(day, time(hour, minute), tzinfo=NAIROBI_TZ).astimezone(timezone.utc)


def _dec(value: float) -> Decimal:
    return Decimal(f"{value:.4f}")


def _spike_factor_by_date(meter_code: str, today: date) -> dict[date, float]:
    factors: dict[date, float] = {}
    for spike in SPIKE_EPISODES:
        if spike["meter_code"] != meter_code:
            continue
        if spike.get("anchor") == "last_completed_weekend":
            sunday_ago = (today.weekday() + 1) % 7  # days since last Sunday
            if sunday_ago < 2:  # weekend not fully in the past — use the previous one
                sunday_ago += 7
            start = today - timedelta(days=sunday_ago + 1)  # its Saturday
        else:
            start = today + timedelta(days=int(spike["start_offset_days"]))  # type: ignore[operator]
        for i in range(int(spike["length_days"])):  # type: ignore[arg-type]
            factors[start + timedelta(days=i)] = float(spike["factor"])  # type: ignore[arg-type]
    return factors


def _daily_consumption(cfg: dict[str, object], day_index: int, weekday: int, rng: random.Random) -> float:
    base = float(cfg["base_daily"])  # type: ignore[arg-type]
    trend = 1.0 - 0.12 * (day_index / max(READING_DAYS - 1, 1))      # mild improvement story
    seasonal = 1.0 + 0.06 * math.sin(2.0 * math.pi * day_index / 30.0)  # monthly seasonality
    if weekday >= 5:
        weekend = 0.62                       # quiet weekends
    elif weekday == 0:
        weekend = 1.06                       # Monday catch-up
    else:
        weekend = 1.0
    noise = rng.uniform(-0.07, 0.07)
    return base * trend * seasonal * weekend * (1.0 + noise)


def _meter_series(
    cfg: dict[str, object],
    *,
    actor_id: UUID,
    today: date,
) -> tuple[list[ResourceReading], list[DailyBucket]]:
    """Build 1 baseline + 90 daily readings for one meter (deterministic RNG).

    Mirrors production cumulative-meter semantics: the baseline reading (one
    day before the window) carries delta 0 exactly like a first-ever reading
    logged through POST /api/resources/readings.
    """
    rng = random.Random(f"eco-demo:{cfg['code']}")  # deterministic across runs/platforms
    spikes = _spike_factor_by_date(str(cfg["code"]), today)  # type: ignore[arg-type]
    start_date = today - timedelta(days=READING_DAYS + 1)
    total = float(cfg["base_daily"]) * 20.0  # type: ignore[operator]  # plausible running total

    readings: list[ResourceReading] = []
    buckets: list[DailyBucket] = []

    baseline_day = start_date
    readings.append(
        ResourceReading(
            meter_id=cfg["meter_id"],  # type: ignore[arg-type]
            recorded_at=_nairobi_utc(baseline_day, 9, 0),
            value=_dec(total),
            delta_value=_dec(0.0),
            source_type=SYNTHETIC_SOURCE,
            is_meter_reset=False,
            idempotency_key=f"demo-seed:{cfg['code']}:{baseline_day.isoformat()}",  # type: ignore[union-attr]
            recorded_by=actor_id,
        )
    )
    buckets.append(DailyBucket(bucket_date=baseline_day.isoformat(), delta=0.0))

    for offset in range(1, READING_DAYS + 1):
        day = start_date + timedelta(days=offset)
        value = _daily_consumption(cfg, offset, day.weekday(), rng)
        value *= spikes.get(day, 1.0)
        delta = round(value, 3)
        total = round(total + delta, 3)
        readings.append(
            ResourceReading(
                meter_id=cfg["meter_id"],  # type: ignore[arg-type]
                recorded_at=_nairobi_utc(day, 9, 0),
                value=_dec(total),
                delta_value=_dec(delta),
                source_type=SYNTHETIC_SOURCE,
                is_meter_reset=False,
                idempotency_key=f"demo-seed:{cfg['code']}:{day.isoformat()}",  # type: ignore[union-attr]
                recorded_by=actor_id,
            )
        )
        buckets.append(DailyBucket(bucket_date=day.isoformat(), delta=delta))
    return readings, buckets


def _seed_meters_and_readings(
    db: Session,
    counters: dict[str, object],
    buildings_by_code: dict[str, Building],
    actor: User,
    today: date,
) -> None:
    for cfg in DEMO_METERS:
        code = str(cfg["code"])
        building = buildings_by_code.get(str(cfg["building"]))
        if building is None:
            counters["warnings"].append(  # type: ignore[union-attr]
                f"building '{cfg['building']}' not found (seed.BUILDINGS has: "
                f"{', '.join(b[0] for b in BUILDINGS)}) — meter {code} skipped"
            )
            continue

        meter = db.execute(select(Meter).where(Meter.code == code)).scalar_one_or_none()
        if meter is None:
            meter = Meter(
                building_id=building.id,
                code=code,
                label=str(cfg["label"]),
                utility_type=str(cfg["utility_type"]),
                unit=str(cfg["unit"]),
                reading_kind="cumulative",
            )
            db.add(meter)
            db.flush()
            counters["meters_created"] += 1  # type: ignore[operator]

        existing_count = db.execute(
            select(func.count(ResourceReading.id)).where(ResourceReading.meter_id == meter.id)
        ).scalar() or 0
        if existing_count >= 60:
            counters["meters_skipped_existing_history"] += 1  # type: ignore[operator]
            continue

        existing_keys = set(
            db.execute(
                select(ResourceReading.idempotency_key).where(ResourceReading.meter_id == meter.id)
            ).scalars()
        )

        cfg["meter_id"] = meter.id  # type: ignore[assignment]
        readings, buckets = _meter_series(cfg, actor_id=actor.id, today=today)
        fresh = [r for r in readings if r.idempotency_key not in existing_keys]
        db.add_all(fresh)
        counters["readings_inserted"] += len(fresh)  # type: ignore[operator]

        # Anomalies: run the REAL production detector over the generated daily
        # buckets and persist exactly what the /forecast endpoint would persist
        # (same check-before-insert on meter+bucket; never overwrite decided rows).
        for candidate in _mad_anomaly_check(buckets):
            already = db.execute(
                select(ResourceAnomaly.id).where(
                    ResourceAnomaly.meter_id == meter.id,
                    ResourceAnomaly.bucket_date == candidate.bucket_date,
                )
            ).scalar_one_or_none()
            if already is not None:
                counters["anomalies_skipped_existing"] += 1  # type: ignore[operator]
                continue
            db.add(
                ResourceAnomaly(
                    meter_id=meter.id,
                    bucket_date=candidate.bucket_date,
                    observed_delta=candidate.observed_delta,
                    expected_value=candidate.expected_value,
                    upper_bound=candidate.upper_bound,
                    detector_method=candidate.detector_method,
                    severity_score=candidate.severity_score,
                    explanation=candidate.explanation,
                    anomaly_status="open_investigation",  # left unresolved on purpose
                )
            )
            counters["anomalies_inserted"] += 1  # type: ignore[operator]


def _seed_waste(
    db: Session,
    counters: dict[str, object],
    buildings: list[Building],
    waste_actor: User,
    today: date,
) -> None:
    partners = {rule[0]: rule[5] for rule in WASTE_RULES if rule[6]}
    streams = [key for key in STREAM_SHARES if key in partners]
    this_monday = today - timedelta(days=today.weekday())

    for b_idx, building in enumerate(buildings):
        for week in range(WASTE_WEEKS):
            week_start = this_monday - timedelta(days=7 * (WASTE_WEEKS - week))
            rng = random.Random(f"eco-demo:waste:{building.code}:{week_start.isoformat()}")
            diversion = WASTE_DIVERSION_START + WASTE_DIVERSION_WEEKLY_STEP * week
            total = WEEKLY_WASTE_KG.get(building.code, 60.0) * (1.0 + rng.uniform(-0.08, 0.08))
            diverted = total * diversion
            general = total - diverted

            # Minute offsets keep (category, timestamp) unique per building so
            # the check-before-insert idempotency keys below are unambiguous.
            collected_at = _nairobi_utc(week_start, 10, 37 + b_idx * 3)
            recovered_at = _nairobi_utc(week_start + timedelta(days=3), 14, 5 + b_idx * 17)

            existing_collections = set(
                db.execute(
                    select(WasteCollection.category_key).where(
                        WasteCollection.building_id == building.id,
                        WasteCollection.source_type == SYNTHETIC_SOURCE,
                        WasteCollection.collected_at == collected_at,
                    )
                ).scalars()
            )
            coll_ids: dict[str, UUID] = {}
            composition = [(GENERAL_STREAM, general)] + [
                (cat, diverted * STREAM_SHARES[cat]) for cat in streams
            ]
            for category, weight in composition:
                if category in existing_collections:
                    # Heal partial prior runs: reuse the existing collection id.
                    row_id = db.execute(
                        select(WasteCollection.id).where(
                            WasteCollection.building_id == building.id,
                            WasteCollection.category_key == category,
                            WasteCollection.source_type == SYNTHETIC_SOURCE,
                            WasteCollection.collected_at == collected_at,
                        )
                    ).scalar_one_or_none()
                    if row_id is not None:
                        coll_ids[category] = row_id
                    continue
                row = WasteCollection(
                    building_id=building.id,
                    category_key=category,
                    weight_kg=Decimal(f"{weight:.3f}"),
                    source_type=SYNTHETIC_SOURCE,
                    recorded_by=waste_actor.id,
                    notes="Demo dataset — synthetic weekly collection log (not real operations data).",
                    collected_at=collected_at,
                )
                db.add(row)
                db.flush()
                coll_ids[category] = row.id
                counters["waste_collections_inserted"] += 1  # type: ignore[operator]

            existing_recoveries = set(
                db.execute(
                    select(WasteRecoveryRecord.category_key).where(
                        WasteRecoveryRecord.source_type == SYNTHETIC_SOURCE,
                        WasteRecoveryRecord.recovered_at == recovered_at,
                    )
                ).scalars()
            )
            for category in streams:
                if category in existing_recoveries or category not in coll_ids:
                    continue
                weight = diverted * STREAM_SHARES[category]
                db.add(
                    WasteRecoveryRecord(
                        collection_id=coll_ids[category],
                        category_key=category,
                        weight_kg=Decimal(f"{weight:.3f}"),
                        recovery_partner=partners[category],
                        evidence_storage_backend="local",
                        evidence_storage_key=(
                            f"demo/evidence/{week_start.isoformat()}/{building.code}/{category}.pdf"
                        ),
                        source_type=SYNTHETIC_SOURCE,
                        recorded_by=waste_actor.id,
                        verified_by=waste_actor.id,
                        verified_at=recovered_at,
                        recovered_at=recovered_at,
                    )
                )
                counters["waste_recoveries_inserted"] += 1  # type: ignore[operator]


def _seed_education(
    db: Session,
    counters: dict[str, object],
    users_by_email: dict[str, User],
    today: date,
) -> None:
    quizzes = (
        db.execute(
            select(Assessment)
            .where(Assessment.assessment_kind == "quiz", Assessment.is_active.is_(True))
            .order_by(Assessment.title, Assessment.id)
        )
        .scalars()
        .all()
    )
    if not quizzes:
        counters["warnings"].append("no quiz assessments found — run seed.py first")  # type: ignore[union-attr]
        return
    lessons = (
        db.execute(select(Lesson).where(Lesson.is_approved.is_(True)).order_by(Lesson.slug, Lesson.id))
        .scalars()
        .all()
    )
    challenges = (
        db.execute(select(Challenge).where(Challenge.is_active.is_(True)).order_by(Challenge.title, Challenge.id))
        .scalars()
        .all()
    )
    if not challenges:
        counters["warnings"].append(  # type: ignore[union-attr]
            "no active challenges found (seed.py seeds challenges only when an admin user exists)"
        )
    question_counts: dict[UUID, int] = {
        quiz.id: (db.execute(select(func.count(Question.id)).where(Question.assessment_id == quiz.id)).scalar() or 0)
        for quiz in quizzes
    }

    for u_idx, (email, _role, _full_name) in enumerate(DEMO_USERS):
        user = users_by_email.get(email)
        if user is None:
            continue  # warning already recorded by the caller

        schedule = ATTEMPT_SCHEDULES[u_idx % len(ATTEMPT_SCHEDULES)]
        for a_idx, (days_ago, fraction) in enumerate(schedule):
            assessment = quizzes[(u_idx + a_idx) % len(quizzes)]
            total = question_counts.get(assessment.id, 0)
            if total <= 0:
                counters["warnings"].append(  # type: ignore[union-attr]
                    f"quiz '{assessment.title}' has no questions — demo attempt skipped"
                )
                continue
            submitted_at = _nairobi_utc(today - timedelta(days=days_ago), 16, 20)
            already = db.execute(
                select(AssessmentAttempt.id).where(
                    AssessmentAttempt.user_id == user.id,
                    AssessmentAttempt.assessment_id == assessment.id,
                    AssessmentAttempt.submitted_at == submitted_at,
                )
            ).scalar_one_or_none()
            if already is not None:
                continue
            correct = int(round(total * fraction))
            score_pct = round(100.0 * correct / total, 2)
            db.add(
                AssessmentAttempt(
                    user_id=user.id,
                    assessment_id=assessment.id,
                    score_pct=score_pct,
                    correct_count=correct,
                    total_questions=total,
                    passed=score_pct >= assessment.pass_threshold_pct,
                    answers_json={"demo_seed": True},
                    submitted_at=submitted_at,
                )
            )
            counters["attempts_inserted"] += 1  # type: ignore[operator]

        for l_idx in range(LESSONS_COMPLETED_PER_USER[u_idx % len(LESSONS_COMPLETED_PER_USER)]):
            if l_idx >= len(lessons):
                break
            lesson = lessons[l_idx]
            already = db.execute(
                select(UserLessonProgress.id).where(
                    UserLessonProgress.user_id == user.id,
                    UserLessonProgress.lesson_id == lesson.id,
                )
            ).scalar_one_or_none()
            if already is not None:
                continue
            db.add(
                UserLessonProgress(
                    user_id=user.id,
                    lesson_id=lesson.id,
                    completed=True,
                    completed_at=_nairobi_utc(today - timedelta(days=9 - l_idx), 18, 45),
                )
            )
            counters["lesson_progress_inserted"] += 1  # type: ignore[operator]

        if challenges:
            challenge = challenges[u_idx % len(challenges)]
            already = db.execute(
                select(ChallengeSubmission.id).where(
                    ChallengeSubmission.user_id == user.id,
                    ChallengeSubmission.challenge_id == challenge.id,
                )
            ).scalar_one_or_none()
            if already is None:
                db.add(
                    ChallengeSubmission(
                        challenge_id=challenge.id,
                        user_id=user.id,
                        summary_note=DEMO_SUBMISSION_NOTES.get(
                            challenge.domain, DEMO_SUBMISSION_NOTES["waste"]
                        ),
                        verification_status="self_reported",
                        created_at=_nairobi_utc(today - timedelta(days=4 + u_idx), 11, 30),
                    )
                )
                counters["challenge_submissions_inserted"] += 1  # type: ignore[operator]


def seed_demo_data(
    db: Session,
    settings: Settings,
    *,
    today: date | None = None,
    persist: bool = True,
) -> dict[str, object]:
    """Generate the labeled demo dataset. Idempotent; single commit (like seed.py).

    Raises RuntimeError (before ANY write) when app_env is production or
    demo_mode is false. ``persist=False`` computes and counts everything but
    writes nothing (dry run).
    """
    if settings.app_env == "production":
        raise RuntimeError("Refusing to generate demo data: APP_ENV is 'production'.")
    if not settings.demo_mode:
        raise RuntimeError(
            "Refusing to generate demo data: DEMO_MODE is false. This script inserts "
            "synthetic_demo rows and may only run with DEMO_MODE=true (development/demo)."
        )
    today = today or date.today()

    counters: dict[str, object] = {
        "meters_created": 0,
        "readings_inserted": 0,
        "anomalies_inserted": 0,
        "anomalies_skipped_existing": 0,
        "waste_collections_inserted": 0,
        "waste_recoveries_inserted": 0,
        "attempts_inserted": 0,
        "lesson_progress_inserted": 0,
        "challenge_submissions_inserted": 0,
        "meters_skipped_existing_history": 0,
        "warnings": [],
    }
    warnings: list[str] = counters["warnings"]  # type: ignore[assignment]

    institution = db.execute(
        select(Institution).order_by(Institution.created_at, Institution.id).limit(1)
    ).scalar_one_or_none()
    if institution is None:
        raise RuntimeError("No institution found — run seed.py first.")

    buildings = (
        db.execute(select(Building).where(Building.institution_id == institution.id).order_by(Building.code))
        .scalars()
        .all()
    )
    buildings_by_code = {b.code: b for b in buildings}

    emails = [email for email, _role, _full_name in DEMO_USERS]
    found = (
        db.execute(select(User).where(func.lower(User.email).in_(emails))).scalars().all()
    )
    users_by_email = {u.email.lower(): u for u in found}
    for email in emails:
        if email not in users_by_email:
            warnings.append(
                f"demo user missing: {email} — run scripts/create_test_users.py first "
                "(their learning/challenge data is skipped)"
            )

    facilities_user = users_by_email.get(DEMO_USERS[3][0])
    waste_user = users_by_email.get(DEMO_USERS[4][0])
    fallback_user = db.execute(
        select(User).where(User.is_active.is_(True)).order_by(User.created_at, User.id).limit(1)
    ).scalar_one_or_none()
    meter_actor = facilities_user or fallback_user
    waste_actor = waste_user or fallback_user

    if meter_actor is None or waste_actor is None:
        warnings.append("no user exists at all — meter readings and waste logs skipped")
    else:
        if facilities_user is None:
            warnings.append(
                f"meter readings recorded_by falls back to first active user "
                f"({meter_actor.email}) because demo.facilities@ecolearn.test is missing"
            )
        if waste_user is None:
            warnings.append(
                f"waste logs recorded_by falls back to first active user "
                f"({waste_actor.email}) because demo.waste@ecolearn.test is missing"
            )
        _seed_meters_and_readings(db, counters, buildings_by_code, meter_actor, today)
        _seed_waste(db, counters, buildings, waste_actor, today)
    _seed_education(db, counters, users_by_email, today)

    if persist:
        db.commit()
    else:
        db.rollback()
    return counters


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Generate the idempotent, clearly-labeled EcoLearn AI demo dataset."
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Compute and count the demo rows but write nothing.",
    )
    args = parser.parse_args(argv)

    settings = _load_settings()
    try:
        # The gate settings and the DB connection MUST resolve from the same
        # .env, so the engine is built from these settings explicitly (the
        # CWD-dependent get_session_factory() could point somewhere else).
        from sqlalchemy.orm import sessionmaker

        engine = get_engine(settings.database_url)
        session_factory = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
        with session_factory() as db:
            counters = seed_demo_data(db, settings, persist=not args.dry_run)
    except RuntimeError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2

    mode = "DRY RUN — nothing written; would insert" if args.dry_run else "completed (idempotent); inserted"
    print(f"Demo data generation {mode}:", counters)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
