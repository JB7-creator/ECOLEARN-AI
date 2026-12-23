"""AI governance endpoints: personal quota, admin-only diagnostics & usage audit trail.

RBAC: GET /api/ai/usage/me is available to every authenticated user (their own
quota only). Provider diagnostics (GET /api/ai/status) and the cross-user usage
audit trail (GET /api/ai/usage) are ADMIN-only — provider routing, circuit state
and other users' telemetry must never be exposed publicly.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.security import AuthenticatedUser, Role, get_current_user, require_roles
from app.modules.ai.models import AIUsageEventModel
from app.modules.ai.service import AIGovernor
from app.services.ai_gateway import AIGateway

router = APIRouter(prefix="/api/ai", tags=["ai"])

_governor = AIGovernor()


def _serialize_usage_event(event: AIUsageEventModel) -> dict[str, Any]:
    return {
        "id": str(event.id),
        "user_id": str(event.user_id) if event.user_id is not None else None,
        "role": event.role,
        "task": event.task,
        "provider": event.provider,
        "model": event.model,
        "status": event.status,
        "attempt": event.attempt,
        "latency_ms": event.latency_ms,
        "prompt_tokens": event.prompt_tokens,
        "completion_tokens": event.completion_tokens,
        # Estimate-only value; surfaced as-is (NULL when unknown).
        "cost_estimate_usd": float(event.cost_estimate_usd) if event.cost_estimate_usd is not None else None,
        "error_type": event.error_type,
        "context_hash": event.context_hash,
        "usage_date": event.usage_date.isoformat(),
        "created_at": event.created_at.isoformat() if event.created_at is not None else None,
    }


@router.get("/usage/me")
def my_ai_usage(
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    """Quota snapshot for the CURRENT user only (never another user's)."""
    return _governor.quota_state(db=db, user_id=user.id, role=user.role.value, settings=settings)


@router.get("/status")
def ai_gateway_status(
    request: Request,
    user: AuthenticatedUser = Depends(require_roles(Role.ADMIN)),
) -> dict[str, Any]:
    """Provider readiness matrix — ADMIN-ONLY (provider diagnostics are not public).

    Reports configured/circuit state per provider without ever leaking API keys.
    """
    gateway: AIGateway | None = getattr(request.app.state, "ai_gateway", None)
    if gateway is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI gateway is not initialized.",
        )
    return gateway.status_summary()


@router.get("/usage")
def ai_usage_admin(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    user: AuthenticatedUser = Depends(require_roles(Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Paginated recent AI usage events (newest first) — ADMIN-ONLY audit trail."""
    total = int(
        db.execute(select(func.count()).select_from(AIUsageEventModel)).scalar_one()
    )
    rows = (
        db.execute(
            select(AIUsageEventModel)
            .order_by(AIUsageEventModel.created_at.desc(), AIUsageEventModel.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "events": [_serialize_usage_event(e) for e in rows],
    }
