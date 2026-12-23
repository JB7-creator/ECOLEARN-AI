"""AI governance models: per-attempt usage telemetry, daily quotas, response cache, recommendations.

All tables are additive (ADR-003 governance layer). AIUsageEventModel records ONE row per
provider attempt (or cache hit) so administrators can audit cost estimates and provider
health. AIDailyUsageModel enforces per-user daily request limits on the Africa/Nairobi day.
AICacheEntryModel caches idempotent AI responses by sha256 key. AIRecommendationModel stores
proposed/accepted/dismissed management insights with evidence provenance.
"""

from __future__ import annotations

from datetime import date, datetime, timezone
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    JSON,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class AIUsageEventModel(Base):
    __tablename__ = "ai_usage_events"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    # SET NULL: usage telemetry must survive user deletion without orphaning rows.
    user_id: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    role: Mapped[str] = mapped_column(String(32), nullable=False, default="")
    task: Mapped[str] = mapped_column(String(48), nullable=False)
    provider: Mapped[str] = mapped_column(String(32), nullable=False)
    model: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    # success | transient_failure | failure | cache_hit
    status: Mapped[str] = mapped_column(String(24), nullable=False)
    attempt: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    latency_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    prompt_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    completion_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # ESTIMATE ONLY from the configured static price table; NULL when tokens or prices unknown.
    cost_estimate_usd: Mapped[float | None] = mapped_column(Numeric(12, 6), nullable=True)
    error_type: Mapped[str | None] = mapped_column(String(120), nullable=True)
    context_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # Africa/Nairobi calendar day bucket the request belongs to.
    usage_date: Mapped[date] = mapped_column(Date, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, server_default=func.now()
    )

    __table_args__ = (
        Index("ix_ai_usage_user_created", "user_id", "created_at"),
        Index("ix_ai_usage_date", "usage_date"),
    )


class AIDailyUsageModel(Base):
    __tablename__ = "ai_daily_usage"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    # CASCADE: daily counters are meaningless without the user.
    user_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    usage_date: Mapped[date] = mapped_column(Date, nullable=False)
    request_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.now(),
    )

    __table_args__ = (
        UniqueConstraint("user_id", "usage_date", name="uq_ai_daily_usage_user_date"),
    )


class AICacheEntryModel(Base):
    __tablename__ = "ai_cache_entries"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    # sha256 hex digest of (task, scope, payload).
    cache_key: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    task: Mapped[str] = mapped_column(String(48), nullable=False)
    scope: Mapped[str] = mapped_column(String(64), nullable=False, default="global")
    response_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    model: Mapped[str | None] = mapped_column(String(120), nullable=True)
    provider: Mapped[str | None] = mapped_column(String(32), nullable=True)
    hit_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, server_default=func.now()
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    __table_args__ = (
        Index("ix_ai_cache_entries_expires_at", "expires_at"),
    )


class AIRecommendationModel(Base):
    __tablename__ = "ai_recommendations"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    kind: Mapped[str] = mapped_column(String(48), nullable=False, default="management_insight")
    # proposed | accepted | dismissed
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="proposed")
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    suggested_owner_role: Mapped[str | None] = mapped_column(String(32), nullable=True)
    period_label: Mapped[str | None] = mapped_column(String(64), nullable=True)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    missing_data_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    provider: Mapped[str | None] = mapped_column(String(32), nullable=True)
    model: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_by_user_id: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    decided_by_user_id: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, server_default=func.now()
    )

    __table_args__ = (
        # Named "status" so the metadata naming convention (ck_%(table_name)s_%(constraint_name)s)
        # renders the final constraint name as ck_ai_recommendations_status.
        CheckConstraint(
            "status IN ('proposed', 'accepted', 'dismissed')",
            name="status",
        ),
    )
