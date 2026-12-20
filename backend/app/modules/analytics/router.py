"""Module 6: Institutional Sustainability Dashboard (traceable KPIs, null != 0)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import AuthenticatedUser, Role, require_roles
from app.modules.carbon.models import CarbonCalculation
from app.modules.challenges.models import ChallengeSubmission, PointLedger
from app.modules.education.models import AssessmentAttempt
from app.modules.resources.models import ResourceAnomaly, ResourceReading
from app.modules.waste.models import WasteClassification, WasteRecoveryRecord

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


def _kpi(
    *,
    key: str,
    value: float | int | None,
    unit: str,
    data_source: str,
    period: str,
    calculation_method: str,
    contains_synthetic_data: bool = False,
    empty_status: str = "no_verified_data",
) -> dict:
    return {
        "key": key,
        "value": value,
        "unit": unit,
        "status": "ok" if value is not None else empty_status,
        "data_source": data_source,
        "period": period,
        "calculation_method": calculation_method,
        "contains_synthetic_data": contains_synthetic_data,
    }


@router.get("/dashboard")
def institutional_dashboard(
    include_synthetic: bool = Query(default=False),
    _: AuthenticatedUser = Depends(require_roles(Role.MANAGEMENT, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    """STRICTLY management/admin only — educators use /api/education/cohort-progress!"""
    settings = get_settings()
    allow_synth = include_synthetic or settings.demo_mode
    period = "all_time (Africa/Nairobi)"

    # 1. Verified waste recovery (ONLY evidence-backed & verified!)
    rec_stmt = select(func.sum(WasteRecoveryRecord.weight_kg)).where(
        WasteRecoveryRecord.verified_by.is_not(None),
        WasteRecoveryRecord.evidence_storage_key.is_not(None),
    )
    if not allow_synth:
        rec_stmt = rec_stmt.where(WasteRecoveryRecord.source_type != "synthetic_demo")
    verified_recovery = db.execute(rec_stmt).scalar()
    synth_recovery = (
        allow_synth
        and (
            db.execute(
                select(func.count(WasteRecoveryRecord.id)).where(
                    WasteRecoveryRecord.source_type == "synthetic_demo"
                )
            ).scalar()
            or 0
        )
        > 0
    )

    # 2. Waste classifications (explicitly kept separate from verified recovery!)
    cls_count = db.execute(select(func.count(WasteClassification.id))).scalar() or 0

    # 3. Resource readings & open anomalies
    res_stmt = select(func.count(ResourceReading.id)).where(ResourceReading.voided_at.is_(None))
    if not allow_synth:
        res_stmt = res_stmt.where(ResourceReading.source_type != "synthetic_demo")
    reading_count = db.execute(res_stmt).scalar() or 0
    synth_readings = (
        allow_synth
        and (
            db.execute(
                select(func.count(ResourceReading.id)).where(
                    ResourceReading.source_type == "synthetic_demo",
                    ResourceReading.voided_at.is_(None),
                )
            ).scalar()
            or 0
        )
        > 0
    )
    open_anomalies = (
        db.execute(
            select(func.count(ResourceAnomaly.id)).where(ResourceAnomaly.anomaly_status == "open_investigation")
        ).scalar()
        or 0
    )

    # 4. Institutional carbon estimates
    carbon_sum = db.execute(
        select(func.sum(CarbonCalculation.total_kg_co2e)).where(CarbonCalculation.scope == "institutional")
    ).scalar()

    # 5. Education attempts & avg score
    attempts = db.execute(select(func.count(AssessmentAttempt.id))).scalar() or 0
    avg_score = db.execute(select(func.avg(AssessmentAttempt.score_pct))).scalar()

    # 6. Verified participation points vs self-reported pending
    verified_pts = db.execute(select(func.sum(PointLedger.points))).scalar()
    pending_subs = (
        db.execute(
            select(func.count(ChallengeSubmission.id)).where(
                ChallengeSubmission.verification_status == "self_reported"
            )
        ).scalar()
        or 0
    )

    any_synthetic = synth_recovery or synth_readings
    return {
        "contains_synthetic_data": any_synthetic,
        "include_synthetic_applied": allow_synth,
        "kpis": [
            _kpi(
                key="verified_waste_recovery_kg",
                value=round(float(verified_recovery), 3) if verified_recovery is not None else None,
                unit="kg",
                data_source="waste_recovery_records",
                period=period,
                calculation_method="SUM(weight_kg) WHERE evidence_storage_key IS NOT NULL AND verified_by IS NOT NULL",
                contains_synthetic_data=synth_recovery,
            ),
            _kpi(
                key="waste_items_classified",
                value=cls_count if cls_count > 0 else None,
                unit="items",
                data_source="waste_classifications",
                period=period,
                calculation_method="COUNT(*) — advisory AI item classifications (NOT equal to recycled weight)",
                empty_status="no_data",
            ),
            _kpi(
                key="active_meter_readings",
                value=reading_count if reading_count > 0 else None,
                unit="readings",
                data_source="resource_readings",
                period=period,
                calculation_method="COUNT(*) WHERE voided_at IS NULL",
                contains_synthetic_data=synth_readings,
                empty_status="insufficient_history",
            ),
            _kpi(
                key="open_resource_investigations",
                value=open_anomalies,
                unit="alerts",
                data_source="resource_anomalies",
                period=period,
                calculation_method="COUNT(*) WHERE anomaly_status = 'open_investigation' (indicators, not proven leaks)",
            ),
            _kpi(
                key="institutional_carbon_kg_co2e",
                value=round(float(carbon_sum), 4) if carbon_sum is not None else None,
                unit="kg CO2e",
                data_source="carbon_calculations",
                period=period,
                calculation_method="SUM(total_kg_co2e) WHERE scope = 'institutional' (deterministic snapshotted factors)",
            ),
            _kpi(
                key="assessment_average_score_pct",
                value=round(float(avg_score), 2) if avg_score is not None else None,
                unit="%",
                data_source="assessment_attempts",
                period=period,
                calculation_method=f"AVG(score_pct) across {attempts} attempt(s)",
                empty_status="no_data",
            ),
            _kpi(
                key="verified_challenge_points",
                value=int(verified_pts) if verified_pts is not None else None,
                unit="points",
                data_source="point_ledger",
                period=period,
                calculation_method=f"SUM(points) strictly from verified submissions ({pending_subs} self-reported pending)",
            ),
        ],
    }
