"""Generate docs/supabase/ai_layer_setup.sql — the AI-layer Supabase SQL deliverable.

Generates, WITHOUT touching any database:
  1. Preflight checks (prior schema + auth.uid() availability).
  2. CREATE TABLE IF NOT EXISTS for the six AI-layer tables, compiled directly from
     SQLAlchemy 2.0 metadata (zero drift from Alembic 0002_ai_layer_tables and
     0003_education_ai_tables) + every index, including the GIN full-text index.
  3. Row Level Security: enable + deny-by-default with scoped policies only.
  4. Alembic revision stamp (so `alembic upgrade head` stays a no-op after this file).
  5. Idempotent curriculum seeds (topics -> lessons -> lesson_translations) generated
     from the committed JSON files in backend/seed_data/curriculum/** so content can
     never drift from backend/seed.py. Assessments/quizzes intentionally stay
     seed.py-only (see the SQL header).
  6. A commented, never-auto-run rollback section.

Determinism: every generated UUID comes from uuid5() over stable slugs and the file
contains no timestamps, so re-running this script reproduces the committed SQL
byte-identically. Verify with:

    python scripts/generate_ai_layer_sql.py --check

Usage:
    python scripts/generate_ai_layer_sql.py            # write docs/supabase/ai_layer_setup.sql
    python scripts/generate_ai_layer_sql.py --check    # exit 1 if the file would change
"""

from __future__ import annotations

import argparse
import json
import sys
import uuid
from pathlib import Path

from sqlalchemy.schema import CreateIndex, CreateTable
from sqlalchemy.dialects import postgresql

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.core.models import Base  # noqa: E402

OUT_PATH = ROOT / "docs" / "supabase" / "ai_layer_setup.sql"
CURRICULUM_DIR = ROOT / "backend" / "seed_data" / "curriculum"

# The six AI-layer tables (Alembic 0002 + 0003). Baseline tables are NEVER emitted.
AI_LAYER_TABLES = (
    "ai_usage_events",
    "ai_daily_usage",
    "ai_cache_entries",
    "ai_recommendations",
    "lesson_translations",
    "lesson_drafts",
)

# Alembic revisions this file makes equivalent to `alembic upgrade head`.
HEAD_REVISION = "0003_education_ai_tables"
PRIOR_REVISIONS = ("0001_initial_baseline", "0002_ai_layer_tables")

# ---------------------------------------------------------------------------

# Keep in sync with backend/seed.py TOPICS (idempotent insert-if-absent by slug;
# rows created by supabase_bootstrap.sql win and are never modified).
TOPIC_SEED = [
    ("biodiversity", "Biodiversity & Ecosystems", "Protecting Kenyan habitats, native flora, and urban green spaces.", ["SDG 15"]),
    ("climate-change", "Climate Change & Mitigation", "Greenhouse gases, global warming, and campus decarbonization.", ["SDG 13"]),
    ("food-security", "Sustainable Food Security", "Food waste reduction, low-carbon diets, and resilient agriculture.", ["SDG 2", "SDG 12"]),
    ("renewable-energy", "Renewable Energy", "Solar, geothermal, wind, and Kenya's clean electricity grid mix.", ["SDG 7"]),
    ("responsible-consumption", "Responsible Consumption", "Lifecycle thinking, reuse, and procurement choices.", ["SDG 12"]),
    ("waste-management", "Waste Management & Circularity", "Segregation, recycling realities, e-waste handling, and recovery proof.", ["SDG 11", "SDG 12"]),
    ("water-conservation", "Water Conservation", "Leak investigation, harvesting, and efficient campus water use.", ["SDG 6"]),
]

# Keep in sync with backend/seed.py SHOWCASE_UNAPPROVED: exactly one seeded
# translation stays unapproved so per-language approval gating can be demonstrated.
SHOWCASE_UNAPPROVED: frozenset[tuple[str, str]] = frozenset({("e-waste-responsibly", "sw")})

# Deterministic UUID namespace (uuid5 -> stable ids across regenerations).
SEED_NAMESPACE = uuid.uuid5(uuid.NAMESPACE_URL, "https://ecolearn-mnuc.tech/ai-layer-seed")


