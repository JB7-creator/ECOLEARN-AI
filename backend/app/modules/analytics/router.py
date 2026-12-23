"""Module 6: Institutional Sustainability Dashboard (traceable KPIs, null != 0).

Slice 3 (AI layer): governed management insight synthesis. The AI is fed ONLY
``compute_institutional_dashboard`` KPI envelopes — it never computes official
statistics itself — and every stored recommendation carries evidence pointers
validated against the keys/values actually present in the supplied envelopes.
"""

from __future__ import annotations

import json
from datetime import date, datetime, time, timedelta, timezone
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.security import AuthenticatedUser, Role, require_roles
from app.modules.ai.models import AIRecommendationModel
from app.modules.ai.service import AIGovernor, AIRateLimitedError
from app.modules.carbon.models import CarbonCalculation
from app.modules.challenges.models import ChallengeSubmission, PointLedger
from app.modules.education.models import AssessmentAttempt
from app.modules.resources.models import ResourceAnomaly, ResourceReading
from app.modules.waste.models import WasteClassification, WasteRecoveryRecord
from app.services.ai_gateway import (
    AIGateway,
    AIGatewayUnavailableError,
    AITask,
)

router = APIRouter(prefix="/api/analytics", tags=["analytics"])

NAIROBI_TZ = ZoneInfo("Africa/Nairobi")
NAIROBI_TZ_LABEL = "Africa/Nairobi"


def parse_reporting_period(
    period_start: str | None,
    period_end: str | None,
) -> tuple[date, date, datetime, datetime] | None:
    """Validate an inclusive YYYY-MM-DD reporting window in Africa/Nairobi time.

    Returns ``(start_date, end_date, start_utc_inclusive, end_utc_exclusive)``
    or ``None`` when neither date is supplied. Raises HTTP 422 for partial,
    malformed, non-calendar, or reversed date ranges.
    """
    if period_start is None and period_end is None:
        return None
    if period_start is None or period_end is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Both period_start and period_end must be provided together.",
        )
    try:
        start_date = date.fromisoformat(period_start)
        end_date = date.fromisoformat(period_end)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Reporting period dates must be valid YYYY-MM-DD calendar dates.",
        ) from exc
    if start_date > end_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="period_start must not be after period_end.",
        )

    start_utc = datetime.combine(start_date, time.min, tzinfo=NAIROBI_TZ).astimezone(timezone.utc)
    end_utc_exclusive = datetime.combine(
        end_date + timedelta(days=1), time.min, tzinfo=NAIROBI_TZ
    ).astimezone(timezone.utc)
    return start_date, end_date, start_utc, end_utc_exclusive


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


