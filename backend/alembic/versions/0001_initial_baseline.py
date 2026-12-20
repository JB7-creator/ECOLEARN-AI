"""Initial EcoLearn AI baseline schema + PostgreSQL immutability & FTS hardening.

Revision ID: 0001_initial_baseline
Revises: None
Create Date: 2026-12-19

Note: All future schema changes after this baseline MUST use explicit Alembic op.* calls
generated via `alembic revision --autogenerate` (single migration owner: Member 3).
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

from app.core.models import Base

revision: str = "0001_initial_baseline"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    Base.metadata.create_all(bind=bind, checkfirst=True)

    if bind.dialect.name == "postgresql":
        # 1. Immutable append-only audit_logs trigger (blocks UPDATE & DELETE)
        op.execute(
            """
            CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
            RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'audit_logs is append-only; % is prohibited.', TG_OP;
            END;
            $$ LANGUAGE plpgsql;
            """
        )
        op.execute(
            """
            DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
            CREATE TRIGGER trg_audit_logs_immutable
            BEFORE UPDATE OR DELETE ON audit_logs
            FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
            """
        )
        # 2. PostgreSQL full-text search GIN index for grounded M1 learning assistant
        op.execute(
            """
            CREATE INDEX IF NOT EXISTS ix_lessons_fts_gin
            ON lessons
            USING GIN (to_tsvector('english', coalesce(title, '') || ' ' || coalesce(body_markdown, '')));
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP INDEX IF EXISTS ix_lessons_fts_gin;")
        op.execute("DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;")
        op.execute("DROP FUNCTION IF EXISTS prevent_audit_log_mutation();")
    Base.metadata.drop_all(bind=bind, checkfirst=True)
