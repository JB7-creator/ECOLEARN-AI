"""Module 6: Authorized CSV Report Export (formula-injection safe, private storage)."""

from __future__ import annotations

import csv
import io
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.database import get_db
from app.core.security import AuthenticatedUser, Role, require_roles
from app.core.storage import StorageRouter, sanitize_csv_cell
from app.modules.analytics.router import institutional_dashboard
from app.modules.reporting.models import GeneratedReport

router = APIRouter(prefix="/api/reports", tags=["reporting"])


class ReportExportRequest(BaseModel):
    period_start: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    period_end: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    include_synthetic: bool = False


@router.get("")
def list_reports(
    _: AuthenticatedUser = Depends(require_roles(Role.MANAGEMENT, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> list[dict]:
    rows = db.execute(select(GeneratedReport).order_by(desc(GeneratedReport.created_at)).limit(50)).scalars().all()
    return [
        {
            "id": str(r.id),
            "report_format": r.report_format,
            "period_start": r.period_start,
            "period_end": r.period_end,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/export", status_code=status.HTTP_201_CREATED)
def export_csv_report(
    payload: ReportExportRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_roles(Role.MANAGEMENT, Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    dashboard = institutional_dashboard(include_synthetic=payload.include_synthetic, _=actor, db=db)

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        ["key", "value", "unit", "status", "data_source", "period", "calculation_method", "contains_synthetic_data"]
    )
    for kpi in dashboard["kpis"]:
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
    stored = storage.store_document(csv_bytes, declared_content_type="text/csv", namespace="reports")

    report = GeneratedReport(
        generated_by=actor.id,
        report_format="csv",
        period_start=payload.period_start,
        period_end=payload.period_end,
        filters_json={"include_synthetic": payload.include_synthetic},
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
        after_state={"include_synthetic": payload.include_synthetic, "backend": stored.backend},
        request_id=getattr(request.state, "request_id", None),
    )
    db.commit()
    db.refresh(report)
    return {"id": str(report.id), "report_format": "csv", "storage_backend": report.storage_backend}


@router.get("/{report_id}/download")
def download_report(
    report_id: UUID,
    request: Request,
    _: AuthenticatedUser = Depends(require_roles(Role.MANAGEMENT, Role.ADMIN)),
    db: Session = Depends(get_db),
):
    report = db.get(GeneratedReport, report_id)
    if report is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found.")
    storage: StorageRouter = request.app.state.storage_router
    adapter = storage.adapter_for("document")
    signed = adapter.signed_url(report.storage_key, expires_in=300, resource_type="raw")
    if signed:
        return {"download_url": signed, "expires_in_seconds": 300}
    data = adapter.get_bytes(report.storage_key)
    filename = f"ecolearn_report_{report.period_start}_{report.period_end}.csv"
    return Response(
        content=data,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Content-Type-Options": "nosniff",
        },
    )
