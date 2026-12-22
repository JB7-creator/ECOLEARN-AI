"""AI governance service: Nairobi-day daily quotas, response cache, usage recording.

Design rules (Slice 1 of the AI layer):
- Quota counters and usage rows are written on the caller's session; ``AIGovernor.run``
  is the only place that commits. ``reserve_daily_slot`` itself never commits.
- The rate-limit day is the Africa/Nairobi calendar day (UTC+3, no DST). If the IANA
  tz database is unavailable (bare Windows installs), we degrade safely to UTC and
  say so in ``quota_state`` rather than crashing.
- Cost figures are ESTIMATES from a static price table for observability dashboards
  only — never a billing source of truth.
"""

from __future__ import annotations

import hashlib
import json
import logging
from collections.abc import Callable
from datetime import date, datetime, time, timedelta, timezone, tzinfo
from typing import Any
from uuid import UUID

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.security import AuthenticatedUser
from app.modules.ai.models import (
    AICacheEntryModel,
    AIDailyUsageModel,
    AIUsageEventModel,
)
from app.services.ai_gateway import AIGatewayUnavailableError, GatewayResponse

logger = logging.getLogger(__name__)

_NAIROBI_TZ_NAME = "Africa/Nairobi"


def nairobi_zone() -> tzinfo:
    """Africa/Nairobi ZoneInfo, degrading safely to UTC when tz data is missing."""
    try:
        from zoneinfo import ZoneInfo

        return ZoneInfo(_NAIROBI_TZ_NAME)
    except Exception:  # pragma: no cover - depends on host tz database
        logger.warning("IANA tz data unavailable; falling back to UTC for AI quota days.")
        return timezone.utc


def _as_utc(now: datetime | None) -> datetime:
    """Normalize an optional datetime to a timezone-aware UTC instant."""
    if now is None:
        return datetime.now(timezone.utc)
    if now.tzinfo is None:
        return now.replace(tzinfo=timezone.utc)
    return now.astimezone(timezone.utc)


def nairobi_today(now: datetime | None = None) -> date:
    """The current Africa/Nairobi calendar day (the AI quota bucket)."""
    return _as_utc(now).astimezone(nairobi_zone()).date()


def next_nairobi_reset(now: datetime | None = None) -> datetime:
    """The next Africa/Nairobi local midnight as a timezone-aware (UTC) datetime."""
    instant = _as_utc(now)
    local = instant.astimezone(nairobi_zone())
    next_local_midnight = datetime.combine(
        local.date() + timedelta(days=1), time.min, tzinfo=nairobi_zone()
    )
    return next_local_midnight.astimezone(timezone.utc)


class AIRateLimitedError(Exception):
    """Raised when the user's daily AI quota for the current Nairobi day is exhausted."""

    def __init__(self, message: str, *, reset_at: datetime, limit: int, used: int) -> None:
        super().__init__(message)
        self.reset_at = reset_at
        self.limit = limit
        self.used = used


def role_daily_limit(settings: Settings, role: str) -> int:
    """Resolve the configured daily request limit for a role (default fallback)."""
    return settings.role_daily_limit(role)


def reserve_daily_slot(
    db: Session,
    *,
    user_id: UUID,
    role: str,
    settings: Settings,
    now: datetime | None = None,
) -> int:
    """Atomically reserve one AI request for ``(user_id, nairobi_today)``.

    Returns the number of requests the user still has left after this reservation.
    Raises :class:`AIRateLimitedError` (leaving the counter unchanged) when the
    configured role limit is exhausted. NEVER commits — the caller (``AIGovernor.run``
    or an endpoint) owns the transaction. A concurrent first-insert race is handled
    by rollback + re-SELECT.
    """
    today = nairobi_today(now)
    limit = role_daily_limit(settings, role)

    row = db.execute(
        select(AIDailyUsageModel).where(
            AIDailyUsageModel.user_id == user_id,
            AIDailyUsageModel.usage_date == today,
        )
    ).scalar_one_or_none()
    if row is None:
        row = AIDailyUsageModel(user_id=user_id, usage_date=today, request_count=0)
        db.add(row)
        try:
            db.flush()
        except IntegrityError:
            # Lost an insert race (another request created today's row first):
            # rollback this transaction and read the winner's row.
            db.rollback()
            row = db.execute(
                select(AIDailyUsageModel).where(
                    AIDailyUsageModel.user_id == user_id,
                    AIDailyUsageModel.usage_date == today,
                )
            ).scalar_one_or_none()
            if row is None:
                raise

    if row.request_count >= limit:
        raise AIRateLimitedError(
            f"Daily AI request limit of {limit} reached for role '{role}'.",
            reset_at=next_nairobi_reset(now),
            limit=limit,
            used=row.request_count,
        )

    row.request_count += 1
    return max(limit - row.request_count, 0)


