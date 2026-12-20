"""Module 3: Water & Electricity Meters, Readings, Anomalies & Forecasts."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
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


class Meter(Base):
    __tablename__ = "meters"
    __table_args__ = (
        CheckConstraint("utility_type IN ('water', 'electricity')", name="valid_utility_type"),
        CheckConstraint("reading_kind IN ('cumulative', 'interval_delta')", name="valid_reading_kind"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    building_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("buildings.id", ondelete="RESTRICT"), nullable=False
    )
    code: Mapped[str] = mapped_column(String(80), nullable=False, unique=True)
    label: Mapped[str] = mapped_column(String(160), nullable=False)
    utility_type: Mapped[str] = mapped_column(String(24), nullable=False)
    unit: Mapped[str] = mapped_column(String(16), nullable=False)  # m3, L, kWh
    reading_kind: Mapped[str] = mapped_column(String(24), nullable=False, default="cumulative")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, server_default=func.now()
    )


class ResourceReading(Base):
    __tablename__ = "resource_readings"
    __table_args__ = (
        UniqueConstraint("meter_id", "recorded_at", name="uq_meter_recorded_at"),
        CheckConstraint("value >= 0", name="reading_value_non_negative"),
        CheckConstraint(
            "source_type IN ('manual', 'iot', 'synthetic_demo')",
            name="valid_reading_source_type",
        ),
        Index("ix_readings_meter_time", "meter_id", "recorded_at"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    meter_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("meters.id", ondelete="RESTRICT"), nullable=False
    )
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    value: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    delta_value: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    source_type: Mapped[str] = mapped_column(String(24), nullable=False, default="manual")
    is_meter_reset: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    idempotency_key: Mapped[str | None] = mapped_column(String(120), nullable=True, unique=True)
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    void_reason: Mapped[str | None] = mapped_column(String(240), nullable=True)
    replaces_reading_id: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("resource_readings.id", ondelete="SET NULL"), nullable=True
    )
    recorded_by: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, server_default=func.now()
    )


class ResourceAnomaly(Base):
    __tablename__ = "resource_anomalies"
    __table_args__ = (
        CheckConstraint(
            "anomaly_status IN ('open_investigation', 'confirmed_issue', 'false_positive', 'resolved')",
            name="valid_anomaly_status",
        ),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    meter_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("meters.id", ondelete="CASCADE"), nullable=False
    )
    bucket_date: Mapped[str] = mapped_column(String(10), nullable=False)  # YYYY-MM-DD (Africa/Nairobi)
    observed_delta: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    expected_value: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    upper_bound: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    detector_method: Mapped[str] = mapped_column(String(80), nullable=False)
    severity_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    anomaly_status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="open_investigation"
    )
    investigated_by: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    investigation_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, server_default=func.now()
    )


class ResourceForecast(Base):
    __tablename__ = "resource_forecasts"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    meter_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("meters.id", ondelete="CASCADE"), nullable=False
    )
    model_name: Mapped[str] = mapped_column(String(80), nullable=False)
    tier: Mapped[str] = mapped_column(String(32), nullable=False)
    horizon_days: Mapped[int] = mapped_column(nullable=False)
    forecast_json: Mapped[list[dict]] = mapped_column(JSON, nullable=False)
    metrics_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    generated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, server_default=func.now()
    )
