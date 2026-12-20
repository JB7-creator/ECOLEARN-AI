"""Module 3: Water & Electricity Meters, Readings, Void/Replace & Tiered Forecasting."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
from decimal import Decimal
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import AuthenticatedUser, Role, require_roles
from app.modules.resources.forecasting import DailyBucket, evaluate_meter_series
from app.modules.resources.models import Meter, ResourceAnomaly, ResourceReading

router = APIRouter(prefix="/api/resources", tags=["resources"])
NAIROBI_TZ = ZoneInfo("Africa/Nairobi")


class MeterCreateRequest(BaseModel):
    building_id: UUID
    code: str = Field(min_length=2, max_length=80)
    label: str = Field(min_length=2, max_length=160)
    utility_type: Literal["water", "electricity"]
    unit: Literal["m3", "L", "kWh"]
    reading_kind: Literal["cumulative", "interval_delta"] = "cumulative"


class ReadingCreateRequest(BaseModel):
    meter_id: UUID
    recorded_at: datetime
    value: Decimal = Field(ge=0)
    source_type: Literal["manual", "iot", "synthetic_demo"] = "manual"
    is_meter_reset: bool = False
    idempotency_key: str | None = Field(default=None, max_length=120)
    replaces_reading_id: UUID | None = None


class VoidReadingRequest(BaseModel):
    reason: str = Field(min_length=4, max_length=240)


class AnomalyInvestigateRequest(BaseModel):
    anomaly_status: Literal["confirmed_issue", "false_positive", "resolved"]
    investigation_note: str = Field(min_length=3, max_length=600)


@router.get("/meters")
def list_meters(
    _: AuthenticatedUser = Depends(require_roles(Role.FACILITIES_STAFF, Role.MANAGEMENT, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> list[dict]:
    rows = db.execute(select(Meter).order_by(Meter.code)).scalars().all()
    return [
        {
            "id": str(m.id),
            "building_id": str(m.building_id),
            "code": m.code,
            "label": m.label,
            "utility_type": m.utility_type,
            "unit": m.unit,
            "reading_kind": m.reading_kind,
            "is_active": m.is_active,
        }
        for m in rows
    ]


@router.post("/meters", status_code=status.HTTP_201_CREATED)
def create_meter(
    payload: MeterCreateRequest,
    actor: AuthenticatedUser = Depends(require_roles(Role.FACILITIES_STAFF, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    meter = Meter(
        building_id=payload.building_id,
        code=payload.code.upper(),
        label=payload.label,
        utility_type=payload.utility_type,
        unit=payload.unit,
        reading_kind=payload.reading_kind,
    )
    db.add(meter)
    log_audit(
        db,
        actor_user_id=actor.id,
        action="resources.meter.created",
        entity_type="meter",
        entity_id=meter.code,
        after_state=payload.model_dump(mode="json"),
    )
    db.commit()
    db.refresh(meter)
    return {"id": str(meter.id), "code": meter.code, "unit": meter.unit}


@router.post("/readings", status_code=status.HTTP_201_CREATED)
def log_reading(
    payload: ReadingCreateRequest,
    actor: AuthenticatedUser = Depends(require_roles(Role.FACILITIES_STAFF, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    meter = db.get(Meter, payload.meter_id)
    if meter is None or not meter.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Active meter not found.")

    recorded_utc = (
        payload.recorded_at.astimezone(timezone.utc)
        if payload.recorded_at.tzinfo is not None
        else payload.recorded_at.replace(tzinfo=timezone.utc)
    )

    delta_value: Decimal | None = None
    if meter.reading_kind == "interval_delta":
        delta_value = payload.value
    else:
        prev = (
            db.execute(
                select(ResourceReading)
                .where(
                    ResourceReading.meter_id == meter.id,
                    ResourceReading.voided_at.is_(None),
                    ResourceReading.recorded_at < recorded_utc,
                )
                .order_by(desc(ResourceReading.recorded_at))
                .limit(1)
            )
            .scalar_one_or_none()
        )
        if prev is not None:
            if payload.value < Decimal(str(prev.value)) and not payload.is_meter_reset:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=(
                        f"Cumulative reading ({payload.value}) is lower than previous active reading "
                        f"({prev.value}). Set is_meter_reset=true if meter was replaced/reset."
                    ),
                )
            delta_value = payload.value if payload.is_meter_reset else (payload.value - Decimal(str(prev.value)))
        else:
            delta_value = Decimal("0")

    reading = ResourceReading(
        meter_id=meter.id,
        recorded_at=recorded_utc,
        value=payload.value,
        delta_value=delta_value,
        source_type=payload.source_type,
        is_meter_reset=payload.is_meter_reset,
        idempotency_key=payload.idempotency_key,
        replaces_reading_id=payload.replaces_reading_id,
        recorded_by=actor.id,
    )
    db.add(reading)
    db.commit()
    db.refresh(reading)
    return {
        "id": str(reading.id),
        "meter_id": str(reading.meter_id),
        "recorded_at": reading.recorded_at.isoformat(),
        "value": float(reading.value),
        "delta_value": float(reading.delta_value) if reading.delta_value is not None else None,
        "source_type": reading.source_type,
    }


@router.post("/readings/{reading_id}/void")
def void_reading(
    reading_id: UUID,
    payload: VoidReadingRequest,
    actor: AuthenticatedUser = Depends(require_roles(Role.FACILITIES_STAFF, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    reading = db.get(ResourceReading, reading_id)
    if reading is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reading not found.")
    if reading.voided_at is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Reading is already voided.")

    reading.voided_at = datetime.now(timezone.utc)
    reading.void_reason = payload.reason
    log_audit(
        db,
        actor_user_id=actor.id,
        action="resources.reading.voided",
        entity_type="resource_reading",
        entity_id=str(reading.id),
        before_state={"value": str(reading.value), "voided": False},
        after_state={"voided": True, "reason": payload.reason},
    )
    db.commit()
    return {"id": str(reading.id), "voided_at": reading.voided_at.isoformat(), "reason": payload.reason}


@router.get("/forecast")
def get_meter_forecast(
    meter_id: UUID,
    _: AuthenticatedUser = Depends(require_roles(Role.FACILITIES_STAFF, Role.MANAGEMENT, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    settings = get_settings()
    readings = (
        db.execute(
            select(ResourceReading)
            .where(ResourceReading.meter_id == meter_id, ResourceReading.voided_at.is_(None))
            .order_by(ResourceReading.recorded_at)
        )
        .scalars()
        .all()
    )
    daily_totals: dict[str, float] = defaultdict(float)
    contains_synthetic = False
    for r in readings:
        if r.source_type == "synthetic_demo":
            contains_synthetic = True
        ts = r.recorded_at if r.recorded_at.tzinfo else r.recorded_at.replace(tzinfo=timezone.utc)
        bucket_day = ts.astimezone(NAIROBI_TZ).date().isoformat()
        daily_totals[bucket_day] += float(r.delta_value or 0)

    buckets = [DailyBucket(bucket_date=d, delta=v) for d, v in sorted(daily_totals.items())]
    result = evaluate_meter_series(
        buckets,
        anomaly_min_days=settings.anomaly_min_history_days,
        forecast_min_days=settings.forecast_min_history_days,
    )
    return {
        "meter_id": str(meter_id),
        "status": result.status,
        "tier": result.tier,
        "model_name": result.model_name,
        "history_days": result.history_days,
        "contains_synthetic_data": contains_synthetic,
        "forecast_points": result.points,
        "anomalies": [
            {
                "bucket_date": a.bucket_date,
                "observed_delta": float(a.observed_delta),
                "expected_value": float(a.expected_value),
                "upper_bound": float(a.upper_bound),
                "detector_method": a.detector_method,
                "severity_score": a.severity_score,
                "explanation": a.explanation,
                "status": "open_investigation",
            }
            for a in result.anomalies
        ],
        "note": result.note,
    }


@router.get("/anomalies")
def list_anomalies(
    _: AuthenticatedUser = Depends(require_roles(Role.FACILITIES_STAFF, Role.MANAGEMENT, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> list[dict]:
    rows = db.execute(select(ResourceAnomaly).order_by(desc(ResourceAnomaly.created_at)).limit(100)).scalars().all()
    return [
        {
            "id": str(a.id),
            "meter_id": str(a.meter_id),
            "bucket_date": a.bucket_date,
            "observed_delta": float(a.observed_delta),
            "anomaly_status": a.anomaly_status,
            "explanation": a.explanation,
        }
        for a in rows
    ]


@router.post("/anomalies/{anomaly_id}/investigate")
def investigate_anomaly(
    anomaly_id: UUID,
    payload: AnomalyInvestigateRequest,
    actor: AuthenticatedUser = Depends(require_roles(Role.FACILITIES_STAFF, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    anomaly = db.get(ResourceAnomaly, anomaly_id)
    if anomaly is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Anomaly not found.")
    before = {"status": anomaly.anomaly_status}
    anomaly.anomaly_status = payload.anomaly_status
    anomaly.investigation_note = payload.investigation_note
    anomaly.investigated_by = actor.id
    log_audit(
        db,
        actor_user_id=actor.id,
        action="resources.anomaly.investigated",
        entity_type="resource_anomaly",
        entity_id=str(anomaly.id),
        before_state=before,
        after_state={"status": anomaly.anomaly_status, "note": payload.investigation_note},
    )
    db.commit()
    return {"id": str(anomaly.id), "anomaly_status": anomaly.anomaly_status}
