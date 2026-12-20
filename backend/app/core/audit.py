"""Same-transaction immutable audit logging with recursive secret redaction."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session

SECRET_KEY_FRAGMENTS = (
    "password",
    "passwd",
    "token",
    "secret",
    "api_key",
    "apikey",
    "authorization",
    "cookie",
    "service_role",
    "private_key",
    "credential",
)


def _is_sensitive_key(key: str) -> bool:
    lowered = key.lower()
    return any(fragment in lowered for fragment in SECRET_KEY_FRAGMENTS)


def redact_secrets(payload: Any) -> Any:
    """Recursively strip sensitive values before writing audit snapshots."""
    if isinstance(payload, dict):
        return {
            str(k): ("[REDACTED]" if _is_sensitive_key(str(k)) else redact_secrets(v))
            for k, v in payload.items()
        }
    if isinstance(payload, list):
        return [redact_secrets(item) for item in payload]
    if isinstance(payload, tuple):
        return [redact_secrets(item) for item in payload]
    if isinstance(payload, UUID):
        return str(payload)
    return payload


def log_audit(
    db: Session,
    *,
    actor_user_id: UUID | None,
    action: str,
    entity_type: str,
    entity_id: str | None = None,
    before_state: dict[str, Any] | None = None,
    after_state: dict[str, Any] | None = None,
    request_id: str | None = None,
    ip_address: str | None = None,
) -> Any:
    """Stage an immutable audit record inside the caller's active DB transaction.

    Note: Does NOT commit. The caller commits the domain mutation and audit log atomically.
    """
    from app.modules.auth.models import AuditLog

    entry = AuditLog(
        actor_user_id=actor_user_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        before_json=redact_secrets(before_state) if before_state is not None else None,
        after_json=redact_secrets(after_state) if after_state is not None else None,
        request_id=request_id,
        ip_address=ip_address,
    )
    db.add(entry)
    return entry
