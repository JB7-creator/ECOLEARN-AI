"""Education intelligence (Slice 2): lesson translations + Lesson Studio drafts.

Revision ID: 0003_education_ai_tables
Revises: 0002_ai_layer_tables
Create Date: 2026-12-23

Additive only — no existing table is touched. Constraint/index names mirror the
SQLAlchemy models in app.modules.education.models EXACTLY (NAMING_CONVENTION:
pk_/uq_/ck_/fk_/ix_ prefixes), so `Base.metadata.create_all` and this migration
produce identical schema. The PostgreSQL-only branch adds the GIN full-text
index over translation text used by the Swahili-aware grounded assistant.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003_education_ai_tables"
down_revision: str | None = "0002_ai_layer_tables"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "lesson_translations",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("lesson_id", sa.Uuid(), nullable=False),
        sa.Column("language_code", sa.String(length=8), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("body_markdown", sa.Text(), nullable=False),
        sa.Column("learning_objective", sa.String(length=300), nullable=False),
        sa.Column("content_blocks", sa.JSON(), nullable=True),
        sa.Column("blocks_version", sa.Integer(), nullable=False),
        sa.Column("source_url", sa.String(length=400), nullable=False),
        sa.Column("source_citation", sa.String(length=400), nullable=False),
        sa.Column("is_approved", sa.Boolean(), nullable=False),
        sa.Column("approved_by", sa.Uuid(), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("rejection_note", sa.Text(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(
            ["lesson_id"],
            ["lessons.id"],
            name="fk_lesson_translations_lesson_id_lessons",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["approved_by"],
            ["users.id"],
            name="fk_lesson_translations_approved_by_users",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_lesson_translations"),
        sa.UniqueConstraint("lesson_id", "language_code", name="uq_lesson_translations_lesson_language"),
        sa.CheckConstraint(
            "language_code IN ('en','sw')",
            name="ck_lesson_translations_valid_language_code",
        ),
    )
    op.create_index(
        "ix_lesson_translations_lang_approved",
        "lesson_translations",
        ["language_code", "is_approved"],
        unique=False,
    )

    op.create_table(
        "lesson_drafts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("topic_id", sa.Uuid(), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=True),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("source_material", sa.Text(), nullable=False),
        sa.Column("source_url", sa.String(length=400), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("ai_generation_json", sa.JSON(), nullable=True),
        sa.Column("en_content", sa.JSON(), nullable=True),
        sa.Column("sw_content", sa.JSON(), nullable=True),
        sa.Column("en_status", sa.String(length=24), nullable=False),
        sa.Column("sw_status", sa.String(length=24), nullable=False),
        sa.Column("admin_note", sa.Text(), nullable=False),
        sa.Column("published_lesson_id", sa.Uuid(), nullable=True),
        sa.Column("published_assessment_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(
            ["topic_id"],
            ["topics.id"],
            name="fk_lesson_drafts_topic_id_topics",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name="fk_lesson_drafts_created_by_users",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["published_lesson_id"],
            ["lessons.id"],
            name="fk_lesson_drafts_published_lesson_id_lessons",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["published_assessment_id"],
            ["assessments.id"],
            name="fk_lesson_drafts_published_assessment_id_assessments",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_lesson_drafts"),
        sa.CheckConstraint(
            "status IN ('draft','in_review','approved','rejected')",
            name="ck_lesson_drafts_valid_draft_status",
        ),
        sa.CheckConstraint(
            "en_status IN ('draft','approved','rejected')",
            name="ck_lesson_drafts_valid_en_status",
        ),
        sa.CheckConstraint(
            "sw_status IN ('draft','approved','rejected')",
            name="ck_lesson_drafts_valid_sw_status",
        ),
    )
    op.create_index(
        "ix_lesson_drafts_status_created",
        "lesson_drafts",
        ["status", "created_at"],
        unique=False,
    )

    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        # GIN full-text index for Swahili-aware grounded assistant retrieval.
        # 'simple' dictionary: Swahili has no stemmer in PostgreSQL FTS.
        op.execute(
            """
            CREATE INDEX ix_lesson_translations_fts_gin
            ON lesson_translations
            USING gin (to_tsvector('simple', title || body_markdown));
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP INDEX IF EXISTS ix_lesson_translations_fts_gin;")
    op.drop_index("ix_lesson_drafts_status_created", table_name="lesson_drafts")
    op.drop_table("lesson_drafts")
    op.drop_index("ix_lesson_translations_lang_approved", table_name="lesson_translations")
    op.drop_table("lesson_translations")
