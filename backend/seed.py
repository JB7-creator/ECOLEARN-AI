"""Strictly idempotent EcoLearn AI seed script.

Usage (from backend/):
    python seed.py

Safety rules:
- Running multiple times creates ZERO duplicate rows.
- Starter emission factors are explicitly tagged 'pending_primary_pdf_check' until
  the team downloads and verifies the primary EPRA / DEFRA / IPCC PDFs.
- Curriculum JSON files (seed_data/curriculum/**) seed lessons, translations, and
  assessments fail-soft: an invalid or WIP file is reported and skipped, never a
  crash. SHOWCASE_UNAPPROVED deliberately leaves ONE seeded translation
  (e-waste-responsibly / sw) unapproved so the per-language approval gating
  (students get the approved master fallback; admins see the preview) can be
  demonstrated end to end without touching authoring content. Its "en" twin is
  approved normally.
- Green challenges are matched by exact title (never duplicated) and carry
  evidence-based submission requirements written into the description — the
  platform's locked verification flow means submitters can NEVER verify their
  own submission, so every challenge demands documentation staff can check.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_session_factory
from app.core.models import (
    Assessment,
    Badge,
    Building,
    Department,
    EmissionFactor,
    Institution,
    Lesson,
    Question,
    QuestionOption,
    Topic,
    User,
    WasteDisposalRule,
)
from app.modules.challenges.models import Challenge
from app.modules.education.models import LessonTranslation
from app.modules.education.schemas import CurriculumLessonFile

CURRICULUM_DIR = Path(__file__).resolve().parent / "seed_data" / "curriculum"

# Exactly one seeded-unapproved translation to demonstrate per-language gating.
SHOWCASE_UNAPPROVED: frozenset[tuple[str, str]] = frozenset({("e-waste-responsibly", "sw")})

DEPARTMENTS = [
    ("CIT", "Computing and Information Technology"),
    ("SCI", "Pure and Applied Sciences"),
    ("OPS", "Campus Operations and Facilities"),
]

BUILDINGS = [
    ("ADMIN", "Administration Block", "OPS"),
    ("LAB_CIT", "Computing & Innovation Block", "CIT"),
    ("HOSTEL_A", "Student Residence Block A", "OPS"),
]

TOPICS = [
    ("climate-change", "Climate Change & Mitigation", "Greenhouse gases, global warming, and campus decarbonization.", ["SDG 13"]),
    ("biodiversity", "Biodiversity & Ecosystems", "Protecting Kenyan habitats, native flora, and urban green spaces.", ["SDG 15"]),
    ("renewable-energy", "Renewable Energy", "Solar, geothermal, wind, and Kenya's clean electricity grid mix.", ["SDG 7"]),
    ("food-security", "Sustainable Food Security", "Food waste reduction, low-carbon diets, and resilient agriculture.", ["SDG 2", "SDG 12"]),
    ("water-conservation", "Water Conservation", "Leak investigation, harvesting, and efficient campus water use.", ["SDG 6"]),
    ("waste-management", "Waste Management & Circularity", "Segregation, recycling realities, e-waste handling, and recovery proof.", ["SDG 11", "SDG 12"]),
    ("responsible-consumption", "Responsible Consumption", "Lifecycle thinking, reuse, and procurement choices.", ["SDG 12"]),
]

STARTER_LESSONS = [
    (
        "waste-management",
        "waste-segregation-basics",
        "Source Segregation: Why Classification Is Not Recycling",
        (
            "Proper source segregation separates plastic, paper, cardboard, metal, glass, "
            "organic waste, and e-waste before contamination occurs. Critically, classifying "
            "an item as recyclable only guides sorting — actual recovery happens only when "
            "collected materials reach an authorized recycler with verifiable weight and receipt records."
        ),
        "UNEP Waste Management Guidelines / EcoLearn AI Curriculum Baseline (verify exact edition)",
    ),
    (
        "water-conservation",
        "water-anomaly-investigation",
        "Understanding Water Meter Anomalies",
        (
            "A sudden spike in daily water consumption is an indicator for physical investigation, "
            "not automatic proof of a pipe leak. Facilities teams should check for open taps, "
            "irrigation schedules, tank refills, cleaning days, or meter reading typos before confirming an issue."
        ),
        "UN-Water Efficiency Guidance / EcoLearn AI Curriculum Baseline (verify exact edition)",
    ),
    (
        "renewable-energy",
        "kenya-grid-context",
        "Renewable Electricity in Kenya",
        (
            "Kenya's electricity grid features a high share of renewable generation including "
            "geothermal, hydro, wind, and solar power. Carbon footprint calculations must always "
            "cite the specific year, methodology (location-based vs. marginal), and official EPRA source."
        ),
        "Kenya EPRA Energy & Petroleum Statistics Report (primary PDF citation pending verification)",
    ),
]

WASTE_RULES = [
    ("plastic", "Plastic", "Blue Bin — Clean Plastics", "blue", "Empty, rinse, and flatten PET bottles/containers. Remove food residue before disposal.", "Authorized plastics recycler", True, False),
    ("paper", "Paper", "Green Bin — Clean Paper", "green", "Keep paper dry and free from oil or food stains. Do not mix laminated sheets.", "Paper recovery partner", True, False),
    ("cardboard", "Cardboard", "Green Bin — Flattened Cardboard", "green", "Flatten dry boxes and remove heavy tape where practical.", "Cardboard recycler", True, False),
    ("metal", "Metal", "Yellow Bin — Metals & Cans", "yellow", "Empty beverage cans and clean tins. Avoid sharp exposed edges.", "Scrap metal recovery", True, False),
    ("glass", "Glass", "Clear/White Bin — Glass", "white", "Handle intact bottles carefully. Wrap broken glass separately for staff pickup.", "Glass recycler", True, True),
    ("e_waste", "Electronic Waste", "Designated E-Waste Drop-Off", "amber", "Never place batteries, cables, phones, or circuit boards in general bins. Hand to facilities/IT.", "Licensed NEMA e-waste handler", True, True),
    ("general_waste", "General / Non-Recyclable", "Black Bin — General Waste", "slate", "Contaminated wrappers, tissues, and mixed residual items that cannot be cleanly recycled.", "Municipal collection", False, False),
]

# IMPORTANT: Marked 'pending_primary_pdf_check' until primary PDFs are archived!
STARTER_FACTORS = [
    ("electricity", "grid_ke", "Kenya Grid Electricity (Location-based placeholder)", "KE", Decimal("0.052000"), "kg CO2e/kWh", "2026.0-draft", "Kenya EPRA statistics summary — verify primary PDF before publication"),
    ("transport", "matatu_bus", "Public Bus / Matatu (per passenger-km)", "KE", Decimal("0.105000"), "kg CO2e/km", "2026.0-draft", "UK DESNZ/DEFRA Conversion Factors — verify exact table year"),
    ("transport", "petrol_car", "Petrol Car (average, per km)", "KE", Decimal("0.171000"), "kg CO2e/km", "2026.0-draft", "UK DESNZ/DEFRA Conversion Factors — verify exact table year"),
    ("transport", "boda_motorcycle", "Motorcycle / Boda (per km)", "KE", Decimal("0.113000"), "kg CO2e/km", "2026.0-draft", "UK DESNZ/DEFRA Conversion Factors — verify exact table year"),
    ("transport", "bicycle_walk", "Walking or Bicycle", "KE", Decimal("0.000000"), "kg CO2e/km", "2026.0-draft", "Zero direct tailpipe emissions"),
    ("waste", "landfill_mixed", "Mixed Waste Sent to Landfill", "KE", Decimal("0.467000"), "kg CO2e/kg", "2026.0-draft", "IPCC / DEFRA municipal waste baseline — verify exact table year"),
    ("waste", "diverted_recycled", "Clean Diverted / Recycled Fraction", "KE", Decimal("0.021000"), "kg CO2e/kg", "2026.0-draft", "Sorting & transport handling estimate — verify exact table year"),
    ("diet", "plant_forward", "Plant-Forward Daily Diet", "KE", Decimal("2.100000"), "kg CO2e/day", "2026.0-draft", "Reference dietary footprint estimate — verify primary literature"),
    ("diet", "mixed_omnivore", "Mixed Omnivore Daily Diet", "KE", Decimal("4.500000"), "kg CO2e/day", "2026.0-draft", "Reference dietary footprint estimate — verify primary literature"),
    ("diet", "high_red_meat", "High Red-Meat Daily Diet", "KE", Decimal("7.200000"), "kg CO2e/day", "2026.0-draft", "Reference dietary footprint estimate — verify primary literature"),
]

BADGES = [
    ("first_verified", "Verified Action Starter", "Earned your first staff-verified sustainability challenge reward.", 1),
    ("eco_champion", "EcoLearn Champion", "Reached 100 verified sustainability points.", 100),
    ("campus_steward", "Campus Steward", "Reached 250 verified sustainability points.", 250),
]

# Green challenges (Module 5). Matched idempotently by EXACT title. Every
# description grounds the action in the verified curriculum and ends with an
# explicit "Evidence required:" sentence — submissions start as self_reported
# and only staff can verify (universal no-self-verify), so each challenge asks
# for documentation (photo / receipt / log / proposal) a verifier can check.
# Verifier roles are limited to roles that can actually reach the verification
# queue (admin additionally passes via the domain-verifier override).
CHALLENGES = [
    (
        "E-Waste Drawer Sweep: Count, Classify, Deliver",
        (
            "Sweep one room, office or laboratory for idle or dead electronics, count them, and classify each "
            "device using NEMA's Table 4.1 e-waste categories (Category 3, IT and telecommunications, covers PCs, "
            "phones and calculators). Deliver at least one device to a manufacturer take-back scheme, buy-back "
            "centre, or e-waste collection point such as the WEEE Centre. Evidence required: a photo of the counted "
            "devices with their Table 4.1 classification, plus delivery confirmation (collection-point receipt, "
            "photo at handover, or take-back reference)."
        ),
        "waste",
        60,
        ["waste_staff", "educator"],
    ),
    (
        "Two-Stream Segregation Station: One Week",
        (
            "Set up a two-stream or three-stream waste station (for example general plus recyclables, or plus "
            "organics) for one classroom, laboratory or hostel corridor using the campus colour-coded bins, "
            "honouring the SWMA 2022 s.20 duty to segregate waste at source. Keep it running for seven consecutive "
            "days and record which stream gets contaminated and by what. Evidence required: day-1 and day-7 photos "
            "of the same station plus a short contamination note describing what you found."
        ),
        "waste",
        50,
        ["waste_staff", "educator"],
    ),
    (
        "Water Anomaly Detective: Three Meter Readings",
        (
            "Read the same campus water meter at roughly the same time on three consecutive days and log all three "
            "readings. If any day shows a spike, investigate it physically - open taps, irrigation schedules, tank "
            "refills, cleaning days or a reading typo - remembering that a spike is an indication for "
            "investigation, not a confirmed fault. Evidence required: the three logged readings plus a short "
            "investigation note stating what you checked and what the anomaly turned out to be, or why no anomaly "
            "was present."
        ),
        "resources",
        40,
        ["facilities_staff", "educator"],
    ),
    (
        "Energy Peak Hunt: Find the Evening Peak Window",
        (
            "Using the building's electricity meter readings, sub-meter logs, or documented facilities board data, "
            "identify the two-hour evening window when the building's load is highest, then propose one realistic "
            "load-shifting or switch-off action for that window - measure, compare, then fix the biggest loads "
            "first. Evidence required: the readings or data extracts you relied on plus a short written proposal; "
            "if meter data is unavailable, say so explicitly and base the window on documented observations."
        ),
        "resources",
        40,
        ["facilities_staff", "educator"],
    ),
    (
        "Food Waste Weigh-In: Three Days, One Action",
        (
            "Weigh the canteen's kitchen or plate waste on three separate days and compute a rough share of "
            "prepared food that ends up wasted - measurement came first in the national food-waste cuts reported "
            "by UNEP 2024. Propose one prevention action the canteen or student body could realistically run, and "
            "share the result as a short campaign post. Evidence required: the three-day weights log plus your "
            "rough wasted-share calculation and the prevention proposal."
        ),
        "campaign",
        45,
        ["educator", "facilities_staff"],
    ),
]


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def seed_curriculum(db: Session) -> dict[str, int | list[dict[str, str]]]:
    """Seed lessons/translations/assessments from seed_data/curriculum (fail-soft, idempotent).

    Rules (never break `seed_database`, never destroy educator work):
    - Invalid/WIP JSON files are recorded in ``invalid_files`` and skipped.
    - A missing master lesson row is inserted (approved, EN translation as source text);
      an EXISTING master row is left COMPLETELY UNTOUCHED — flagship upgrades only add
      translations.
    - An approved translation is NEVER overwritten (educator-edited content wins).
    - An unapproved translation is refreshed from the file when its content differs
      (version bump), so authoring updates reach the review queue.
    - Assessments are inserted once per (topic, quiz title) with 3 server-graded questions.

    NEVER commits — runs inside the caller's transaction (single-commit discipline).
    """
    counters: dict[str, int | list[dict[str, str]]] = {
        "lessons_inserted": 0,
        "translations_inserted": 0,
        "translations_skipped_approved": 0,
        "translations_updated": 0,
        "assessments_inserted": 0,
        "invalid_files": 0,
        "invalid_files_details": [],
    }
    if not CURRICULUM_DIR.is_dir():
        return counters

    def record_invalid(file_name: str, error: str) -> None:
        details: list[dict[str, str]] = counters["invalid_files_details"]  # type: ignore[assignment]
        details.append({"file": file_name, "error": error})
        counters["invalid_files"] = len(details)  # type: ignore[assignment]

    for path in sorted(CURRICULUM_DIR.glob("*/*.json")):
        try:
            data = json.loads(path.read_text(encoding="utf-8-sig"))
            lesson_file = CurriculumLessonFile.model_validate(data)
        except (OSError, ValueError, ValidationError) as exc:
            # Fail-soft: authoring WIP must never break seeding.
            record_invalid(path.name, f"{type(exc).__name__}: {exc}")
            continue

        topic = db.execute(select(Topic).where(Topic.slug == lesson_file.topic_slug)).scalar_one_or_none()
        if topic is None:
            record_invalid(path.name, f"Unknown topic slug '{lesson_file.topic_slug}'.")
            continue

        en = lesson_file.translations["en"]

        # ---- Master lesson row: insert only if missing; never touch existing rows.
        lesson = db.execute(select(Lesson).where(Lesson.slug == lesson_file.lesson_slug)).scalar_one_or_none()
        if lesson is None:
            lesson = Lesson(
                topic_id=topic.id,
                slug=lesson_file.lesson_slug,
                title=en.title,
                body_markdown=en.body_markdown,
                source_ref=en.source_citation,
                is_approved=True,
                estimated_minutes=lesson_file.estimated_minutes,
            )
            db.add(lesson)
            db.flush()
            counters["lessons_inserted"] += 1  # type: ignore[assignment]

        # ---- Per-language translations.
        for lang_code in ("en", "sw"):
            content = lesson_file.translations[lang_code]
            approved = (lesson_file.lesson_slug, lang_code) not in SHOWCASE_UNAPPROVED
            content_blocks = [block.model_dump() for block in content.content_blocks]
            existing = db.execute(
                select(LessonTranslation).where(
                    LessonTranslation.lesson_id == lesson.id,
                    LessonTranslation.language_code == lang_code,
                )
            ).scalar_one_or_none()
            if existing is None:
                db.add(
                    LessonTranslation(
                        lesson_id=lesson.id,
                        language_code=lang_code,
                        title=content.title,
                        body_markdown=content.body_markdown,
                        learning_objective=content.learning_objective,
                        content_blocks=content_blocks,
                        blocks_version=1,
                        source_url=content.source_url,
                        source_citation=content.source_citation,
                        is_approved=approved,
                        approved_at=_utcnow() if approved else None,
                        version=1,
                    )
                )
                counters["translations_inserted"] += 1  # type: ignore[assignment]
            elif existing.is_approved:
                # NEVER overwrite educator-edited or approved content.
                counters["translations_skipped_approved"] += 1  # type: ignore[assignment]
            elif (
                existing.title != content.title
                or existing.body_markdown != content.body_markdown
                or existing.learning_objective != content.learning_objective
                or (existing.content_blocks or []) != content_blocks
                or existing.source_url != content.source_url
                or existing.source_citation != content.source_citation
            ):
                existing.title = content.title
                existing.body_markdown = content.body_markdown
                existing.learning_objective = content.learning_objective
                existing.content_blocks = content_blocks
                existing.source_url = content.source_url
                existing.source_citation = content.source_citation
                existing.version += 1
                existing.updated_at = _utcnow()
                counters["translations_updated"] += 1  # type: ignore[assignment]

        # ---- Server-graded assessment (once per topic + quiz title).
        quiz_title = f"Lesson Quiz: {en.title}"
        assessment = db.execute(
            select(Assessment).where(
                Assessment.topic_id == topic.id,
                Assessment.title == quiz_title,
                Assessment.assessment_kind == "quiz",
            )
        ).scalar_one_or_none()
        if assessment is None:
            assessment = Assessment(
                topic_id=topic.id,
                title=quiz_title,
                assessment_kind="quiz",
                pass_threshold_pct=70.0,
            )
            db.add(assessment)
            db.flush()
            for sort_order, question in enumerate(en.assessment_questions, start=1):
                question_row = Question(
                    assessment_id=assessment.id,
                    prompt=question.prompt,
                    explanation=question.explanation,
                    sort_order=sort_order,
                )
                db.add(question_row)
                db.flush()
                for option in question.options:
                    db.add(
                        QuestionOption(
                            question_id=question_row.id,
                            label=option.label,
                            is_correct=option.is_correct,
                        )
                    )
            counters["assessments_inserted"] += 1  # type: ignore[assignment]

    return counters


def seed_database(
    db: Session, *, admin_email: str | None = None, admin_auth_subject: str = "bootstrap-admin"
) -> dict[str, int | list[dict[str, str]]]:
    """Idempotently seed baseline reference data and return counts of newly inserted rows."""
    inserted = {
        "institutions": 0,
        "departments": 0,
        "buildings": 0,
        "users": 0,
        "topics": 0,
        "lessons": 0,
        "assessments": 0,
        "waste_rules": 0,
        "emission_factors": 0,
        "badges": 0,
        "challenges_inserted": 0,
    }

    inst = db.execute(select(Institution).where(Institution.code == "MNUC")).scalar_one_or_none()
    if inst is None:
        inst = Institution(
            name="Mama Ngina University College",
            code="MNUC",
            country_code="KE",
            timezone="Africa/Nairobi",
        )
        db.add(inst)
        db.flush()
        inserted["institutions"] += 1

    dept_map: dict[str, Department] = {}
    for code, name in DEPARTMENTS:
        dept = db.execute(
            select(Department).where(Department.institution_id == inst.id, Department.code == code)
        ).scalar_one_or_none()
        if dept is None:
            dept = Department(institution_id=inst.id, code=code, name=name)
            db.add(dept)
            db.flush()
            inserted["departments"] += 1
        dept_map[code] = dept

    for code, name, dept_code in BUILDINGS:
        bldg = db.execute(
            select(Building).where(Building.institution_id == inst.id, Building.code == code)
        ).scalar_one_or_none()
        if bldg is None:
            db.add(Building(institution_id=inst.id, code=code, name=name, department_id=dept_map[dept_code].id))
            inserted["buildings"] += 1

    if admin_email:
        existing_admin = db.execute(
            select(User).where(User.email == admin_email.lower())
        ).scalar_one_or_none()
        if existing_admin is None:
            db.add(
                User(
                    institution_id=inst.id,
                    auth_provider="supabase",
                    auth_subject=admin_auth_subject,
                    email=admin_email.lower(),
                    full_name="Bootstrap Admin",
                    role="admin",
                    is_active=True,
                )
            )
            inserted["users"] += 1

    topic_map: dict[str, Topic] = {}
    for slug, title, desc, sdgs in TOPICS:
        topic = db.execute(select(Topic).where(Topic.slug == slug)).scalar_one_or_none()
        if topic is None:
            topic = Topic(slug=slug, title=title, description=desc, sdg_tags=sdgs)
            db.add(topic)
            db.flush()
            inserted["topics"] += 1
        topic_map[slug] = topic

    for topic_slug, slug, title, body, ref in STARTER_LESSONS:
        lesson = db.execute(select(Lesson).where(Lesson.slug == slug)).scalar_one_or_none()
        if lesson is None:
            db.add(
                Lesson(
                    topic_id=topic_map[topic_slug].id,
                    slug=slug,
                    title=title,
                    body_markdown=body,
                    source_ref=ref,
                    is_approved=True,
                )
            )
            inserted["lessons"] += 1

    # Seed one starter quiz under waste-management
    waste_topic = topic_map["waste-management"]
    quiz = db.execute(
        select(Assessment).where(
            Assessment.topic_id == waste_topic.id,
            Assessment.title == "Waste Segregation & Honesty Check",
        )
    ).scalar_one_or_none()
    if quiz is None:
        quiz = Assessment(
            topic_id=waste_topic.id,
            title="Waste Segregation & Honesty Check",
            assessment_kind="quiz",
            pass_threshold_pct=70.0,
        )
        db.add(quiz)
        db.flush()
        q1 = Question(
            assessment_id=quiz.id,
            prompt="When can a waste item legitimately be counted as recycled/recovered in EcoLearn AI?",
            explanation="Classification only guides sorting; recovery requires authorized evidence.",
            sort_order=1,
        )
        db.add(q1)
        db.flush()
        db.add_all([
            QuestionOption(question_id=q1.id, label="As soon as the AI classifies a photo as recyclable", is_correct=False),
            QuestionOption(question_id=q1.id, label="Only after authorized staff log recovery with verifiable evidence", is_correct=True),
            QuestionOption(question_id=q1.id, label="Whenever a student self-reports dropping it in a bin", is_correct=False),
        ])
        inserted["assessments"] += 1

    # Curriculum lessons/translations/assessments (same transaction, single commit).
    curriculum_counts = seed_curriculum(db)
    inserted.update(curriculum_counts)

    for key, display, bin_lbl, color, instr, collector, recyclable, special in WASTE_RULES:
        rule = db.execute(
            select(WasteDisposalRule).where(WasteDisposalRule.category_key == key)
        ).scalar_one_or_none()
        if rule is None:
            db.add(
                WasteDisposalRule(
                    category_key=key,
                    display_name=display,
                    bin_label=bin_lbl,
                    bin_color_hint=color,
                    instructions=instr,
                    collector_note=collector,
                    recyclable=recyclable,
                    requires_special_handling=special,
                )
            )
            inserted["waste_rules"] += 1

    for cat, key, label, region, val, unit, ver, cit in STARTER_FACTORS:
        ef = db.execute(
            select(EmissionFactor).where(
                EmissionFactor.category == cat,
                EmissionFactor.factor_key == key,
                EmissionFactor.factor_version == ver,
            )
        ).scalar_one_or_none()
        if ef is None:
            db.add(
                EmissionFactor(
                    category=cat,
                    factor_key=key,
                    label=label,
                    region=region,
                    value=val,
                    unit=unit,
                    factor_version=ver,
                    source_citation=cit,
                    verification_status="pending_primary_pdf_check",
                )
            )
            inserted["emission_factors"] += 1

    for code, title, desc, min_pts in BADGES:
        badge = db.execute(select(Badge).where(Badge.code == code)).scalar_one_or_none()
        if badge is None:
            db.add(Badge(code=code, title=title, description=desc, min_verified_points=min_pts))
            inserted["badges"] += 1

    # Green challenges: idempotent by exact title. Challenge.created_by is NOT
    # NULL, so seeding is skipped (fail-soft, counter stays 0) when no creator
    # exists. The bootstrap admin is preferred; otherwise the first admin row.
    creator: User | None = None
    if admin_email:
        creator = db.execute(
            select(User).where(User.email == admin_email.lower())
        ).scalar_one_or_none()
    if creator is None:
        creator = db.execute(
            select(User).where(User.role == "admin").order_by(User.created_at).limit(1)
        ).scalar_one_or_none()
    if creator is not None:
        for title, description, domain, points, verifier_roles in CHALLENGES:
            challenge = db.execute(
                select(Challenge).where(Challenge.title == title)
            ).scalar_one_or_none()
            if challenge is None:
                db.add(
                    Challenge(
                        title=title,
                        description=description,
                        domain=domain,
                        points_reward=points,
                        allowed_verifier_roles=verifier_roles,
                        is_active=True,
                        created_by=creator.id,
                    )
                )
                inserted["challenges_inserted"] += 1

    db.commit()
    return inserted


def main() -> None:
    settings = get_settings()
    if settings.app_env not in {"development", "test"} and "CHANGE_ME" in settings.first_admin_password:
        raise RuntimeError("Refusing to seed outside development/test with CHANGE_ME admin password.")
    session_factory = get_session_factory()
    with session_factory() as db:
        counts = seed_database(db, admin_email=settings.first_admin_email)
        print("Seed completed (idempotent):", counts)
        invalid = counts.get("invalid_files_details") or []
        for item in invalid:
            print(f"Invalid curriculum file skipped: {item['file']} — {item['error']}")


if __name__ == "__main__":
    main()