def seed_id(kind: str, *parts: str) -> str:
    return str(uuid.uuid5(SEED_NAMESPACE, kind + ":" + "/".join(parts)))


def sql_str(val: str) -> str:
    """Escape a Python string as a PostgreSQL single-quoted literal."""
    return "'" + val.replace("'", "''") + "'"


def sql_json(val: object) -> str:
    """Serialize as deterministic JSON and quote it as a ::json literal."""
    text = json.dumps(val, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    return sql_str(text) + "::json"


# ---------------------------------------------------------------------------
# Curriculum JSON loading (strict: the committed SQL must match valid content)
# ---------------------------------------------------------------------------

def load_curriculum() -> list[dict]:
    """Load + minimally validate every curriculum file. Abort (never fail-soft) so
    the generated SQL can never silently diverge from backend/seed.py input."""
    files = sorted(CURRICULUM_DIR.glob("*/*.json"))
    if not files:
        raise SystemExit(f"No curriculum JSON files found under {CURRICULUM_DIR}")
    lessons: list[dict] = []
    seen_slugs: set[str] = set()
    for path in files:
        try:
            data = json.loads(path.read_text(encoding="utf-8-sig"))
        except ValueError as exc:
            raise SystemExit(f"INVALID curriculum JSON {path.relative_to(ROOT)}: {exc}") from exc
        for key in ("lesson_slug", "topic_slug", "estimated_minutes", "translations"):
            if key not in data:
                raise SystemExit(f"INVALID curriculum file {path.name}: missing '{key}' "
                                 "(run backend/seed_data/curriculum/validate_curriculum.py)")
        slug, topic = data["lesson_slug"], data["topic_slug"]
        if slug in seen_slugs:
            raise SystemExit(f"Duplicate lesson_slug '{slug}' in {path.name}")
        seen_slugs.add(slug)
        translations = data["translations"]
        for lang in ("en", "sw"):
            if lang not in translations:
                raise SystemExit(f"INVALID curriculum file {path.name}: missing translations.{lang}")
            content = translations[lang]
            for key in ("title", "body_markdown", "learning_objective", "source_url",
                        "source_citation", "content_blocks"):
                if key not in content:
                    raise SystemExit(f"INVALID curriculum file {path.name}: translations.{lang} missing '{key}'")
        # Column limits from lesson_translations / lessons (defense in depth).
        limits = {"title": 200, "learning_objective": 300, "source_url": 400, "source_citation": 400}
        for lang in ("en", "sw"):
            for key, limit in limits.items():
                if len(translations[lang][key]) > limit:
                    raise SystemExit(f"INVALID curriculum file {path.name}: translations.{lang}.{key} "
                                     f"exceeds {limit} chars (column limit)")
        lessons.append(data)
    return lessons


# ---------------------------------------------------------------------------
# Section generators
# ---------------------------------------------------------------------------

def generate_header(lessons: list[dict]) -> list[str]:
    n_translations = len(lessons) * 2
    return [
        "-- =========================================================================",
        "-- EcoLearn AI — AI Layer Setup (Supabase PostgreSQL 16+)",
        "-- =========================================================================",
        "-- Purpose:",
        "--   Creates the six AI-layer tables (Alembic 0002_ai_layer_tables +",
        "--   0003_education_ai_tables), every index (incl. the GIN full-text index on",
        "--   lesson_translations), Row Level Security with deny-by-default scoped",
        "--   policies, and idempotent curriculum seeds (7 topics, "
        + str(len(lessons)),
        "--   lessons, " + str(n_translations) + " translations).",
        "--",
        "-- Generated by: python scripts/generate_ai_layer_sql.py  (deterministic; no",
        "-- timestamps or random UUIDs — re-running reproduces this file byte-identically).",
        "-- DDL is compiled from SQLAlchemy metadata, so it mirrors the committed",
        "-- Alembic migrations and app/modules models exactly. NEVER executed by CI —",
        "-- a human pastes this into Supabase Dashboard -> SQL Editor.",
        "--",
        "-- Preflight (checked at runtime below):",
        "--   * Baseline schema present: public.users, public.topics, public.lessons,",
        "--     public.assessments (FK targets from supabase_bootstrap.sql or Alembic 0001).",
        "--   * No extra extensions required (tsvector/GIN + plpgsql are built in).",
        "--   * auth.uid() exists (Supabase Auth schema) — required by the RLS policies.",
        "--",
        "-- Recommended apply order:",
        "--   1. Paste this whole file into Supabase SQL Editor and run it.",
        "--   2. `alembic upgrade head` — this file stamps alembic_version to "
        + HEAD_REVISION,
        "--      (it creates the schema of revisions 0002 + 0003), so Alembic applies only",
        "--      revisions added AFTER this file (e.g. 0004) and never re-creates these tables.",
        "--      (Running Alembic FIRST also works: this file is fully idempotent and",
        "--      then only adds RLS/policies, which Alembic does not manage.)",
        "--   3. `python seed.py` from backend/ — loads users/institutions baseline data,",
        "--      per-lesson quizzes (assessments/questions/question_options), and keeps",
        "--      unapproved translations refreshed. This file deliberately does NOT",
        "--      insert assessments; seed.py owns them.",
        "--",
        "-- Safe to run multiple times (IF NOT EXISTS / ON CONFLICT DO NOTHING /",
        "-- DROP POLICY IF EXISTS + CREATE POLICY). Existing approved or educator-edited",
        "-- rows are never overwritten.",
        "",
    ]


def generate_preflight() -> list[str]:
    required = ("users", "topics", "lessons", "assessments")
    return [
        "-- --------------------------------------------------------------------------",
        "-- Section 1: Preflight checks (abort early with a clear message)",
        "-- --------------------------------------------------------------------------",
        "BEGIN;",
        "",
        "DO $$",
        "DECLARE",
        '    missing_tables text;',
        "BEGIN",
        "    -- 1a. Baseline tables the AI layer depends on (FK targets + seed lookups).",
        "    SELECT string_agg(t, ', ') INTO missing_tables",
        "    FROM unnest(ARRAY[" + ", ".join(sql_str(t) for t in required) + "]) AS t",
        "    WHERE to_regclass('public.' || t) IS NULL;",
        "    IF missing_tables IS NOT NULL THEN",
        "        RAISE EXCEPTION",
        "            'AI layer preflight failed: missing baseline table(s) %. Apply supabase_bootstrap.sql (or alembic upgrade to 0001) first.',",
        "            missing_tables;",
        "    END IF;",
        "    -- 1b. Supabase Auth helper used by the RLS policies in Section 3.",
        "    IF to_regprocedure('auth.uid()') IS NULL THEN",
        "        RAISE EXCEPTION",
        "            'AI layer preflight failed: auth.uid() not found. This file targets Supabase PostgreSQL; run it in Supabase SQL Editor.';",
        "    END IF;",
        "END",
        "$$;",
        "",
    ]


def generate_schema() -> list[str]:
    dialect = postgresql.dialect()
    lines: list[str] = [
        "-- --------------------------------------------------------------------------",
        "-- Section 2: AI-layer tables + indexes (mirrors Alembic 0002 + 0003 exactly)",
        "-- --------------------------------------------------------------------------",
    ]
    for table in Base.metadata.sorted_tables:
        if table.name not in AI_LAYER_TABLES:
            continue
        ddl = str(CreateTable(table, if_not_exists=True).compile(dialect=dialect)).strip()
        ddl = "\n".join(line.rstrip() for line in ddl.splitlines())
        lines.append(f"-- Table: {table.name}")
        lines.append(ddl + ";")
        for idx in sorted(table.indexes, key=lambda i: i.name or ""):
            idx_ddl = str(CreateIndex(idx, if_not_exists=True).compile(dialect=dialect)).strip()
            lines.append(idx_ddl + ";")
        lines.append("")
    # GIN full-text index (raw SQL in Alembic 0003, outside SQLAlchemy metadata).
    # 'simple' dictionary: Swahili has no stemmer in PostgreSQL FTS.
    lines.extend([
        "-- GIN full-text index for the Swahili-aware grounded assistant retrieval.",
        "CREATE INDEX IF NOT EXISTS ix_lesson_translations_fts_gin",
        "ON lesson_translations",
        "USING gin (to_tsvector('simple', title || body_markdown));",
        "",
        "-- Stamp the Alembic revision so `alembic upgrade head` stays in sync and is a",
        "-- no-op after this file (mirrors supabase_bootstrap.sql, but guarded: keeps the",
        "-- single-row invariant of alembic_version and never touches unknown revisions).",
        "CREATE TABLE IF NOT EXISTS alembic_version (version_num VARCHAR(32) NOT NULL PRIMARY KEY);",
        "DO $$",
        "DECLARE",
        "    v_current VARCHAR(32);",
        "BEGIN",
        "    SELECT version_num INTO v_current FROM alembic_version LIMIT 1;",
        "    IF v_current IS NULL THEN",
        f"        INSERT INTO alembic_version (version_num) VALUES ({sql_str(HEAD_REVISION)});",
        f"    ELSIF v_current IN ({', '.join(sql_str(r) for r in PRIOR_REVISIONS)}) THEN",
        f"        UPDATE alembic_version SET version_num = {sql_str(HEAD_REVISION)} WHERE version_num = v_current;",
        "    END IF;",
        "    -- Any other revision (newer or unknown) is left untouched on purpose.",
        "END",
        "$$;",
        "",
        "COMMIT;",
        "",
    ])
    return lines


def generate_rls() -> list[str]:
    """Enable RLS deny-by-default on all six tables and add ONLY scoped read policies.

    Write policy on purpose: the FastAPI service connection (Supabase `postgres` /
    `service_role`) bypasses RLS and remains the single authorization authority
    (plan decision D6). anon/authenticated get no write policies at all.
    """
    admin_check = "EXISTS (SELECT 1 FROM users u WHERE u.id = (select auth.uid()) AND u.role = 'admin')"
    mgmt_admin_check = (
        "EXISTS (SELECT 1 FROM users u WHERE u.id = (select auth.uid()) AND u.role IN ('management', 'admin'))"
    )
    tables = [
        ("ai_usage_events", [
            ("ai_usage_events_select_own",
             "Users read their own usage telemetry only.",
             "user_id = (select auth.uid())"),
            ("ai_usage_events_select_admin",
             "Admins read all usage telemetry for cost/provider diagnostics (plan D6/D7).",
             admin_check),
        ]),
        ("ai_daily_usage", [
            ("ai_daily_usage_select_own",
             "Users read their own daily quota counter only.",
             "user_id = (select auth.uid())"),
        ]),
        ("ai_cache_entries", []),  # No policies: server-side cache only; backend bypasses RLS.
        ("ai_recommendations", [
            ("ai_recommendations_select_management_admin",
             "Management + admins read AI recommendations; deciding stays backend-only.",
             mgmt_admin_check),
        ]),
        ("lesson_translations", [
            ("lesson_translations_select_approved",
             "Authenticated users read APPROVED translations only (per-language gating).",
             "is_approved"),
            ("lesson_translations_select_admin",
             "Admins additionally preview unapproved translations (studio review queue).",
             admin_check),
        ]),
        ("lesson_drafts", [
            ("lesson_drafts_select_own",
             "Educators read their own studio drafts;",
             "created_by = (select auth.uid())"),
            ("lesson_drafts_select_admin",
             "admins read all drafts for per-language approval.",
             admin_check),
        ]),
    ]
    lines: list[str] = [
        "-- --------------------------------------------------------------------------",
        "-- Section 3: Row Level Security — enable + deny-by-default + scoped reads",
        "-- --------------------------------------------------------------------------",
        "-- Deny-by-default: RLS is enabled with NO default-forcing policies; only the",
        "-- scoped SELECT policies below exist. INSERT/UPDATE/DELETE intentionally have",
        "-- no policies: all writes flow through the FastAPI backend (postgres/",
        "-- service_role bypass RLS — plan decision D6: backend remains the",
        "-- authorization authority; RLS is defense-in-depth for Supabase-side access).",
        "-- anon is granted nothing (no policy targets it). (select auth.uid()) is the",
        "-- Supabase-recommended initplan form for policy performance.",
        "",
        "BEGIN;",
        "",
    ]
    for table_name, policies in tables:
        lines.append(f"ALTER TABLE {table_name} ENABLE ROW LEVEL SECURITY;")
        if not policies:
            lines.append("-- No policies: reads/writes are backend-service-only by design.")
        for name, comment, using in policies:
            lines.append(f"DROP POLICY IF EXISTS {name} ON {table_name};")
            lines.append(f"CREATE POLICY {name} ON {table_name}")
            lines.append("    FOR SELECT TO authenticated")
            lines.append(f"    USING ({using});")
            lines.append(f"-- ^ {comment}")
        lines.append("")
    lines.extend(["COMMIT;", ""])
    return lines


def generate_seeds(lessons: list[dict]) -> list[str]:
    """Idempotent curriculum seeds, FK-ordered: topics -> lessons -> translations.

    Mirrors backend/seed.py seed_curriculum() semantics:
      * topics/lessons: insert-if-absent by slug; existing rows are NEVER modified
        (the three flagship lessons keep their supabase_bootstrap.sql rows).
      * translations: ON CONFLICT (lesson_id, language_code) DO NOTHING — an absent
        translation is inserted, an existing one (approved OR unapproved) is never
        overwritten. Content comes from the committed JSON via this generator, so
        the SQL cannot drift from seed.py's source of truth.
      * assessments/questions/question_options: intentionally NOT inserted here;
        seed.py owns quizzes (per-topic title convention + server-side grading).
    """
    lines: list[str] = [
        "-- --------------------------------------------------------------------------",
        "-- Section 4: Curriculum seeds (idempotent; content generated from",
        "-- backend/seed_data/curriculum/*.json — regenerate, never hand-edit)",
        "-- --------------------------------------------------------------------------",
        "BEGIN;",
        "",
        "-- 4a. Topics (insert-if-absent by slug; keep in sync with backend/seed.py TOPICS).",
    ]
    for slug, title, desc, sdgs in TOPIC_SEED:
        lines.append(
            "INSERT INTO topics (id, slug, title, description, sdg_tags) "
            f"VALUES ({sql_str(seed_id('topic', slug))}, {sql_str(slug)}, {sql_str(title)}, "
            f"{sql_str(desc)}, {sql_json(sdgs)}) "
            "ON CONFLICT (slug) DO NOTHING;"
        )
    lines.extend(["", "-- 4b. Lessons (insert-if-absent by slug; existing rows are never touched)."])
    for data in lessons:
        en = data["translations"]["en"]
        lines.append(
            "INSERT INTO lessons (id, topic_id, slug, title, body_markdown, source_ref, is_approved, estimated_minutes) "
            f"SELECT {sql_str(seed_id('lesson', data['lesson_slug']))}, t.id, {sql_str(data['lesson_slug'])}, "
            f"{sql_str(en['title'])}, {sql_str(en['body_markdown'])}, {sql_str(en['source_citation'])}, true, "
            f"{int(data['estimated_minutes'])} "
            f"FROM topics t WHERE t.slug = {sql_str(data['topic_slug'])} "
            "ON CONFLICT (slug) DO NOTHING;"
        )
    lines.extend([
        "",
        "-- 4c. Lesson translations (42 rows: 21 lessons x en/sw).",
        "--     ON CONFLICT DO NOTHING guards approved/educator-edited rows: an existing",
        "--     translation is NEVER updated. The (e-waste-responsibly, sw) row stays",
        "--     unapproved to demonstrate per-language gating (seed.py SHOWCASE_UNAPPROVED).",
    ])
    for data in lessons:
        for lang in ("en", "sw"):
            content = data["translations"][lang]
            approved = (data["lesson_slug"], lang) not in SHOWCASE_UNAPPROVED
            approved_flag = "true" if approved else "false"
            approved_at = "now()" if approved else "NULL"
            lines.append(
                "INSERT INTO lesson_translations "
                "(id, lesson_id, language_code, title, body_markdown, learning_objective, content_blocks, "
                "blocks_version, source_url, source_citation, is_approved, approved_by, approved_at, "
                "rejection_note, version) "
                f"SELECT {seed_id('translation', data['lesson_slug'], lang)}, l.id, {sql_str(lang)}, "
                f"{sql_str(content['title'])}, {sql_str(content['body_markdown'])}, "
                f"{sql_str(content['learning_objective'])}, {sql_json(content['content_blocks'])}, 1, "
                f"{sql_str(content['source_url'])}, {sql_str(content['source_citation'])}, {approved_flag}, "
                f"NULL, {approved_at}, '', 1 "
                f"FROM lessons l WHERE l.slug = {sql_str(data['lesson_slug'])} "
                "ON CONFLICT (lesson_id, language_code) DO NOTHING;"
            )
    lines.extend([
        "",
        "COMMIT;",
        "",
    ])
    return lines


def generate_rollback(lessons: list[dict]) -> list[str]:
    """Commented, never-auto-run rollback (mirror of Alembic downgrade + seed cleanup)."""
    lesson_ids = ",\n--   ".join(sql_str(seed_id("lesson", d["lesson_slug"])) for d in lessons)
    topic_slugs = ", ".join(sql_str(slug) for slug, *_ in TOPIC_SEED)
    topic_ids = ",\n--   ".join(sql_str(seed_id("topic", slug)) for slug, *_ in TOPIC_SEED)
    return [
        "-- --------------------------------------------------------------------------",
        "-- Section 5: ROLLBACK (commented — review before running anything below)",
        "-- --------------------------------------------------------------------------",
        "-- Drops ONLY the AI-layer tables. Policies disappear with their tables.",
        "-- WARNING: run only when the backend is stopped; dropping these tables",
        "-- permanently deletes usage telemetry, cache entries, recommendations,",
        "-- studio drafts, and translations.",
        "--",
        "-- UPDATE alembic_version SET version_num = '0001_initial_baseline'",
        "--   WHERE version_num = '0003_education_ai_tables';",
        "--",
        "-- DROP TABLE IF EXISTS lesson_drafts;",
        "-- DROP TABLE IF EXISTS lesson_translations;",
        "-- DROP TABLE IF EXISTS ai_recommendations;",
        "-- DROP TABLE IF EXISTS ai_cache_entries;",
        "-- DROP TABLE IF EXISTS ai_daily_usage;",
        "-- DROP TABLE IF EXISTS ai_usage_events;",
        "--",
        "-- Optional cleanup of curriculum rows INSERTED BY THIS FILE (deterministic",
        "-- uuid5 ids only — the three flagship lesson rows and any topics created by",
        "-- supabase_bootstrap.sql keep their original ids and are NOT matched):",
        "--   * Deleting lessons cascades user_lesson_progress/pathway_items rows for",
        "--     those lessons; deleting topics fails while assessments still reference",
        "--     them (ON DELETE RESTRICT). Review before running.",
        "--",
        "-- DELETE FROM lessons WHERE id IN (",
        f"--   {lesson_ids}",
        "-- );",
        "-- DELETE FROM topics WHERE slug IN (" + topic_slugs + ")",
        "--   AND id IN (",
        f"--   {topic_ids}",
        "-- );",
        "",
        "-- End of file.",
        "",
    ]


def generate_sql(lessons: list[dict] | None = None) -> str:
    if lessons is None:
        lessons = load_curriculum()
    lines: list[str] = []
    lines += generate_header(lessons)
    lines += generate_preflight()
    lines += generate_schema()
    lines += generate_rls()
    lines += generate_seeds(lessons)
    lines += generate_rollback(lessons)
    return "\n".join(line.rstrip() for line in lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate the AI-layer Supabase SQL deliverable.")
    parser.add_argument("--check", action="store_true",
                        help="exit 1 if the committed SQL differs from regenerated output")
    args = parser.parse_args()

    lessons = load_curriculum()
    sql = generate_sql(lessons)
    if args.check:
        current = OUT_PATH.read_text(encoding="utf-8") if OUT_PATH.exists() else ""
        if current == sql:
            print(f"OK: {OUT_PATH} is byte-identical to regenerated output ({len(sql)} bytes).")
            return 0
        print(f"DRIFT: {OUT_PATH} differs from regenerated output. "
              "Run `python scripts/generate_ai_layer_sql.py` and commit the result.")
        return 1

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(sql, encoding="utf-8", newline="\n")
    n_translations = len(lessons) * 2
    print(f"Generated {OUT_PATH} ({len(sql)} bytes, {len(AI_LAYER_TABLES)} tables, "
          f"{len(lessons)} lessons, {n_translations} translations)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
