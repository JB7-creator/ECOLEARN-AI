"""Module 3: Water & Electricity Meters, Readings, Void/Replace & Tiered Forecasting.

Slice 3 (AI layer): governed grounded AI explanation for meter anomalies. The
explanation is advisory ONLY — it never claims a confirmed fault, never writes
meter corrections, and never creates work orders. AI failure keeps a
deterministic fallback checklist derived from the anomaly's utility type.
"""

from __future__ import annotations

import json
from collections import defaultdict
from datetime import datetime, timezone
from decimal import Decimal
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import desc, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.security import AuthenticatedUser, Role, require_roles
from app.modules.auth.models import Building
from app.modules.education.models import Lesson
from app.modules.ai.service import AIGovernor, AIRateLimitedError
from app.modules.resources.forecasting import DailyBucket, evaluate_meter_series
from app.modules.resources.models import Meter, ResourceAnomaly, ResourceReading
from app.services.ai_gateway import (
    AIGateway,
    AIGatewayUnavailableError,
    AITask,
)

router = APIRouter(prefix="/api/resources", tags=["resources"])
NAIROBI_TZ = ZoneInfo("Africa/Nairobi")


def _as_utc(value: datetime) -> datetime:
    """Normalize to UTC; naive input is treated as UTC (operator wall-clock convention)."""
    return value.astimezone(timezone.utc) if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)


def _reading_payload(reading: ResourceReading, *, replay: bool = False) -> dict:
    data = {
        "id": str(reading.id),
        "meter_id": str(reading.meter_id),
        "recorded_at": reading.recorded_at.isoformat(),
        "value": float(reading.value),
        "delta_value": float(reading.delta_value) if reading.delta_value is not None else None,
        "source_type": reading.source_type,
        "is_meter_reset": reading.is_meter_reset,
        "voided_at": reading.voided_at.isoformat() if reading.voided_at else None,
        "void_reason": reading.void_reason,
        "replaces_reading_id": str(reading.replaces_reading_id) if reading.replaces_reading_id else None,
        "recorded_by": str(reading.recorded_by),
        "created_at": reading.created_at.isoformat(),
    }
    if replay:
        data["idempotent_replay"] = True
    return data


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

    recorded_utc = _as_utc(payload.recorded_at)

    # 1. Idempotent submission: the same idempotency_key replays the original
    #    reading (HTTP 200) instead of inserting a duplicate row. The column is
    #    UNIQUE in the DB; the IntegrityError fallback below covers the race.
    if payload.idempotency_key is not None:
        existing = db.execute(
            select(ResourceReading).where(ResourceReading.idempotency_key == payload.idempotency_key)
        ).scalar_one_or_none()
        if existing is not None:
            return JSONResponse(
                status_code=status.HTTP_200_OK,
                content=_reading_payload(existing, replay=True),
            )

    # 2. One reading per meter per timestamp (DB unique constraint). A genuine
    #    correction voids the existing reading first, then resubmits with
    #    replaces_reading_id pointing at it.
    timestamp_taken = db.execute(
        select(ResourceReading.id).where(
            ResourceReading.meter_id == meter.id,
            ResourceReading.recorded_at == recorded_utc,
        )
    ).scalar_one_or_none()
    if timestamp_taken is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "A reading for this meter already exists at this timestamp. "
                "Void it first and submit the correction with replaces_reading_id."
            ),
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
    try:
        db.commit()
    except IntegrityError:
        # Lost a concurrent race: another worker committed the same
        # idempotency key or the same (meter, timestamp) first. Recover
        # honestly instead of surfacing a raw 500.
        db.rollback()
        if payload.idempotency_key is not None:
            winner = db.execute(
                select(ResourceReading).where(ResourceReading.idempotency_key == payload.idempotency_key)
            ).scalar_one_or_none()
            if winner is not None:
                return JSONResponse(
                    status_code=status.HTTP_200_OK,
                    content=_reading_payload(winner, replay=True),
                )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A reading for this meter already exists at this timestamp.",
        )
    db.refresh(reading)
    return _reading_payload(reading)


