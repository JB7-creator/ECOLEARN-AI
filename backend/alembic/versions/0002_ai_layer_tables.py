"""AI governance layer: usage telemetry, daily quotas, response cache, recommendations.

Revision ID: 0002_ai_layer_tables
Revises: 0001_initial_baseline
Create Date: 2026-12-22

Additive only — no existing table is touched. Constraint/index names mirror the
SQLAlchemy models in app.modules.ai.models EXACTLY (NAMING_CONVENTION:
pk_/uq_/ck_/fk_/ix_ prefixes), so `Base.metadata.create_all` and this migration
produce identical schema.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002_ai_layer_tables"
down_revision: str | None = "0001_initial_baseline"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "ai_usage_events",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("role", sa.String(length=32), nullable=False),
        sa.Column("task", sa.String(length=48), nullable=False),
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column("model", sa.String(length=120), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("attempt", sa.Integer(), nullable=False),
        sa.Column("latency_ms", sa.Integer(), nullable=False),
        sa.Column("prompt_tokens", sa.Integer(), nullable=True),
        sa.Column("completion_tokens", sa.Integer(), nullable=True),
        sa.Column("cost_estimate_usd", sa.Numeric(12, 6), nullable=True),
        sa.Column("error_type", sa.String(length=120), nullable=True),
        sa.Column("context_hash", sa.String(length=64), nullable=True),
        sa.Column("usage_date", sa.Date(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_ai_usage_events_user_id_users",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_ai_usage_events"),
    )
    op.create_index("ix_ai_usage_user_created", "ai_usage_events", ["user_id", "created_at"], unique=False)
    op.create_index("ix_ai_usage_date", "ai_usage_events", ["usage_date"], unique=False)

    op.create_table(
        "ai_daily_usage",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("usage_date", sa.Date(), nullable=False),
        sa.Column("request_count", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_ai_daily_usage_user_id_users",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_ai_daily_usage"),
        sa.UniqueConstraint("user_id", "usage_date", name="uq_ai_daily_usage_user_date"),
    )

    op.create_table(
        "ai_cache_entries",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("cache_key", sa.String(length=64), nullable=False),
        sa.Column("task", sa.String(length=48), nullable=False),
        sa.Column("scope", sa.String(length=64), nullable=False),
        sa.Column("response_json", sa.JSON(), nullable=False),
        sa.Column("model", sa.String(length=120), nullable=True),
        sa.Column("provider", sa.String(length=32), nullable=True),
        sa.Column("hit_count", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_ai_cache_entries"),
        sa.UniqueConstraint("cache_key", name="uq_ai_cache_entries_cache_key"),
    )
    op.create_index("ix_ai_cache_entries_expires_at", "ai_cache_entries", ["expires_at"], unique=False)

    op.create_table(
        "ai_recommendations",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=48), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("evidence_json", sa.JSON(), nullable=False),
        sa.Column("suggested_owner_role", sa.String(length=32), nullable=True),
        sa.Column("period_label", sa.String(length=64), nullable=True),
        sa.Column("is_synthetic", sa.Boolean(), nullable=False),
        sa.Column("missing_data_note", sa.Text(), nullable=True),
        sa.Column("provider", sa.String(length=32), nullable=True),
        sa.Column("model", sa.String(length=120), nullable=True),
        sa.Column("created_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("decided_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"],
            ["users.id"],
            name="fk_ai_recommendations_created_by_user_id_users",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["decided_by_user_id"],
            ["users.id"],
            name="fk_ai_recommendations_decided_by_user_id_users",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_ai_recommendations"),
        sa.CheckConstraint(
            "status IN ('proposed', 'accepted', 'dismissed')",
            name="ck_ai_recommendations_status",
        ),
    )


def downgrade() -> None:
    op.drop_table("ai_recommendations")
    op.drop_index("ix_ai_cache_entries_expires_at", table_name="ai_cache_entries")
    op.drop_table("ai_cache_entries")
    op.drop_table("ai_daily_usage")
    op.drop_index("ix_ai_usage_date", table_name="ai_usage_events")
    op.drop_index("ix_ai_usage_user_created", table_name="ai_usage_events")
    op.drop_table("ai_usage_events")
