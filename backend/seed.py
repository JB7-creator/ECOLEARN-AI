"""Strictly idempotent EcoLearn AI seed script.

Usage (from backend/):
    python seed.py

Safety rules:
- Running multiple times creates ZERO duplicate rows.
- Starter emission factors are explicitly tagged 'pending_primary_pdf_check' until
  the team downloads and verifies the primary EPRA / DEFRA / IPCC PDFs.
"""

from __future__ import annotations

from decimal import Decimal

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


def seed_database(db: Session, *, admin_email: str | None = None, admin_auth_subject: str = "bootstrap-admin") -> dict[str, int]:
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


if __name__ == "__main__":
    main()
