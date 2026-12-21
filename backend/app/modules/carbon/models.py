"""Module 4: Append-only Versioned Emission Factors & Snapshotted Carbon Calculations."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    JSON,
    Numeric,
    String,
    UniqueConstraint,
    Uuid,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class EmissionFactor(Base):
    """Append-only versioned emission factor table (updating adds a new version row)."""

    __tablename__ = "emission_factors"
    __table_args__ = (
        UniqueConstraint("category", "factor_key", "factor_version", name="uq_factor_version"),
        CheckConstraint("value >= 0", name="factor_value_non_negative"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    category: Mapped[str] = mapped_column(String(40), nullable=False)  # transport, electricity, waste, diet
    factor_key: Mapped[str] = mapped_column(String(80), nullable=False)
    label: Mapped[str] = mapped_column(String(160), nullable=False)
    region: Mapped[str] = mapped_column(String(16), nullable=False, default="KE")
    value: Mapped[Decimal] = mapped_column(Numeric(14, 6), nullable=False)
    unit: Mapped[str] = mapped_column(String(48), nullable=False)  # kg CO2e / unit
    factor_version: Mapped[str] = mapped_column(String(40), nullable=False)
    source_citation: Mapped[str] = mapped_column(String(400), nullable=False)
    verification_status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="pending_primary_pdf_check"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, server_default=func.now()
    )


class CarbonCalculation(Base):
    __tablename__ = "carbon_calculations"
    __table_args__ = (
        CheckConstraint("scope IN ('individual', 'institutional')", name="valid_carbon_scope"),
        CheckConstraint("total_kg_co2e >= 0", name="carbon_total_non_negative"),
        Index("ix_carbon_user_created", "user_id", "created_at"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    building_id: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("buildings.id", ondelete="SET NULL"), nullable=True
    )
    scope: Mapped[str] = mapped_column(String(24), nullable=False, default="individual")
    period_label: Mapped[str] = mapped_column(String(40), nullable=False)
    formula_version: Mapped[str] = mapped_column(String(32), nullable=False)
    inputs_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    breakdown_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    factors_snapshot_json: Mapped[list[dict]] = mapped_column(JSON, nullable=False)
    assumptions_json: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    recommendations_json: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    total_kg_co2e: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    largest_category: Mapped[str] = mapped_column(String(40), nullable=False)
    provisional: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, server_default=func.now()
    )
