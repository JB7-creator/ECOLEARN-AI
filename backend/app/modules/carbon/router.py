"""Module 4: Deterministic Carbon Footprint Calculator API."""

from __future__ import annotations

from decimal import Decimal
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.database import get_db
from app.core.security import AuthenticatedUser, Role, get_current_user, require_roles
from app.modules.carbon.formulas import CarbonInput, FactorSnapshot, calculate_carbon_footprint
from app.modules.carbon.models import CarbonCalculation, EmissionFactor

router = APIRouter(prefix="/api/carbon", tags=["carbon"])


class EmissionFactorCreateRequest(BaseModel):
    category: Literal["transport", "electricity", "waste", "diet"]
    factor_key: str = Field(min_length=2, max_length=80)
    label: str = Field(min_length=2, max_length=160)
    region: str = Field(default="KE", max_length=16)
    value: Decimal = Field(ge=0)
    unit: str = Field(min_length=2, max_length=48)
    factor_version: str = Field(min_length=2, max_length=40)
    source_citation: str = Field(min_length=5, max_length=400)
    verification_status: Literal["pending_primary_pdf_check", "verified"] = "verified"


class CarbonCalculateRequest(BaseModel):
    scope: Literal["individual", "institutional"] = "individual"
    building_id: UUID | None = None
    period_label: str = Field(default="monthly", max_length=40)
    days_in_period: int = Field(default=30, ge=1, le=366)
    transport_mode_key: str = "matatu_bus"
    transport_km_per_day: Decimal = Field(default=Decimal("0"), ge=0)
    electricity_kwh: Decimal = Field(default=Decimal("0"), ge=0)
    electricity_factor_key: str = "grid_ke"
    waste_kg: Decimal = Field(default=Decimal("0"), ge=0)
    recycled_fraction: Decimal = Field(default=Decimal("0"), ge=0, le=1)
    diet_key: str | None = None


def _latest_factor(db: Session, category: str, factor_key: str) -> FactorSnapshot:
    row = (
        db.execute(
            select(EmissionFactor)
            .where(EmissionFactor.category == category, EmissionFactor.factor_key == factor_key)
            .order_by(desc(EmissionFactor.created_at))
            .limit(1)
        )
        .scalar_one_or_none()
    )
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Emission factor '{category}:{factor_key}' not found.",
        )
    return FactorSnapshot(
        category=row.category,
        factor_key=row.factor_key,
        factor_version=row.factor_version,
        value=Decimal(str(row.value)),
        unit=row.unit,
        source_citation=row.source_citation,
        verification_status=row.verification_status,
    )


@router.get("/factors")
def list_factors(
    _: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    rows = (
        db.execute(select(EmissionFactor).order_by(EmissionFactor.category, desc(EmissionFactor.created_at)))
        .scalars()
        .all()
    )
    return [
        {
            "id": str(f.id),
            "category": f.category,
            "factor_key": f.factor_key,
            "label": f.label,
            "region": f.region,
            "value": float(f.value),
            "unit": f.unit,
            "factor_version": f.factor_version,
            "source_citation": f.source_citation,
            "verification_status": f.verification_status,
        }
        for f in rows
    ]


@router.post("/factors", status_code=status.HTTP_201_CREATED)
def add_factor_version(
    payload: EmissionFactorCreateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_roles(Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    ef = EmissionFactor(
        category=payload.category,
        factor_key=payload.factor_key,
        label=payload.label,
        region=payload.region,
        value=payload.value,
        unit=payload.unit,
        factor_version=payload.factor_version,
        source_citation=payload.source_citation,
        verification_status=payload.verification_status,
    )
    db.add(ef)
    log_audit(
        db,
        actor_user_id=actor.id,
        action="carbon.factor.version_added",
        entity_type="emission_factor",
        entity_id=f"{payload.category}:{payload.factor_key}:{payload.factor_version}",
        after_state={"value": str(payload.value), "unit": payload.unit, "source": payload.source_citation},
        request_id=getattr(request.state, "request_id", None),
    )
    db.commit()
    db.refresh(ef)
    return {"id": str(ef.id), "factor_key": ef.factor_key, "factor_version": ef.factor_version}


@router.post("/calculate", status_code=status.HTTP_201_CREATED)
def calculate_footprint(
    payload: CarbonCalculateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if payload.scope == "institutional" and user.role not in {
        Role.FACILITIES_STAFF,
        Role.MANAGEMENT,
        Role.ADMIN,
    }:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only facilities_staff, management, or admin can run institutional carbon calculations.",
        )

    diet_factor = _latest_factor(db, "diet", payload.diet_key) if payload.diet_key else None
    result = calculate_carbon_footprint(
        CarbonInput(
            days_in_period=payload.days_in_period,
            transport_km_per_day=payload.transport_km_per_day,
            transport_factor=_latest_factor(db, "transport", payload.transport_mode_key),
            electricity_kwh=payload.electricity_kwh,
            electricity_factor=_latest_factor(db, "electricity", payload.electricity_factor_key),
            waste_kg=payload.waste_kg,
            recycled_fraction=payload.recycled_fraction,
            landfill_factor=_latest_factor(db, "waste", "landfill_mixed"),
            diverted_factor=_latest_factor(db, "waste", "diverted_recycled"),
            diet_factor=diet_factor,
        )
    )

    record = CarbonCalculation(
        user_id=user.id,
        building_id=payload.building_id,
        scope=payload.scope,
        period_label=payload.period_label,
        formula_version=result.formula_version,
        inputs_json=payload.model_dump(mode="json"),
        breakdown_json={k: float(v) for k, v in result.breakdown_kg_co2e.items()},
        factors_snapshot_json=result.factors_snapshot,
        assumptions_json=result.assumptions,
        recommendations_json=result.recommendations,
        total_kg_co2e=result.total_kg_co2e,
        largest_category=result.largest_category,
        provisional=result.provisional,
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    return {
        "id": str(record.id),
        "scope": record.scope,
        "formula_version": record.formula_version,
        "total_kg_co2e": float(record.total_kg_co2e),
        "breakdown_kg_co2e": record.breakdown_json,
        "largest_category": record.largest_category,
        "factors_snapshot": record.factors_snapshot_json,
        "assumptions": record.assumptions_json,
        "recommendations": record.recommendations_json,
        "provisional": record.provisional,
        "created_at": record.created_at.isoformat(),
    }


@router.get("/history")
def carbon_history(
    scope: Literal["individual", "institutional"] = "individual",
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    if scope == "institutional":
        if user.role not in {Role.FACILITIES_STAFF, Role.MANAGEMENT, Role.ADMIN}:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden scope.")
        stmt = select(CarbonCalculation).where(CarbonCalculation.scope == "institutional")
    else:
        stmt = select(CarbonCalculation).where(
            CarbonCalculation.scope == "individual",
            CarbonCalculation.user_id == user.id,
        )
    rows = db.execute(stmt.order_by(desc(CarbonCalculation.created_at)).limit(100)).scalars().all()
    return [
        {
            "id": str(r.id),
            "scope": r.scope,
            "period_label": r.period_label,
            "formula_version": r.formula_version,
            "total_kg_co2e": float(r.total_kg_co2e),
            "largest_category": r.largest_category,
            "breakdown_kg_co2e": r.breakdown_json,
            "factors_snapshot": r.factors_snapshot_json,
            "provisional": r.provisional,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]
