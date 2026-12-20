"""Generate a single idempotent PostgreSQL / Supabase SQL Editor bootstrap script.

Generates exact DDL from SQLAlchemy 2.0 metadata (zero drift from Alembic 0001_initial_baseline),
adds immutable audit_logs trigger, lessons tsvector GIN index, stamps alembic_version,
and appends idempotent baseline seed INSERTs.

Usage:
    python scripts/generate_supabase_sql.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from uuid import uuid4

from sqlalchemy.schema import CreateIndex, CreateTable
from sqlalchemy.dialects import postgresql

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import seed  # noqa: E402
from app.core.models import Base  # noqa: E402


def _sql_str(val: str) -> str:
    return "'" + val.replace("'", "''") + "'"


def generate_sql() -> str:
    dialect = postgresql.dialect()
    lines: list[str] = [
        "-- EcoLearn AI — Supabase PostgreSQL 16+ Full Bootstrap Script",
        "-- Generated from SQLAlchemy 2.0 metadata (matches Alembic revision 0001_initial_baseline).",
        "-- Safe to paste & run directly in Supabase Dashboard -> SQL Editor.",
        "",
        "BEGIN;",
        "",
    ]

    for table in Base.metadata.sorted_tables:
        ddl = str(CreateTable(table, if_not_exists=True).compile(dialect=dialect)).strip()
        ddl = "\n".join(line.rstrip() for line in ddl.splitlines())
        lines.append(f"-- Table: {table.name}")
        lines.append(ddl + ";")
        for idx in sorted(table.indexes, key=lambda i: i.name or ""):
            idx_ddl = str(CreateIndex(idx, if_not_exists=True).compile(dialect=dialect)).strip()
            lines.append(idx_ddl + ";")
        lines.append("")

    # Immutable audit_logs trigger + PostgreSQL FTS GIN index
    lines.extend([
        "-- Hardening: Immutable append-only audit_logs trigger",
        "CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()",
        "RETURNS trigger AS $$",
        "BEGIN",
        "    RAISE EXCEPTION 'audit_logs is append-only; % is prohibited.', TG_OP;",
        "END;",
        "$$ LANGUAGE plpgsql;",
        "",
        "DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;",
        "CREATE TRIGGER trg_audit_logs_immutable",
        "BEFORE UPDATE OR DELETE ON audit_logs",
        "FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();",
        "",
        "-- Hardening: Full-text search GIN index for grounded M1 learning assistant",
        "CREATE INDEX IF NOT EXISTS ix_lessons_fts_gin",
        "ON lessons",
        "USING GIN (to_tsvector('english', coalesce(title, '') || ' ' || coalesce(body_markdown, '')));",
        "",
        "-- Stamp Alembic revision table so future `alembic upgrade head` stays in sync",
        "CREATE TABLE IF NOT EXISTS alembic_version (version_num VARCHAR(32) NOT NULL PRIMARY KEY);",
        "INSERT INTO alembic_version (version_num) VALUES ('0001_initial_baseline') ON CONFLICT (version_num) DO NOTHING;",
        "",
        "-- =======================================================================",
        "-- Idempotent Starter Seed Data (Mama Ngina University College baseline)",
        "-- =======================================================================",
        "",
        f"INSERT INTO institutions (id, name, code, country_code, timezone)",
        f"VALUES ({_sql_str(str(uuid4()))}, 'Mama Ngina University College', 'MNUC', 'KE', 'Africa/Nairobi')",
        "ON CONFLICT (code) DO NOTHING;",
        "",
    ])

    for code, name in seed.DEPARTMENTS:
        lines.append(
            "INSERT INTO departments (id, institution_id, name, code) "
            f"SELECT {_sql_str(str(uuid4()))}, id, {_sql_str(name)}, {_sql_str(code)} "
            "FROM institutions WHERE code = 'MNUC' ON CONFLICT (institution_id, code) DO NOTHING;"
        )
    lines.append("")

    for code, name, dept_code in seed.BUILDINGS:
        lines.append(
            "INSERT INTO buildings (id, institution_id, name, code, department_id) "
            f"SELECT {_sql_str(str(uuid4()))}, i.id, {_sql_str(name)}, {_sql_str(code)}, d.id "
            f"FROM institutions i LEFT JOIN departments d ON d.institution_id = i.id AND d.code = {_sql_str(dept_code)} "
            "WHERE i.code = 'MNUC' ON CONFLICT (institution_id, code) DO NOTHING;"
        )
    lines.append("")

    for slug, title, desc, sdgs in seed.TOPICS:
        sdg_json = json.dumps(sdgs)
        lines.append(
            "INSERT INTO topics (id, slug, title, description, sdg_tags) "
            f"VALUES ({_sql_str(str(uuid4()))}, {_sql_str(slug)}, {_sql_str(title)}, {_sql_str(desc)}, {_sql_str(sdg_json)}::json) "
            "ON CONFLICT (slug) DO NOTHING;"
        )
    lines.append("")

    for topic_slug, slug, title, body, ref in seed.STARTER_LESSONS:
        lines.append(
            "INSERT INTO lessons (id, topic_id, slug, title, body_markdown, source_ref, is_approved, estimated_minutes) "
            f"SELECT {_sql_str(str(uuid4()))}, t.id, {_sql_str(slug)}, {_sql_str(title)}, {_sql_str(body)}, {_sql_str(ref)}, true, 10 "
            f"FROM topics t WHERE t.slug = {_sql_str(topic_slug)} ON CONFLICT (slug) DO NOTHING;"
        )
    lines.append("")

    for key, display, bin_lbl, color, instr, collector, recyclable, special in seed.WASTE_RULES:
        lines.append(
            "INSERT INTO waste_disposal_rules "
            "(id, category_key, display_name, bin_label, bin_color_hint, instructions, collector_note, recyclable, requires_special_handling) "
            f"VALUES ({_sql_str(str(uuid4()))}, {_sql_str(key)}, {_sql_str(display)}, {_sql_str(bin_lbl)}, {_sql_str(color)}, "
            f"{_sql_str(instr)}, {_sql_str(collector)}, {'true' if recyclable else 'false'}, {'true' if special else 'false'}) "
            "ON CONFLICT (category_key) DO NOTHING;"
        )
    lines.append("")

    for cat, key, label, region, val, unit, ver, cit in seed.STARTER_FACTORS:
        lines.append(
            "INSERT INTO emission_factors "
            "(id, category, factor_key, label, region, value, unit, factor_version, source_citation, verification_status) "
            f"VALUES ({_sql_str(str(uuid4()))}, {_sql_str(cat)}, {_sql_str(key)}, {_sql_str(label)}, {_sql_str(region)}, "
            f"{val}, {_sql_str(unit)}, {_sql_str(ver)}, {_sql_str(cit)}, 'pending_primary_pdf_check') "
            "ON CONFLICT (category, factor_key, factor_version) DO NOTHING;"
        )
    lines.append("")

    for code, title, desc, min_pts in seed.BADGES:
        lines.append(
            "INSERT INTO badges (id, code, title, description, min_verified_points) "
            f"VALUES ({_sql_str(str(uuid4()))}, {_sql_str(code)}, {_sql_str(title)}, {_sql_str(desc)}, {min_pts}) "
            "ON CONFLICT (code) DO NOTHING;"
        )

    # Starter quiz (only if missing)
    quiz_id = str(uuid4())
    q1_id = str(uuid4())
    lines.extend([
        "",
        "-- Starter quiz (waste-management)",
        "DO $$",
        "DECLARE v_topic_id uuid; v_quiz_id uuid; v_q_id uuid;",
        "BEGIN",
        "  SELECT id INTO v_topic_id FROM topics WHERE slug = 'waste-management';",
        "  IF v_topic_id IS NOT NULL AND NOT EXISTS (",
        "    SELECT 1 FROM assessments WHERE topic_id = v_topic_id AND title = 'Waste Segregation & Honesty Check'",
        "  ) THEN",
        f"    v_quiz_id := {_sql_str(quiz_id)}::uuid;",
        f"    v_q_id := {_sql_str(q1_id)}::uuid;",
        "    INSERT INTO assessments (id, topic_id, title, assessment_kind, pass_threshold_pct, is_active)",
        "    VALUES (v_quiz_id, v_topic_id, 'Waste Segregation & Honesty Check', 'quiz', 70.0, true);",
        "    INSERT INTO questions (id, assessment_id, prompt, explanation, sort_order)",
        "    VALUES (v_q_id, v_quiz_id, 'When can a waste item legitimately be counted as recycled/recovered in EcoLearn AI?', 'Classification only guides sorting; recovery requires authorized evidence.', 1);",
        "    INSERT INTO question_options (id, question_id, label, is_correct) VALUES",
        f"      ({_sql_str(str(uuid4()))}, v_q_id, 'As soon as the AI classifies a photo as recyclable', false),",
        f"      ({_sql_str(str(uuid4()))}, v_q_id, 'Only after authorized staff log recovery with verifiable evidence', true),",
        f"      ({_sql_str(str(uuid4()))}, v_q_id, 'Whenever a student self-reports dropping it in a bin', false);",
        "  END IF;",
        "END $$;",
        "",
        "COMMIT;",
        "",
    ])
    return "\n".join(line.rstrip() for line in lines)


def main() -> int:
    out_path = ROOT / "backend" / "alembic" / "supabase_bootstrap.sql"
    sql = generate_sql()
    out_path.write_text(sql, encoding="utf-8")
    print(f"Generated {out_path} ({len(sql)} bytes, {len(Base.metadata.sorted_tables)} tables)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