@router.get("/readings")
def list_readings(
    meter_id: UUID,
    start: datetime | None = None,
    end: datetime | None = None,
    order: Literal["asc", "desc"] = "desc",
    limit: int = Query(default=300, ge=1, le=1000),
    _: AuthenticatedUser = Depends(require_roles(Role.FACILITIES_STAFF, Role.MANAGEMENT, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> list[dict]:
    """Reading history for one meter with optional date range (read-only).

    Voided readings are INCLUDED and flagged so operators can audit void
    decisions; charts exclude them when aggregating consumption (the forecast
    engine already excludes them server-side).
    """
    meter = db.get(Meter, meter_id)
    if meter is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Meter not found.")
    if start is not None and end is not None and _as_utc(start) > _as_utc(end):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="start must not be after end."
        )

    stmt = select(ResourceReading).where(ResourceReading.meter_id == meter.id)
    if start is not None:
        stmt = stmt.where(ResourceReading.recorded_at >= _as_utc(start))
    if end is not None:
        stmt = stmt.where(ResourceReading.recorded_at <= _as_utc(end))
    stmt = stmt.order_by(
        ResourceReading.recorded_at.desc() if order == "desc" else ResourceReading.recorded_at.asc()
    ).limit(limit)
    rows = db.execute(stmt).scalars().all()
    return [_reading_payload(r) for r in rows]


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
    meter = db.get(Meter, meter_id)
    if meter is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Meter not found.")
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

    # Persist newly detected anomalies so the investigation queue is real and
    # investigation outcomes survive later re-forecasts. Existing rows (any
    # status) for the same meter+day are NEVER overwritten — a confirmed issue
    # or false positive stays decided. Detections are system-generated, so the
    # audit entry has a NULL actor (supported by the append-only audit schema).
    new_detections = 0
    for a in result.anomalies:
        already = db.execute(
            select(ResourceAnomaly.id).where(
                ResourceAnomaly.meter_id == meter.id,
                ResourceAnomaly.bucket_date == a.bucket_date,
            )
        ).scalar_one_or_none()
        if already is not None:
            continue
        db.add(
            ResourceAnomaly(
                meter_id=meter.id,
                bucket_date=a.bucket_date,
                observed_delta=a.observed_delta,
                expected_value=a.expected_value,
                upper_bound=a.upper_bound,
                detector_method=a.detector_method,
                severity_score=a.severity_score,
                explanation=a.explanation,
                anomaly_status="open_investigation",
            )
        )
        log_audit(
            db,
            actor_user_id=None,
            action="resources.anomaly.detected",
            entity_type="resource_anomaly",
            entity_id=f"{meter.code}:{a.bucket_date}",
            after_state={
                "observed_delta": str(a.observed_delta),
                "expected_value": str(a.expected_value),
                "upper_bound": str(a.upper_bound),
                "detector_method": a.detector_method,
                "status": "open_investigation",
            },
        )
        new_detections += 1
    if new_detections:
        db.commit()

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
    """Investigation queue. Extends the original thin payload additively with
    detector context and investigation outcome fields needed by the UI."""
    rows = db.execute(
        select(ResourceAnomaly, Meter)
        .join(Meter, ResourceAnomaly.meter_id == Meter.id)
        .order_by(desc(ResourceAnomaly.created_at))
        .limit(100)
    ).all()
    return [
        {
            "id": str(a.id),
            "meter_id": str(a.meter_id),
            "meter_code": m.code,
            "meter_label": m.label,
            "bucket_date": a.bucket_date,
            "observed_delta": float(a.observed_delta),
            "expected_value": float(a.expected_value) if a.expected_value is not None else None,
            "upper_bound": float(a.upper_bound) if a.upper_bound is not None else None,
            "detector_method": a.detector_method,
            "severity_score": a.severity_score,
            "explanation": a.explanation,
            "anomaly_status": a.anomaly_status,
            "investigation_note": a.investigation_note,
            "investigated_by": str(a.investigated_by) if a.investigated_by else None,
            "created_at": a.created_at.isoformat(),
        }
        for a, m in rows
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


# ------------------------------------------------------------------------------
# Governed grounded AI anomaly explanation (Slice 3 — AI layer, advisory only)
# ------------------------------------------------------------------------------

# FIXED backend-side disclaimer, emitted on EVERY response (AI success AND
# fallback). The AI can never override or omit it.
ANOMALY_EXPLANATION_DISCLAIMER = (
    "This is an indication for investigation — not a confirmed fault."
)

_ANOMALY_SYSTEM_PROMPT = (
    "You are the EcoLearn AI facilities anomaly explainer for Kenyan university "
    "campus meters. You receive the recorded anomaly facts ONLY (measured values, "
    "thresholds, detector output). You NEVER claim a confirmed fault, leak, or "
    "issue — every anomaly is only an indication that warrants physical "
    "investigation. Never invent readings, buildings, timestamps, or thresholds "
    "not present in the facts. Return JSON: {\"possible_causes\": [string], "
    "\"inspection_checklist\": [string]}. possible_causes: at most 6 short cause "
    "hypotheses ranked by likelihood given the facts. inspection_checklist: at "
    "most 8 concrete physical/administrative checks a facilities officer can "
    "perform on site."
)

# Deterministic fallback content derived from the anomaly's utility type —
# zero AI, used whenever the AI path fails, is disabled, or returns output that
# asserts a confirmed fault.
_DETERMINISTIC_CAUSES: dict[str, list[str]] = {
    "water": [
        "A genuine consumption spike (event day, extra occupants, irrigation)",
        "A possible leak — physical inspection is required before confirming anything",
        "A meter reading or data-entry error (typo, wrong meter, misread dial)",
        "An estimation artifact: limited history can skew the expected-value baseline",
    ],
    "electricity": [
        "New or extended high-load equipment use (events, maintenance, added appliances)",
        "An HVAC, lighting, or equipment schedule change on that day",
        "A meter reading or data-entry error (typo, wrong meter, misread display)",
        "An estimation artifact: limited history can skew the expected-value baseline",
    ],
}
_DETERMINISTIC_CHECKLIST: dict[str, list[str]] = {
    "water": [
        "Compare the reading against the previous day's record and any meter photo",
        "Walk the building: check open taps, running cisterns, and hose/irrigation points",
        "Ask site staff about tank refills, cleaning days, or fire-system testing that day",
        "Verify the recorded value against the physical meter dial (rule out typos)",
        "Inspect exposed pipework, joints, and fittings for drips or damp patches",
        "Check whether the meter was replaced, reset, or tampered with around the bucket date",
    ],
    "electricity": [
        "Compare the reading against the previous day's record and any meter photo",
        "Check for newly connected or left-on high-load equipment",
        "Verify the recorded value against the physical meter display (rule out typos)",
        "Inspect distribution boards for tripped breakers, hot smells, or damage",
        "Review HVAC/lighting/equipment schedules for changes on that day",
        "Check whether the meter was replaced or reset around the bucket date",
    ],
}
_GENERIC_CAUSES = _DETERMINISTIC_CAUSES["water"]
_GENERIC_CHECKLIST = _DETERMINISTIC_CHECKLIST["water"]

# Any AI output asserting a confirmed fault is dropped (honesty rule: anomalies
# are indicators for investigation, never proof).
_FORBIDDEN_CONFIRMATION_PHRASES = (
    "confirmed fault",
    "confirmed leak",
    "confirmed issue",
    "confirmed burst",
    "proven leak",
    "proven fault",
    "definitely a leak",
    "definitely a fault",
    "certainly a leak",
    "certainly a fault",
    "the leak is confirmed",
    "the fault is confirmed",
)


class AnomalyExplanationOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    possible_causes: list[str] = Field(min_length=1, max_length=6)
    inspection_checklist: list[str] = Field(min_length=1, max_length=8)


def _claim_safe(text: str) -> bool:
    lowered = (text or "").lower()
    return not any(phrase in lowered for phrase in _FORBIDDEN_CONFIRMATION_PHRASES)


def _parse_anomaly_explanation_text(raw: str) -> AnomalyExplanationOutput | None:
    """Parse a cached/plain completion into AnomalyExplanationOutput (None if malformed)."""
    try:
        return AnomalyExplanationOutput.model_validate(json.loads((raw or "").strip()))
    except (ValueError, TypeError, ValidationError):
        return None


def _deterministic_anomaly_explanation(utility_type: str) -> dict:
    return {
        "possible_causes": list(_DETERMINISTIC_CAUSES.get(utility_type, _GENERIC_CAUSES)),
        "inspection_checklist": list(_DETERMINISTIC_CHECKLIST.get(utility_type, _GENERIC_CHECKLIST)),
    }


def _anomaly_facts(anomaly: ResourceAnomaly, meter: Meter, building: Building | None) -> dict:
    """Facts for the AI prompt AND the cache payload — anomaly row + meter + building only."""
    return {
        "meter_code": meter.code,
        "meter_label": meter.label,
        "utility_type": meter.utility_type,
        "unit": meter.unit,
        "reading_kind": meter.reading_kind,
        "building": building.name if building is not None else None,
        "bucket_date": anomaly.bucket_date,
        "observed_delta": float(anomaly.observed_delta),
        "expected_value": float(anomaly.expected_value) if anomaly.expected_value is not None else None,
        "upper_bound": float(anomaly.upper_bound) if anomaly.upper_bound is not None else None,
        "detector_method": anomaly.detector_method,
        "severity_score": float(anomaly.severity_score),
        "detector_explanation": anomaly.explanation,
        "anomaly_status": anomaly.anomaly_status,
        "detected_at": anomaly.created_at.isoformat() if anomaly.created_at else None,
    }


def _facility_reference_text(db: Session, utility_type: str) -> dict | None:
    """Approved facilities reference lesson already seeded in this repo (water only today)."""
    if utility_type != "water":
        return None
    lesson = (
        db.execute(
            select(Lesson).where(
                Lesson.slug == "water-anomaly-investigation", Lesson.is_approved.is_(True)
            )
        )
        .scalars()
        .first()
    )
    if lesson is None:
        return None
    return {"title": lesson.title, "body_markdown": lesson.body_markdown}


@router.post("/anomalies/{anomaly_id}/ai-explanation")
def explain_anomaly_with_ai(
    anomaly_id: UUID,
    request: Request,
    actor: AuthenticatedUser = Depends(require_roles(Role.FACILITIES_STAFF, Role.ADMIN)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    """Grounded AI explanation of an open anomaly (facilities_staff/admin only).

    READ-ONLY: never writes meter corrections, never creates work orders, never
    changes the anomaly status. Grounded on the anomaly row facts (type, measured
    values, thresholds, building, timestamps) plus approved facilities reference
    text already in the repo. Every response carries the FIXED disclaimer. AI
    failure/disabled -> deterministic checklist derived from the anomaly type
    (source "deterministic_fallback", same disclaimer). Cross-institution
    anomalies are indistinguishable from missing ones (404, never 403).
    """
    anomaly = db.get(ResourceAnomaly, anomaly_id)
    if anomaly is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Anomaly not found.")
    meter = db.get(Meter, anomaly.meter_id)
    if meter is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Anomaly not found.")
    building = db.get(Building, meter.building_id)
    # Scope guard: an anomaly outside the caller's institution returns 404 so
    # existence in another institution is never revealed (no 403 leak).
    if (
        actor.institution_id is None
        or building is None
        or building.institution_id != actor.institution_id
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Anomaly not found.")

    def fallback() -> dict:
        payload = _deterministic_anomaly_explanation(meter.utility_type)
        return {
            "status": "ok",
            "source": "deterministic_fallback",
            "possible_causes": payload["possible_causes"],
            "inspection_checklist": payload["inspection_checklist"],
            "disclaimer": ANOMALY_EXPLANATION_DISCLAIMER,
        }

    gateway: AIGateway = request.app.state.ai_gateway
    facts = _anomaly_facts(anomaly, meter, building)
    reference = _facility_reference_text(db, meter.utility_type)
    messages = [
        {"role": "system", "content": _ANOMALY_SYSTEM_PROMPT},
        {
            "role": "user",
            "content": json.dumps(
                {"anomaly_facts": facts, "reference_playbook": reference},
                ensure_ascii=False,
            ),
        },
    ]
    parsed_holder: dict[str, object] = {}

    def invoke():
        parsed, resp = gateway.generate_json(
            AITask.GROUNDED_RAG_EXPLAIN,
            messages,
            AnomalyExplanationOutput,
            temperature=0.1,
            max_tokens=700,
        )
        parsed_holder["parsed"] = parsed
        return resp

    try:
        resp, _meta = AIGovernor().run(
            db,
            user=actor,
            request=request,
            task=AITask.GROUNDED_RAG_EXPLAIN.value,
            scope=f"resources_anomaly_{anomaly.id}",
            payload_for_cache={"anomaly_id": str(anomaly.id), "facts": facts},
            settings=settings,
            cacheable=True,
            invoke=invoke,
        )
    except AIRateLimitedError as exc:
        raise HTTPException(
            status_code=429,
            detail={
                "limit": exc.limit,
                "used": exc.used,
                "reset_at": exc.reset_at.isoformat(),
                "timezone": settings.ai_rate_limit_timezone,
            },
        )
    except AIGatewayUnavailableError:
        return fallback()  # governor already persisted honest telemetry where applicable
    except Exception:
        db.rollback()
        return fallback()

    # Cache hits return before invoke() runs: re-parse from the completion text.
    parsed = parsed_holder.get("parsed")
    if parsed is None and resp is not None and getattr(resp, "text", ""):
        parsed = _parse_anomaly_explanation_text(resp.text)
    if parsed is None:
        db.rollback()
        return fallback()

    # Honesty sanitation: drop any AI sentence that asserts a confirmed fault;
    # if either list empties, the deterministic fallback covers the whole answer.
    causes = [c for c in parsed.possible_causes if _claim_safe(c) and len(c.strip()) >= 3]
    checklist = [c for c in parsed.inspection_checklist if _claim_safe(c) and len(c.strip()) >= 3]
    if not causes or not checklist:
        db.rollback()
        return fallback()
    return {
        "status": "ok",
        "source": "ai",
        "possible_causes": causes,
        "inspection_checklist": checklist,
        "disclaimer": ANOMALY_EXPLANATION_DISCLAIMER,
    }
