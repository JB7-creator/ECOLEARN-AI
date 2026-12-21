"""Module 6: Authorized CSV Report Export (formula-injection safe, private storage)."""

from __future__ import annotations

import csv
import io
from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.security import AuthenticatedUser, Role, require_roles
from app.core.storage import StorageRouter, sanitize_csv_cell
from app.modules.analytics.router import NAIROBI_TZ_LABEL, compute_institutional_dashboard
from app.modules.auth.models import User
from app.modules.reporting.models import GeneratedReport

router = APIRouter(prefix="/api/reports", tags=["reporting"])

SIGNED_URL_TTL_SECONDS = 300


def _report_filename(report: GeneratedReport) -> str:
    stored = (report.filters_json or {}).get("filename")
    if isinstance(stored, str) and stored.endswith(".csv"):
        return stored
    return f"ecolearn_report_{report.period_start}_{report.period_end}.csv"


def _serialize_report(report: GeneratedReport, generated_by_name: str | None = None) -> dict:
    filters = report.filters_json if isinstance(report.filters_json, dict) else {}
    period = filters.get("period") or f"{report.period_start} to {report.period_end} ({NAIROBI_TZ_LABEL})"
    return {
        "id": str(report.id),
        "report_format": report.report_format,
        "period_start": report.period_start,
        "period_end": report.period_end,
        "period": period,
        "timezone": filters.get("timezone", NAIROBI_TZ_LABEL),
        "include_synthetic": bool(filters.get("include_synthetic", False)),
        "include_synthetic_applied": bool(
            filters.get("include_synthetic_applied", filters.get("include_synthetic", False))
        ),
        "contains_synthetic_data": bool(filters.get("contains_synthetic_data", False)),
        "row_count": filters.get("row_count"),
        "storage_backend": report.storage_backend,
        "filename": _report_filename(report),
        "filters": filters,
        "generated_by": str(report.generated_by),
        "generated_by_name": generated_by_name,
        "created_at": report.created_at.isoformat(),
    }


class ReportExportRequest(BaseModel):
    period_start: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    period_end: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    include_synthetic: bool = False

    @field_validator("period_start", "period_end")
    @classmethod
    def _validate_calendar_date(cls, value: str) -> str:
        try:
            date.fromisoformat(value)
        except ValueError as exc:
            raise ValueError("Date must be a valid YYYY-MM-DD calendar date.") from exc
        return value

    @model_validator(mode="after")
    def _validate_date_order(self) -> "ReportExportRequest":
        if date.fromisoformat(self.period_start) > date.fromisoformat(self.period_end):
            raise ValueError("period_start must not be after period_end.")
        return self


@router.get("")
def list_reports(
    _: AuthenticatedUser = Depends(require_roles(Role.MANAGEMENT, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> list[dict]:
    rows = db.execute(
        select(GeneratedReport, User.full_name)
        .outerjoin(User, GeneratedReport.generated_by == User.id)
        .order_by(desc(GeneratedReport.created_at))
        .limit(50)
    ).all()
    return [_serialize_report(report, full_name) for report, full_name in rows]


@router.post("/export", status_code=status.HTTP_201_CREATED)
def export_csv_report(
    payload: ReportExportRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_roles(Role.MANAGEMENT, Role.ADMIN)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    cfg = settings if isinstance(settings, Settings) else None
    dashboard = compute_institutional_dashboard(
        db=db,
        include_synthetic=payload.include_synthetic,
        period_start=payload.period_start,
        period_end=payload.period_end,
        settings=cfg,
    )

    kpis = dashboard["kpis"]
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        ["key", "value", "unit", "status", "data_source", "period", "calculation_method", "contains_synthetic_data"]
    )
    for kpi in kpis:
        writer.writerow(
            [
                sanitize_csv_cell(kpi["key"]),
                sanitize_csv_cell(kpi["value"]),
                sanitize_csv_cell(kpi["unit"]),
                sanitize_csv_cell(kpi["status"]),
                sanitize_csv_cell(kpi["data_source"]),
                sanitize_csv_cell(kpi["period"]),
                sanitize_csv_cell(kpi["calculation_method"]),
                sanitize_csv_cell(kpi["contains_synthetic_data"]),
            ]
        )

    csv_bytes = buf.getvalue().encode("utf-8")
    storage: StorageRouter = request.app.state.storage_router
    try:
        stored = storage.store_document(csv_bytes, declared_content_type="text/csv", namespace="reports")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Report could not be persisted to private storage.",
        ) from exc

    filename = f"ecolearn_report_{payload.period_start}_{payload.period_end}.csv"
    filters_meta = {
        "include_synthetic": payload.include_synthetic,
        "include_synthetic_applied": bool(dashboard["include_synthetic_applied"]),
        "contains_synthetic_data": bool(dashboard["contains_synthetic_data"]),
        "period": dashboard["period"],
        "timezone": dashboard["timezone"],
        "row_count": len(kpis),
        "filename": filename,
    }
    report = GeneratedReport(
        generated_by=actor.id,
        report_format="csv",
        period_start=payload.period_start,
        period_end=payload.period_end,
        filters_json=filters_meta,
        storage_backend=stored.backend,
        storage_key=stored.key,
    )
    db.add(report)
    log_audit(
        db,
        actor_user_id=actor.id,
        action="report.exported.csv",
        entity_type="generated_report",
        entity_id=f"{payload.period_start}_{payload.period_end}",
        after_state={
            "include_synthetic": payload.include_synthetic,
            "include_synthetic_applied": bool(dashboard["include_synthetic_applied"]),
            "contains_synthetic_data": bool(dashboard["contains_synthetic_data"]),
            "period": dashboard["period"],
            "row_count": len(kpis),
            "backend": stored.backend,
        },
        request_id=getattr(request.state, "request_id", None),
    )
    db.commit()
    db.refresh(report)

    creator_name = db.execute(select(User.full_name).where(User.id == actor.id)).scalar_one_or_none()
    return _serialize_report(report, creator_name)


@router.get("/{report_id}/download")
def download_report(
    report_id: UUID,
    request: Request,
    response: Response,
    _: AuthenticatedUser = Depends(require_roles(Role.MANAGEMENT, Role.ADMIN)),
    db: Session = Depends(get_db),
):
    report = db.get(GeneratedReport, report_id)
    if report is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found.")

    storage: StorageRouter = request.app.state.storage_router
    adapter = storage.adapter_for("document")
    if adapter.name != report.storage_backend:
        try:
            adapter = storage._build_adapter(report.storage_backend)
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"Storage backend '{report.storage_backend}' is not currently available.",
            ) from exc

    filename = _report_filename(report)
    try:
        signed = adapter.signed_url(
            report.storage_key,
            expires_in=SIGNED_URL_TTL_SECONDS,
            resource_type="raw",
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not generate a temporary download link for this report.",
        ) from exc

    if signed:
        response.headers["Cache-Control"] = "no-store"
        return {
            "report_id": str(report.id),
            "download_url": signed,
            "expires_in_seconds": SIGNED_URL_TTL_SECONDS,
            "filename": filename,
            "contains_synthetic_data": bool(
                (report.filters_json or {}).get("contains_synthetic_data", False)
            ),
        }

    try:
        data = adapter.get_bytes(report.storage_key)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Stored report file could not be retrieved.",
        ) from exc

    return Response(
        content=data,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
        },
    )