def cache_key_for(*, task: str, scope: str, payload: dict | str) -> str:
    """Stable sha256 hex key for a cached AI response (task, scope, canonical payload)."""
    canonical = json.dumps(
        {"task": task, "scope": scope, "payload": payload},
        sort_keys=True,
        separators=(",", ":"),
        default=str,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def cache_get(db: Session, cache_key: str, *, now: datetime | None = None) -> dict | None:
    """Return the cached ``response_json`` for a live (unexpired) entry, bumping hit_count."""
    instant = _as_utc(now)
    entry = db.execute(
        select(AICacheEntryModel).where(AICacheEntryModel.cache_key == cache_key)
    ).scalar_one_or_none()
    if entry is None:
        return None
    expires_at = entry.expires_at
    if expires_at.tzinfo is None:  # SQLite returns naive UTC datetimes
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= instant:
        return None
    entry.hit_count += 1
    return entry.response_json


def cache_put(
    db: Session,
    cache_key: str,
    *,
    task: str,
    scope: str,
    response_json: dict,
    model: str | None = None,
    provider: str | None = None,
    ttl_seconds: int | None = None,
    settings: Settings,
    now: datetime | None = None,
) -> None:
    """Insert or overwrite a cache entry with a fresh TTL. Never commits."""
    instant = _as_utc(now)
    effective_ttl = int(ttl_seconds) if ttl_seconds is not None else settings.ai_cache_default_ttl_seconds
    entry = db.execute(
        select(AICacheEntryModel).where(AICacheEntryModel.cache_key == cache_key)
    ).scalar_one_or_none()
    if entry is None:
        entry = AICacheEntryModel(cache_key=cache_key)
        db.add(entry)
    entry.task = task
    entry.scope = scope
    entry.response_json = response_json
    entry.model = model
    entry.provider = provider
    entry.expires_at = instant + timedelta(seconds=effective_ttl)
    entry.hit_count = 0  # a fresh cached response starts with no hits


def estimate_cost_usd(
    model: str | None,
    prompt_tokens: int | None,
    completion_tokens: int | None,
    settings: Settings,
) -> float | None:
    """ESTIMATE cost in USD from the static price table; NULL when unknown.

    Uses ``settings.ai_price_table()`` ({model: (input, output) per 1M tokens}).
    Returns None whenever tokens are missing or the model has no configured
    price — we never fabricate a number.
    """
    if not model or prompt_tokens is None or completion_tokens is None:
        return None
    prices = settings.ai_price_table().get(model)
    if prices is None:
        return None
    input_price, output_price = prices
    cost = (prompt_tokens * input_price + completion_tokens * output_price) / 1_000_000.0
    return round(cost, 6)


def record_usage(
    db: Session,
    *,
    user_id: UUID | None,
    role: str,
    task: str,
    provider: str,
    model: str,
    status: str,
    attempt: int = 1,
    latency_ms: int = 0,
    prompt_tokens: int | None = None,
    completion_tokens: int | None = None,
    error_type: str | None = None,
    context_hash: str | None = None,
    settings: Settings,
    now: datetime | None = None,
) -> None:
    """Insert one AI usage telemetry row (per provider attempt or cache hit).

    Cost is an ESTIMATE only (NULL when tokens or the price are unknown).
    Never commits — inherits the caller's transaction.
    """
    db.add(
        AIUsageEventModel(
            user_id=user_id,
            role=role,
            task=task,
            provider=provider,
            model=model or "",
            status=status,
            attempt=attempt,
            latency_ms=latency_ms,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            cost_estimate_usd=estimate_cost_usd(model, prompt_tokens, completion_tokens, settings),
            error_type=error_type,
            context_hash=context_hash,
            usage_date=nairobi_today(now),
            created_at=_as_utc(now),
        )
    )


def _cached_response_to_gateway(cached: dict, task: str) -> GatewayResponse | None:
    """Rebuild a GatewayResponse from a cached response payload (None if malformed)."""
    try:
        return GatewayResponse(
            text=str(cached.get("text", "")),
            provider=str(cached.get("provider", "cache")),
            model=str(cached.get("model", "")),
            task=task,
            latency_ms=0,
            attempted_providers=(str(cached.get("provider", "cache")),),
            fallback_used=False,
            prompt_tokens=cached.get("prompt_tokens"),
            completion_tokens=cached.get("completion_tokens"),
            warnings=tuple(cached.get("warnings", ())),
            advisory_label=cached.get("advisory_label"),
        )
    except (AttributeError, TypeError, ValueError):
        return None


def _gateway_to_cache_payload(resp: GatewayResponse) -> dict:
    """Serialize a GatewayResponse into the cacheable JSON payload."""
    return {
        "text": resp.text,
        "provider": resp.provider,
        "model": resp.model,
        "task": resp.task.value if hasattr(resp.task, "value") else str(resp.task),
        "prompt_tokens": resp.prompt_tokens,
        "completion_tokens": resp.completion_tokens,
        "warnings": list(resp.warnings),
        "advisory_label": resp.advisory_label,
    }


class AIGovernor:
    """Convenience wrapper bundling cache lookup, daily quota, usage recording, commit."""

    def run(
        self,
        db: Session,
        *,
        user: AuthenticatedUser,
        request: Request | None,
        task: str,
        scope: str,
        payload_for_cache: dict | str,
        settings: Settings,
        invoke: Callable[[], GatewayResponse],
        cacheable: bool = True,
        ttl_seconds: int | None = None,
    ) -> tuple[GatewayResponse, dict[str, Any]]:
        """Run one governed AI request end to end.

        Order: (1) cache lookup when cacheable + enabled — a hit records a
        ``cache_hit`` usage event and returns without touching the quota;
        (2) reserve one daily slot (raises :class:`AIRateLimitedError` without
        committing); (3) call ``invoke()`` (the caller's gateway call);
        (4) record a success/failure usage event — on
        :class:`AIGatewayUnavailableError` the event is committed and the error
        RE-RAISED so endpoints keep their honest deterministic fallback;
        (5) cache the response on success. Exactly one commit at the end
        (also on the gateway-unavailable path, so the consumed slot and
        telemetry persist). ``request`` is accepted for future request-scoped
        tracing and is not persisted today.

        CACHE SCOPE CONTRACT: the cache key is sha256(task, scope, payload).
        Callers MUST embed the user/institution identity in ``payload_for_cache``
        (or use a per-user ``scope``) whenever the AI response is user-specific —
        otherwise a shared scope could serve one user's cached answer to another.
        """
        if not settings.ai_gateway_enabled:
            # Gateway disabled: no external AI request can even be attempted, so
            # no quota is consumed and no usage telemetry is recorded. ``invoke``
            # is expected to raise AIGatewayUnavailableError and the endpoint
            # keeps its honest deterministic fallback.
            return invoke(), {"cached": False, "gateway_disabled": True}

        role = user.role.value if hasattr(user.role, "value") else str(user.role)
        use_cache = bool(cacheable and settings.ai_cache_enabled)
        key = cache_key_for(task=task, scope=scope, payload=payload_for_cache) if use_cache else None

        if key is not None:
            cached = cache_get(db, key, now=None)
            if cached is not None:
                resp = _cached_response_to_gateway(cached, task)
                if resp is not None:
                    record_usage(
                        db,
                        user_id=user.id,
                        role=role,
                        task=task,
                        provider=resp.provider,
                        model=resp.model,
                        status="cache_hit",
                        attempt=1,
                        latency_ms=0,
                        prompt_tokens=None,
                        completion_tokens=None,
                        error_type=None,
                        context_hash=key,
                        settings=settings,
                    )
                    db.commit()
                    return resp, {"cached": True}

        remaining = reserve_daily_slot(db, user_id=user.id, role=role, settings=settings)
        try:
            resp = invoke()
        except AIGatewayUnavailableError as exc:
            # The request DID consume quota and reach providers — persist honest
            # telemetry, then re-raise so endpoints can fall back deterministically.
            record_usage(
                db,
                user_id=user.id,
                role=role,
                task=task,
                provider="none",
                model="",
                status="failure",
                attempt=1,
                latency_ms=0,
                prompt_tokens=None,
                completion_tokens=None,
                error_type=type(exc).__name__,
                context_hash=key,
                settings=settings,
            )
            db.commit()
            raise
        except Exception:
            # Unknown failure semantics: persist nothing, leave rollback to the caller.
            raise

        record_usage(
            db,
            user_id=user.id,
            role=role,
            task=task,
            provider=resp.provider,
            model=resp.model,
            status="success",
            attempt=1,
            latency_ms=resp.latency_ms,
            prompt_tokens=resp.prompt_tokens,
            completion_tokens=resp.completion_tokens,
            error_type=None,
            context_hash=key,
            settings=settings,
        )
        if key is not None:
            cache_put(
                db,
                key,
                task=task,
                scope=scope,
                response_json=_gateway_to_cache_payload(resp),
                model=resp.model,
                provider=resp.provider,
                ttl_seconds=ttl_seconds,
                settings=settings,
            )
        db.commit()
        return resp, {"cached": False, "cache_key": key, "quota_remaining": remaining}

    def quota_state(
        self,
        db: Session,
        *,
        user_id: UUID,
        role: str,
        settings: Settings,
        now: datetime | None = None,
    ) -> dict[str, Any]:
        """Read-only quota snapshot for GET /api/ai/usage/me."""
        today = nairobi_today(now)
        limit = role_daily_limit(settings, role)
        row = db.execute(
            select(AIDailyUsageModel).where(
                AIDailyUsageModel.user_id == user_id,
                AIDailyUsageModel.usage_date == today,
            )
        ).scalar_one_or_none()
        used = row.request_count if row is not None else 0
        zone = nairobi_zone()
        return {
            "date": today.isoformat(),
            "used": used,
            "limit": limit,
            "remaining": max(limit - used, 0),
            "reset_at": next_nairobi_reset(now).isoformat(),
            "timezone": getattr(zone, "key", "UTC"),
            "rate_limits_enabled": settings.ai_rate_limits_enabled,
        }