def compute_institutional_dashboard(
    *,
    db: Session,
    include_synthetic: bool = False,
    period_start: str | None = None,
    period_end: str | None = None,
    settings: Settings | None = None,
) -> dict:
    """Compute institutional KPIs, optionally bounded by an inclusive Africa/Nairobi period."""
    cfg = settings if isinstance(settings, Settings) else get_settings()
    allow_synth = include_synthetic or cfg.demo_mode
    window = parse_reporting_period(period_start, period_end)

    if window is not None:
        start_date, end_date, start_utc, end_utc = window
        start_str = start_date.isoformat()
        end_str = end_date.isoformat()
        period = f"{start_str} to {end_str} ({NAIROBI_TZ_LABEL})"
    else:
        start_str = None
        end_str = None
        start_utc = None
        end_utc = None
        period = f"all_time ({NAIROBI_TZ_LABEL})"

    # 1. Verified waste recovery (ONLY evidence-backed & verified!)
    rec_stmt = select(func.sum(WasteRecoveryRecord.weight_kg)).where(
        WasteRecoveryRecord.verified_by.is_not(None),
        WasteRecoveryRecord.evidence_storage_key.is_not(None),
    )
    synth_rec_stmt = select(func.count(WasteRecoveryRecord.id)).where(
        WasteRecoveryRecord.source_type == "synthetic_demo",
        WasteRecoveryRecord.verified_by.is_not(None),
        WasteRecoveryRecord.evidence_storage_key.is_not(None),
    )
    if start_utc is not None and end_utc is not None:
        rec_stmt = rec_stmt.where(
            WasteRecoveryRecord.recovered_at >= start_utc,
            WasteRecoveryRecord.recovered_at < end_utc,
        )
        synth_rec_stmt = synth_rec_stmt.where(
            WasteRecoveryRecord.recovered_at >= start_utc,
            WasteRecoveryRecord.recovered_at < end_utc,
        )
    if not allow_synth:
        rec_stmt = rec_stmt.where(WasteRecoveryRecord.source_type != "synthetic_demo")
    verified_recovery = db.execute(rec_stmt).scalar()
    synth_recovery = allow_synth and ((db.execute(synth_rec_stmt).scalar() or 0) > 0)

    # 2. Waste classifications (explicitly kept separate from verified recovery!)
    cls_stmt = select(func.count(WasteClassification.id))
    if start_utc is not None and end_utc is not None:
        cls_stmt = cls_stmt.where(
            WasteClassification.created_at >= start_utc,
            WasteClassification.created_at < end_utc,
        )
    cls_count = db.execute(cls_stmt).scalar() or 0

    # 3. Resource readings & open anomalies
    res_stmt = select(func.count(ResourceReading.id)).where(ResourceReading.voided_at.is_(None))
    synth_res_stmt = select(func.count(ResourceReading.id)).where(
        ResourceReading.source_type == "synthetic_demo",
        ResourceReading.voided_at.is_(None),
    )
    if start_utc is not None and end_utc is not None:
        res_stmt = res_stmt.where(
            ResourceReading.recorded_at >= start_utc,
            ResourceReading.recorded_at < end_utc,
        )
        synth_res_stmt = synth_res_stmt.where(
            ResourceReading.recorded_at >= start_utc,
            ResourceReading.recorded_at < end_utc,
        )
    if not allow_synth:
        res_stmt = res_stmt.where(ResourceReading.source_type != "synthetic_demo")
    reading_count = db.execute(res_stmt).scalar() or 0
    synth_readings = allow_synth and ((db.execute(synth_res_stmt).scalar() or 0) > 0)

    anomaly_stmt = select(func.count(ResourceAnomaly.id)).where(
        ResourceAnomaly.anomaly_status == "open_investigation"
    )
    if start_str is not None and end_str is not None:
        anomaly_stmt = anomaly_stmt.where(
            ResourceAnomaly.bucket_date >= start_str,
            ResourceAnomaly.bucket_date <= end_str,
        )
    open_anomalies = db.execute(anomaly_stmt).scalar() or 0

    # 4. Institutional carbon estimates
    carbon_stmt = select(func.sum(CarbonCalculation.total_kg_co2e)).where(
        CarbonCalculation.scope == "institutional"
    )
    if start_utc is not None and end_utc is not None:
        carbon_stmt = carbon_stmt.where(
            CarbonCalculation.created_at >= start_utc,
            CarbonCalculation.created_at < end_utc,
        )
    carbon_sum = db.execute(carbon_stmt).scalar()

    # 5. Education attempts & avg score
    attempts_stmt = select(func.count(AssessmentAttempt.id))
    avg_score_stmt = select(func.avg(AssessmentAttempt.score_pct))
    if start_utc is not None and end_utc is not None:
        attempts_stmt = attempts_stmt.where(
            AssessmentAttempt.submitted_at >= start_utc,
            AssessmentAttempt.submitted_at < end_utc,
        )
        avg_score_stmt = avg_score_stmt.where(
            AssessmentAttempt.submitted_at >= start_utc,
            AssessmentAttempt.submitted_at < end_utc,
        )
    attempts = db.execute(attempts_stmt).scalar() or 0
    avg_score = db.execute(avg_score_stmt).scalar()

    # 6. Verified participation points vs self-reported pending
    pts_stmt = select(func.sum(PointLedger.points))
    pending_stmt = select(func.count(ChallengeSubmission.id)).where(
        ChallengeSubmission.verification_status == "self_reported"
    )
    if start_utc is not None and end_utc is not None:
        pts_stmt = pts_stmt.where(
            PointLedger.created_at >= start_utc,
            PointLedger.created_at < end_utc,
        )
        pending_stmt = pending_stmt.where(
            ChallengeSubmission.created_at >= start_utc,
            ChallengeSubmission.created_at < end_utc,
        )
    verified_pts = db.execute(pts_stmt).scalar()
    pending_subs = db.execute(pending_stmt).scalar() or 0

    any_synthetic = synth_recovery or synth_readings
    return {
        "period": period,
        "period_start": start_str,
        "period_end": end_str,
        "timezone": NAIROBI_TZ_LABEL,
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


@router.get("/dashboard")
def institutional_dashboard(
    include_synthetic: bool = Query(default=False),
    period_start: str | None = Query(default=None),
    period_end: str | None = Query(default=None),
    _: AuthenticatedUser = Depends(require_roles(Role.MANAGEMENT, Role.ADMIN)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    """STRICTLY management/admin only — educators use /api/education/cohort-progress!"""
    # Normalize defaults so direct Python callers omitting Query/Depends params stay compatible.
    start = period_start if isinstance(period_start, str) else None
    end = period_end if isinstance(period_end, str) else None
    cfg = settings if isinstance(settings, Settings) else None
    return compute_institutional_dashboard(
        db=db,
        include_synthetic=bool(include_synthetic),
        period_start=start,
        period_end=end,
        settings=cfg,
    )


# ------------------------------------------------------------------------------
# Governed management insight synthesis (Slice 3 — AI layer)
# ------------------------------------------------------------------------------

# Roles an AI recommendation may be addressed to (validated backend-side).
_INSIGHT_OWNER_ROLES = {role.value for role in Role}

_INSIGHTS_SYSTEM_PROMPT = (
    "You are the EcoLearn AI management insight synthesizer for institutional "
    "sustainability dashboards. You receive ONLY the official KPI envelopes below, "
    "already computed by deterministic backend code. You NEVER compute, re-derive, "
    "or invent statistics. Rules: (1) Cite evidence ONLY by the exact KPI keys "
    "present in the envelopes. (2) KPIs whose value is null are MISSING data — "
    "call them 'missing', never zero, never estimate them. (3) Never claim "
    "causation from correlation; frame recommendations as investigations or "
    "operational actions. (4) Never recommend altering official numbers. "
    "Return JSON: {\"recommendations\": [{\"title\": string, \"body\": string, "
    "\"evidence\": [{\"kpi_key\": string}], \"suggested_owner_role\": string, "
    "\"missing_data_note\": string}]}. suggested_owner_role must be one of: "
    "management, facilities_staff, waste_staff, educator, admin. "
    "Produce at most 5 recommendations, highest operational value first."
)


class InsightEvidenceRef(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kpi_key: str = Field(min_length=1, max_length=120)


class InsightRecommendation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=3, max_length=200)
    body: str = Field(min_length=10, max_length=2000)
    evidence: list[InsightEvidenceRef] = Field(min_length=1, max_length=7)
    suggested_owner_role: str | None = Field(default=None, max_length=32)
    missing_data_note: str | None = Field(default=None, max_length=500)


class InsightBundle(BaseModel):
    model_config = ConfigDict(extra="forbid")

    recommendations: list[InsightRecommendation] = Field(min_length=1, max_length=5)


class InsightDecisionRequest(BaseModel):
    action: Literal["accept", "dismiss"]


def _parse_insights_text(raw: str) -> InsightBundle | None:
    """Parse a cached/plain completion into InsightBundle (None if malformed)."""
    try:
        return InsightBundle.model_validate(json.loads((raw or "").strip()))
    except (ValueError, TypeError, ValidationError):
        return None


def _sanitize_insight_evidence(
    rec: InsightRecommendation, kpi_map: dict[str, dict]
) -> tuple[list[dict], int]:
    """Rebuild evidence strictly from the supplied envelopes.

    Unknown KPI keys are dropped (counted and reported honestly); every kept
    evidence pointer's value/unit/period/method come from the ENVELOPE row, never
    from model text, so the AI cannot attach invented numbers to a real key.
    """
    evidence: list[dict] = []
    dropped = 0
    for ref in rec.evidence:
        kpi = kpi_map.get(ref.kpi_key)
        if kpi is None:
            dropped += 1
            continue
        evidence.append(
            {
                "kpi_key": kpi["key"],
                "value": kpi["value"],
                "unit": kpi["unit"],
                "status": kpi["status"],
                "period": kpi["period"],
                "calculation_method": kpi["calculation_method"],
                "contains_synthetic_data": kpi["contains_synthetic_data"],
            }
        )
    return evidence, dropped


def _list_recommendation_rows(db: Session, limit: int = 100) -> list[dict]:
    rows = (
        db.execute(select(AIRecommendationModel).order_by(desc(AIRecommendationModel.created_at)).limit(limit))
        .scalars()
        .all()
    )
    return [_recommendation_payload(row) for row in rows]


def _recommendation_payload(row: AIRecommendationModel) -> dict:
    return {
        "id": str(row.id),
        "kind": row.kind,
        "status": row.status,
        "title": row.title,
        "body": row.body,
        "evidence": row.evidence_json or [],
        "suggested_owner_role": row.suggested_owner_role,
        "period_label": row.period_label,
        "is_synthetic": row.is_synthetic,
        "missing_data_note": row.missing_data_note,
        "provider": row.provider,
        "model": row.model,
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "decided_at": row.decided_at.isoformat() if row.decided_at else None,
        "decided_by": str(row.decided_by_user_id) if row.decided_by_user_id else None,
    }


def _unavailable_payload(db: Session, message: str) -> dict:
    return {
        "status": "unavailable",
        "message": message,
        "recommendations": _list_recommendation_rows(db),
    }


@router.post("/insights/refresh")
def refresh_ai_insights(
    request: Request,
    user: AuthenticatedUser = Depends(require_roles(Role.MANAGEMENT, Role.ADMIN)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    """Governed AI synthesis over institutional KPI envelopes (management/admin only).

    The prompt is fed ONLY the ``compute_institutional_dashboard`` envelopes — the
    AI never computes official statistics. Evidence is sanitized on return: any
    recommendation citing KPI keys absent from the envelopes is dropped, and kept
    evidence values are copied from the envelopes (never from model text).
    Missing KPI data is labeled 'missing', never zero, never invented. Gateway
    disabled or all providers failed -> status "unavailable" with an honest
    message, NO fabricated rows, and previously stored recommendations returned.
    """
    gateway: AIGateway = request.app.state.ai_gateway
    envelope = compute_institutional_dashboard(db=db, include_synthetic=False, settings=settings)
    kpi_map = {kpi["key"]: kpi for kpi in envelope["kpis"]}

    messages = [
        {"role": "system", "content": _INSIGHTS_SYSTEM_PROMPT},
        # The user message is EXACTLY the official envelope JSON — nothing else.
        {"role": "user", "content": json.dumps(envelope, ensure_ascii=False)},
    ]
    parsed_holder: dict[str, object] = {}

    def invoke():
        parsed, resp = gateway.generate_json(
            AITask.DEEP_REASONING_SYNTHESIS,
            messages,
            InsightBundle,
            temperature=0.1,
            max_tokens=1500,
        )
        parsed_holder["parsed"] = parsed
        return resp

    try:
        resp, _meta = AIGovernor().run(
            db,
            user=user,
            request=request,
            task=AITask.DEEP_REASONING_SYNTHESIS.value,
            scope="analytics_insights",
            payload_for_cache={"period": envelope["period"], "kpis": envelope["kpis"]},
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
        # Governor already committed honest failure telemetry + the consumed slot.
        return _unavailable_payload(
            db,
            "AI insight synthesis is unavailable right now — no new insights were "
            "generated and nothing was fabricated. Previously stored recommendations "
            "are listed.",
        )
    except Exception:
        # Governor contract: unknown failures persist nothing; caller rolls back.
        db.rollback()
        return _unavailable_payload(
            db,
            "AI insight synthesis failed schema validation or errored — no new "
            "insights were stored. Previously stored recommendations are listed.",
        )

    # Cache hits return before invoke() runs: re-parse from the completion text.
    parsed = parsed_holder.get("parsed")
    if parsed is None and resp is not None and getattr(resp, "text", ""):
        parsed = _parse_insights_text(resp.text)
    if parsed is None:
        db.rollback()
        return _unavailable_payload(
            db,
            "AI insight synthesis returned an unparseable response — no new "
            "insights were stored. Previously stored recommendations are listed.",
        )

    kept_rows: list[AIRecommendationModel] = []
    dropped_titles: list[str] = []
    for rec in parsed.recommendations:
        evidence, dropped = _sanitize_insight_evidence(rec, kpi_map)
        if dropped:
            dropped_titles.append(rec.title)
        if not evidence:
            # Every cited KPI key was unknown -> the recommendation is ungrounded.
            continue
        owner = rec.suggested_owner_role
        if owner is not None and owner not in _INSIGHT_OWNER_ROLES:
            owner = None  # never store an invented owner role
        missing_keys = [kpi["key"] for kpi in envelope["kpis"] if kpi["value"] is None]
        missing_note = (
            f"Backend-labeled missing data (never zero): {', '.join(missing_keys)}"
            if missing_keys
            else rec.missing_data_note
        )
        row = AIRecommendationModel(
            kind="management_insight",
            status="proposed",
            title=rec.title,
            body=rec.body,
            evidence_json=evidence,
            suggested_owner_role=owner,
            period_label=envelope["period"],
            is_synthetic=bool(envelope.get("contains_synthetic_data"))
            or any(e["contains_synthetic_data"] for e in evidence),
            missing_data_note=missing_note,
            provider=resp.provider,
            model=resp.model,
            created_by_user_id=user.id,
        )
        db.add(row)
        kept_rows.append(row)
    db.commit()

    body: dict = {"status": "ok", "recommendations": _list_recommendation_rows(db)}
    if dropped_titles:
        body["message"] = (
            f"{len(dropped_titles)} AI recommendation(s) were dropped because their "
            "evidence cited KPI keys not present in the official envelopes."
        )
    return body


@router.get("/insights")
def list_ai_insights(
    _: AuthenticatedUser = Depends(require_roles(Role.MANAGEMENT, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> list[dict]:
    """Stored AI recommendations (undecided + decided), newest first."""
    return _list_recommendation_rows(db)


@router.post("/insights/{recommendation_id}/decision")
def decide_ai_insight(
    recommendation_id: UUID,
    payload: InsightDecisionRequest,
    request: Request,
    user: AuthenticatedUser = Depends(require_roles(Role.MANAGEMENT, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    """Accept/dismiss a stored recommendation. 409 once already decided (audited)."""
    row = db.get(AIRecommendationModel, recommendation_id)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Insight not found.")
    if row.status != "proposed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Insight already decided (status='{row.status}').",
        )
    before = {"status": row.status}
    row.status = "accepted" if payload.action == "accept" else "dismissed"
    row.decided_by_user_id = user.id
    row.decided_at = datetime.now(timezone.utc)
    log_audit(
        db,
        actor_user_id=user.id,
        action="analytics.insight.decided",
        entity_type="ai_recommendation",
        entity_id=str(row.id),
        before_state=before,
        after_state={"status": row.status, "action": payload.action},
        request_id=getattr(request.state, "request_id", None),
    )
    db.commit()
    db.refresh(row)
    return _recommendation_payload(row)
