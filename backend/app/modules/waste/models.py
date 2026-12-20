"""Module 2: AI Waste Classification & Staff Recovery models.

Critical honesty guarantee:
- Item guesses (WasteClassification) are decoupled from bulk recovery logs (WasteRecoveryRecord).
- A WasteRecoveryRecord CANNOT be marked verified without evidence_storage_key (DB CHECK constraint).
"""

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
    Uuid,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class WasteDisposalRule(Base):
    __tablename__ = "waste_disposal_rules"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    category_key: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    bin_label: Mapped[str] = mapped_column(String(120), nullable=False)
    bin_color_hint: Mapped[str] = mapped_column(String(40), nullable=False, default="neutral")
    instructions: Mapped[str] = mapped_column(Text, nullable=False)
    collector_note: Mapped[str] = mapped_column(String(240), nullable=False, default="")
    recyclable: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    requires_special_handling: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.now(),
    )


class WasteClassification(Base):
    __tablename__ = "waste_classifications"
    __table_args__ = (
        CheckConstraint("confidence >= 0 AND confidence <= 1", name="valid_confidence"),
        Index("ix_waste_class_user_created", "user_id", "created_at"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    building_id: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("buildings.id", ondelete="SET NULL"), nullable=True
    )
    category_key: Mapped[str] = mapped_column(String(64), nullable=False)
    confidence: Mapped[float] = mapped_column(Float, nullable=False)
    top2_margin: Mapped[float] = mapped_column(Float, nullable=False)
    needs_human_review: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    model_version: Mapped[str] = mapped_column(String(80), nullable=False)
    image_storage_backend: Mapped[str] = mapped_column(String(32), nullable=False)
    image_storage_key: Mapped[str] = mapped_column(String(260), nullable=False)
    advisory_second_opinion: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    reviewed_by: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_category_key: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, server_default=func.now()
    )


class WasteCollection(Base):
    __tablename__ = "waste_collections"
    __table_args__ = (CheckConstraint("weight_kg > 0", name="collection_weight_positive"),)

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    building_id: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("buildings.id", ondelete="SET NULL"), nullable=True
    )
    category_key: Mapped[str] = mapped_column(String(64), nullable=False)
    weight_kg: Mapped[Decimal] = mapped_column(Numeric(12, 3), nullable=False)
    source_type: Mapped[str] = mapped_column(String(24), nullable=False, default="manual")
    recorded_by: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    collected_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, server_default=func.now()
    )


class WasteRecoveryRecord(Base):
    __tablename__ = "waste_recovery_records"
    __table_args__ = (
        CheckConstraint("weight_kg > 0", name="recovery_weight_positive"),
        CheckConstraint(
            "verified_by IS NULL OR evidence_storage_key IS NOT NULL",
            name="verified_requires_evidence",
        ),
        CheckConstraint(
            "source_type IN ('manual', 'partner', 'synthetic_demo')",
            name="valid_recovery_source_type",
        ),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    collection_id: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("waste_collections.id", ondelete="SET NULL"), nullable=True
    )
    category_key: Mapped[str] = mapped_column(String(64), nullable=False)
    weight_kg: Mapped[Decimal] = mapped_column(Numeric(12, 3), nullable=False)
    recovery_partner: Mapped[str] = mapped_column(String(180), nullable=False)
    evidence_storage_backend: Mapped[str | None] = mapped_column(String(32), nullable=True)
    evidence_storage_key: Mapped[str | None] = mapped_column(String(260), nullable=True)
    source_type: Mapped[str] = mapped_column(String(24), nullable=False, default="manual")
    recorded_by: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    verified_by: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    recovered_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, server_default=func.now()
    )
