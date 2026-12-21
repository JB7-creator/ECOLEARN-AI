"""Module 2: AI Waste Classification (honest 503 when absent) & Evidence-Backed Recovery."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.database import get_db
from app.core.security import AuthenticatedUser, Role, get_current_user, require_roles
from app.core.storage import StorageRouter, validate_and_sanitize_image
from app.modules.waste.models import (
    WasteClassification,
    WasteCollection,
    WasteDisposalRule,
    WasteRecoveryRecord,
)
from app.services.ai_gateway import AIGateway, AIGatewayUnavailableError
from app.services.waste_cv import WasteCVService, WasteModelUnavailableError

router = APIRouter(prefix="/api/waste", tags=["waste"])


class DisposalRuleUpsertRequest(BaseModel):
    display_name: str = Field(min_length=2, max_length=120)
    bin_label: str = Field(min_length=2, max_length=120)
    bin_color_hint: str = Field(default="neutral", max_length=40)
    instructions: str = Field(min_length=5)
    collector_note: str = Field(default="", max_length=240)
    recyclable: bool = False
    requires_special_handling: bool = False


class CollectionCreateRequest(BaseModel):
    building_id: UUID | None = None
    category_key: str = Field(min_length=2, max_length=64)
    weight_kg: Decimal = Field(gt=0)
    source_type: str = "manual"
    notes: str = ""


class RecoveryCreateRequest(BaseModel):
    collection_id: UUID | None = None
    category_key: str = Field(min_length=2, max_length=64)
    weight_kg: Decimal = Field(gt=0)
    recovery_partner: str = Field(min_length=2, max_length=180)
    evidence_storage_backend: str | None = None
    evidence_storage_key: str | None = None
    mark_verified: bool = False
    source_type: str = "manual"


@router.get("/rules")
def list_disposal_rules(
    _: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    rows = db.execute(select(WasteDisposalRule).order_by(WasteDisposalRule.display_name)).scalars().all()
    return [
        {
            "category_key": r.category_key,
            "display_name": r.display_name,
            "bin_label": r.bin_label,
            "bin_color_hint": r.bin_color_hint,
            "instructions": r.instructions,
            "collector_note": r.collector_note,
            "recyclable": r.recyclable,
            "requires_special_handling": r.requires_special_handling,
        }
        for r in rows
    ]


@router.put("/rules/{category_key}")
def upsert_disposal_rule(
    category_key: str,
    payload: DisposalRuleUpsertRequest,
    actor: AuthenticatedUser = Depends(require_roles(Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    rule = db.execute(
        select(WasteDisposalRule).where(WasteDisposalRule.category_key == category_key)
    ).scalar_one_or_none()
    if rule is None:
        rule = WasteDisposalRule(category_key=category_key, **payload.model_dump())
        db.add(rule)
        action = "waste.rule.created"
    else:
        for k, v in payload.model_dump().items():
            setattr(rule, k, v)
        action = "waste.rule.updated"
    log_audit(
        db,
        actor_user_id=actor.id,
        action=action,
        entity_type="waste_disposal_rule",
        entity_id=category_key,
        after_state=payload.model_dump(),
    )
    db.commit()
    return {"category_key": rule.category_key, "display_name": rule.display_name}


@router.post("/classify", status_code=status.HTTP_201_CREATED)
def classify_waste_image(
    request: Request,
    file: UploadFile = File(...),
    building_id: UUID | None = Form(default=None),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Sync CPU inference route: validate, strip EXIF, classify, optionally request advisory opinion."""
    cv_service: WasteCVService = request.app.state.waste_cv
    if not cv_service.is_ready:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Waste classification model artifact is not loaded yet. "
                "Train and deploy MobileNetV3-Small first — EcoLearn AI never fabricates guesses."
            ),
        )

    raw = file.file.read()
    clean = validate_and_sanitize_image(raw)

    try:
        pred = cv_service.predict(clean.data)
    except WasteModelUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    storage: StorageRouter = request.app.state.storage_router
    stored = storage.store_image(clean.data, namespace="waste")

    # Optional advisory second opinion ONLY when MobileNetV3 flags uncertainty!
    advisory: dict | None = None
    if pred.needs_human_review:
        gateway: AIGateway | None = getattr(request.app.state, "ai_gateway", None)
        if gateway is not None and gateway.settings.ai_gateway_enabled:
            try:
                gw_resp = gateway.vision_second_opinion(
                    clean.data,
                    clean.content_type,
                    cv_service.labels,
                    pred.category_key,
                    pred.confidence,
                )
                try:
                    parsed = json.loads(gw_resp.text)
                except Exception:
                    parsed = {"raw_note": gw_resp.text}
                advisory = {
                    "label": gw_resp.advisory_label or "advisory_second_opinion",
                    "provider": gw_resp.provider,
                    "model": gw_resp.model,
                    "suggestion": parsed,
                    "warnings": list(gw_resp.warnings),
                }
            except AIGatewayUnavailableError:
                advisory = None

    rule = db.execute(
        select(WasteDisposalRule).where(WasteDisposalRule.category_key == pred.category_key)
    ).scalar_one_or_none()

    record = WasteClassification(
        user_id=user.id,
        building_id=building_id,
        category_key=pred.category_key,
        confidence=pred.confidence,
        top2_margin=pred.top2_margin,
        needs_human_review=pred.needs_human_review,
        model_version=pred.model_version,
        image_storage_backend=stored.backend,
        image_storage_key=stored.key,
        advisory_second_opinion=advisory,
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    return {
        "id": str(record.id),
        "category_key": record.category_key,
        "confidence": record.confidence,
        "top2_margin": record.top2_margin,
        "needs_human_review": record.needs_human_review,
        "model_version": record.model_version,
        "probabilities": pred.probabilities,
        "advisory_second_opinion": record.advisory_second_opinion,
        "disposal_rule": (
            {
                "display_name": rule.display_name,
                "bin_label": rule.bin_label,
                "instructions": rule.instructions,
                "collector_note": rule.collector_note,
                "recyclable": rule.recyclable,
                "requires_special_handling": rule.requires_special_handling,
            }
            if rule is not None
            else None
        ),
        "honesty_note": "Classification guides sorting only and does NOT count as verified recycled weight.",
        "created_at": record.created_at.isoformat(),
    }


@router.get("/classifications")
def list_classifications(
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    stmt = select(WasteClassification)
    if user.role not in {Role.WASTE_STAFF, Role.ADMIN}:
        stmt = stmt.where(WasteClassification.user_id == user.id)
    rows = db.execute(stmt.order_by(desc(WasteClassification.created_at)).limit(100)).scalars().all()
    return [
        {
            "id": str(r.id),
            "category_key": r.category_key,
            "confidence": r.confidence,
            "top2_margin": r.top2_margin,
            "needs_human_review": r.needs_human_review,
            "model_version": r.model_version,
            "advisory_second_opinion": r.advisory_second_opinion,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/collections", status_code=status.HTTP_201_CREATED)
def log_collection(
    payload: CollectionCreateRequest,
    actor: AuthenticatedUser = Depends(require_roles(Role.WASTE_STAFF, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    rec = WasteCollection(
        building_id=payload.building_id,
        category_key=payload.category_key,
        weight_kg=payload.weight_kg,
        source_type=payload.source_type,
        recorded_by=actor.id,
        notes=payload.notes,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return {"id": str(rec.id), "category_key": rec.category_key, "weight_kg": float(rec.weight_kg)}


@router.post("/recovery", status_code=status.HTTP_201_CREATED)
def log_recovery(
    payload: RecoveryCreateRequest,
    actor: AuthenticatedUser = Depends(require_roles(Role.WASTE_STAFF, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    """CRITICAL: Recovery records are stored UNVERIFIED until a real private-storage
    upload and independent reviewer workflow exist.

    A manually typed `evidence_storage_key` does NOT establish verified recovery:
    `mark_verified` is rejected outright (HTTP 422). The evidence backend/key are
    stored as a reference for the future upload + reviewer workflow only.
    """
    if payload.mark_verified:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                "Verified recovery is not yet available. Recovery records are stored "
                "unverified until a real private-storage upload and independent reviewer "
                "workflow is implemented; a manually typed storage key does not establish "
                "verified recovery. Send mark_verified=false (or omit it) to save an "
                "unverified recovery record."
            ),
        )
    rec = WasteRecoveryRecord(
        collection_id=payload.collection_id,
        category_key=payload.category_key,
        weight_kg=payload.weight_kg,
        recovery_partner=payload.recovery_partner,
        evidence_storage_backend=payload.evidence_storage_backend,
        evidence_storage_key=payload.evidence_storage_key,
        source_type=payload.source_type,
        recorded_by=actor.id,
        verified_by=None,
        verified_at=None,
    )
    db.add(rec)
    log_audit(
        db,
        actor_user_id=actor.id,
        action="waste.recovery.logged",
        entity_type="waste_recovery_record",
        entity_id=payload.category_key,
        after_state={
            "weight_kg": str(payload.weight_kg),
            "verified": False,
            "has_evidence": bool(payload.evidence_storage_key),
            "note": "unverified pending upload+reviewer workflow",
        },
    )
    db.commit()
    db.refresh(rec)
    return {
        "id": str(rec.id),
        "category_key": rec.category_key,
        "weight_kg": float(rec.weight_kg),
        "verified": rec.verified_by is not None,
    }


@router.get("/recovery")
def list_recovery(
    include_synthetic: bool = Query(default=False),
    _: AuthenticatedUser = Depends(require_roles(Role.WASTE_STAFF, Role.MANAGEMENT, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> list[dict]:
    stmt = select(WasteRecoveryRecord)
    if not include_synthetic:
        stmt = stmt.where(WasteRecoveryRecord.source_type != "synthetic_demo")
    rows = db.execute(stmt.order_by(desc(WasteRecoveryRecord.recovered_at)).limit(100)).scalars().all()
    return [
        {
            "id": str(r.id),
            "category_key": r.category_key,
            "weight_kg": float(r.weight_kg),
            "recovery_partner": r.recovery_partner,
            "verified": r.verified_by is not None,
            "source_type": r.source_type,
            "recovered_at": r.recovered_at.isoformat(),
        }
        for r in rows
    ]
