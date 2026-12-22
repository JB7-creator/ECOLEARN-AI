"""Task-routed multi-provider AI Gateway with failover, circuit breaking & grounding (ADR-003).

Providers (all OpenAI-compatible HTTP):
- groq:       Ultra-fast LPU inference (strict free-tier TPM/RPD; ideal for fast_route_json)
- gemini:     1M+ context, Swahili/English, native multimodal vision, strong citation adherence
- openrouter: Multi-model aggregator & openrouter/free fallback router
- nvidia:     NVIDIA NIM (free tier is prototyping/non-commercial only!)
- opencode:   Optional OpenAI-compatible endpoint slot

Guardrails:
1. Primary waste CV (MobileNetV3-Small), forecasting (IQR/XGBoost+SHAP), and carbon math (formulas.py)
   are NEVER replaced by external LLMs.
2. PII (emails, phone numbers) is redacted before leaving EcoLearn AI.
3. All M1 lesson citations are verified against retrieved approved lesson_ids.
4. Circuit breaker skips rate-limited/failing providers automatically for AI_CIRCUIT_COOLDOWN_SECONDS.
5. Bounded failover: the whole provider chain must finish within AI_FAILOVER_BUDGET_SECONDS
   (deadline is checked before starting each provider except the first) so a request can never
    hang cycling through every provider.
6. Transient errors (rate limits, timeouts, connection errors, 5xx) are retried on the SAME
   provider with short exponential backoff (AI_TRANSIENT_RETRY_ATTEMPTS, capped 1s per sleep)
   before the provider is marked failed; a provider only trips its circuit after retries are
   exhausted and AI_CIRCUIT_FAILURE_THRESHOLD consecutive failures have been recorded.
7. Optional telemetry: set ``gateway.usage_recorder = fn`` to receive an ``AIUsageEvent``
   after every provider attempt concludes (success, transient_failure while retrying, or
   final failure). Recorder exceptions are logged and swallowed — telemetry can never
   break a user-facing completion.
"""

from __future__ import annotations

import base64
import json
import logging
import re
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any, TypeVar

from pydantic import BaseModel, ValidationError

from app.core.config import Settings, get_settings

logger = logging.getLogger(__name__)

TModel = TypeVar("TModel", bound=BaseModel)

_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
_PHONE_RE = re.compile(r"(?<!\w)(?:\+?\d[\d\s\-()]{7,}\d)(?!\w)")
_CODE_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


class AITask(StrEnum):
    FAST_ROUTE_JSON = "fast_route_json"
    GROUNDED_RAG_EXPLAIN = "grounded_rag_explain"
    DEEP_REASONING_SYNTHESIS = "deep_reasoning_synthesis"
    VISION_SECOND_OPINION = "vision_second_opinion"


@dataclass(frozen=True, slots=True)
class ProviderSpec:
    name: str
    api_key: str
    base_url: str
    models: dict[AITask, str]
    prototype_only: bool = False
    extra_headers: dict[str, str] = field(default_factory=dict)

    def model_for(self, task: AITask) -> str:
        return (self.models.get(task) or "").strip()

    @property
    def is_configured(self) -> bool:
        return bool(self.api_key.strip() and self.base_url.strip())


@dataclass(slots=True)
class CircuitState:
    open_until: float = 0.0
    last_error: str = ""
    failures: int = 0

    def is_open(self, now: float) -> bool:
        return now < self.open_until


@dataclass(frozen=True, slots=True)
class GatewayResponse:
    text: str
    provider: str
    model: str
    task: AITask
    latency_ms: int
    attempted_providers: tuple[str, ...]
    fallback_used: bool
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    warnings: tuple[str, ...] = ()
    advisory_label: str | None = None


@dataclass(frozen=True, slots=True)
class AIUsageEvent:
    """Per-provider-attempt telemetry emitted via the optional ``usage_recorder`` hook.

    ``status`` is one of "success", "transient_failure" (an intermediate attempt
    that will be retried on the same provider), or "failure" (final attempt that
    marks the provider failed). Observability-only; never used for control flow.
    """

    task: str
    provider: str
    model: str
    status: str
    attempt: int
    latency_ms: int
    prompt_tokens: int | None
    completion_tokens: int | None
    error_type: str | None
    fallback_used: bool


@dataclass(frozen=True, slots=True)
class CitationCheckResult:
    verified_ids: tuple[str, ...]
    stripped_ids: tuple[str, ...]
    grounded: bool


class AIGatewayUnavailableError(RuntimeError):
    """Raised when every eligible AI provider fails or is unconfigured."""

    def __init__(self, message: str, attempted: list[str]) -> None:
        super().__init__(message)
        self.attempted = attempted


# Error type names treated as retryable provider hiccups. Matched by type NAME
# (never an openai import at module level) so provider SDK exceptions from any
# OpenAI-compatible client qualify without a hard dependency.
_TRANSIENT_ERROR_TYPE_NAMES = frozenset(
    {
        "RateLimitError",
        "APITimeoutError",
        "APIConnectionError",
        "InternalServerError",
        "TimeoutError",
        "ConnectionError",
    }
)
_TRANSIENT_HTTP_STATUSES = frozenset({429, 500, 502, 503, 504})


def is_transient_ai_error(exc: BaseException) -> bool:
    """Best-effort classification of provider errors as retryable/transient.

    Uses safe getattr chains over common SDK shapes (openai raises exceptions
    carrying ``status_code``; some clients expose ``status`` or an httpx
    ``response``). Never imports openai at module level.
    """
    if type(exc).__name__ in _TRANSIENT_ERROR_TYPE_NAMES:
        return True
    status_code = getattr(exc, "status_code", None)
    if isinstance(status_code, int) and status_code in _TRANSIENT_HTTP_STATUSES:
        return True
    status_attr = getattr(exc, "status", None)
    if isinstance(status_attr, int) and status_attr in _TRANSIENT_HTTP_STATUSES:
        return True
    response = getattr(exc, "response", None)
    response_status = getattr(response, "status_code", None)
    if isinstance(response_status, int) and response_status in _TRANSIENT_HTTP_STATUSES:
        return True
    return False


def redact_pii(text: str) -> str:
    """Strip obvious personal identifiers before sending prompts to external providers."""
    redacted = _EMAIL_RE.sub("[REDACTED_EMAIL]", text)
    redacted = _PHONE_RE.sub("[REDACTED_PHONE]", redacted)
    return redacted


def _strip_json_fences(raw: str) -> str:
    cleaned = raw.strip()
    if cleaned.startswith("```"):
        cleaned = _CODE_FENCE_RE.sub("", cleaned).strip()
    return cleaned


def verify_lesson_citations(
    cited_ids: list[str],
    allowed_approved_ids: set[str],
) -> CitationCheckResult:
    """Ensure 100% of cited lesson IDs exist in the retrieved approved lesson set."""
    verified: list[str] = []
    stripped: list[str] = []
    seen: set[str] = set()
    for cid in cited_ids:
        norm = str(cid).strip()
        if not norm or norm in seen:
            continue
        seen.add(norm)
        if norm in allowed_approved_ids:
            verified.append(norm)
        else:
            stripped.append(norm)
    grounded = bool(verified) and not stripped
    return CitationCheckResult(
        verified_ids=tuple(verified),
        stripped_ids=tuple(stripped),
        grounded=grounded,
    )


# Curated live-verified defaults (benchmarked 2026-12-20; used whenever a model env var is left blank)
DEFAULT_MODELS: dict[str, dict[AITask, str]] = {
    "gemini": {
        AITask.FAST_ROUTE_JSON: "gemini-3.1-flash-lite",
        AITask.GROUNDED_RAG_EXPLAIN: "gemini-3.1-flash-lite",
        AITask.DEEP_REASONING_SYNTHESIS: "gemini-3.6-flash",
        AITask.VISION_SECOND_OPINION: "gemini-3.1-flash-lite",
    },
    "groq": {
        AITask.FAST_ROUTE_JSON: "qwen/qwen3.8-27b",
        AITask.GROUNDED_RAG_EXPLAIN: "openai/gpt-oss-120b",
    },
    "openrouter": {
        AITask.FAST_ROUTE_JSON: "openrouter/free",
        AITask.GROUNDED_RAG_EXPLAIN: "openrouter/free",
        AITask.DEEP_REASONING_SYNTHESIS: "openrouter/free",
    },
    "nvidia": {
        AITask.GROUNDED_RAG_EXPLAIN: "nvidia/nemotron-3.5-lightning-30b-a3b",
        AITask.DEEP_REASONING_SYNTHESIS: "nvidia/nemotron-3.5-lightning-30b-a3b",
        AITask.VISION_SECOND_OPINION: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    },
}


def _pick_model(configured: str, provider: str, task: AITask) -> str:
    val = (configured or "").strip()
    if val:
        return val
    return DEFAULT_MODELS.get(provider, {}).get(task, "")


def build_provider_registry(settings: Settings) -> dict[str, ProviderSpec]:
    openrouter_headers: dict[str, str] = {}
    if settings.openrouter_app_url:
        openrouter_headers["HTTP-Referer"] = settings.openrouter_app_url
    if settings.openrouter_app_title:
        openrouter_headers["X-Title"] = settings.openrouter_app_title

    return {
        "gemini": ProviderSpec(
            name="gemini",
            api_key=settings.gemini_api_key,
            base_url=settings.gemini_base_url,
            models={
                AITask.FAST_ROUTE_JSON: _pick_model(settings.gemini_model_fast, "gemini", AITask.FAST_ROUTE_JSON),
                AITask.GROUNDED_RAG_EXPLAIN: _pick_model(settings.gemini_model_rag, "gemini", AITask.GROUNDED_RAG_EXPLAIN),
                AITask.DEEP_REASONING_SYNTHESIS: _pick_model(settings.gemini_model_synthesis, "gemini", AITask.DEEP_REASONING_SYNTHESIS),
                AITask.VISION_SECOND_OPINION: _pick_model(settings.gemini_model_vision, "gemini", AITask.VISION_SECOND_OPINION),
            },
        ),
        "groq": ProviderSpec(
            name="groq",
            api_key=settings.groq_api_key,
            base_url=settings.groq_base_url,
            models={
                AITask.FAST_ROUTE_JSON: _pick_model(settings.groq_model_fast, "groq", AITask.FAST_ROUTE_JSON),
                AITask.GROUNDED_RAG_EXPLAIN: _pick_model(settings.groq_model_rag, "groq", AITask.GROUNDED_RAG_EXPLAIN),
            },
        ),
        "openrouter": ProviderSpec(
            name="openrouter",
            api_key=settings.openrouter_api_key,
            base_url=settings.openrouter_base_url,
            models={
                AITask.FAST_ROUTE_JSON: _pick_model(settings.openrouter_model_fast, "openrouter", AITask.FAST_ROUTE_JSON),
                AITask.GROUNDED_RAG_EXPLAIN: _pick_model(settings.openrouter_model_rag, "openrouter", AITask.GROUNDED_RAG_EXPLAIN),
                AITask.DEEP_REASONING_SYNTHESIS: _pick_model(settings.openrouter_model_synthesis, "openrouter", AITask.DEEP_REASONING_SYNTHESIS),
                AITask.VISION_SECOND_OPINION: _pick_model(settings.openrouter_model_vision, "openrouter", AITask.VISION_SECOND_OPINION),
            },
            extra_headers=openrouter_headers,
        ),
        "nvidia": ProviderSpec(
            name="nvidia",
            api_key=settings.nvidia_api_key,
            base_url=settings.nvidia_base_url,
            models={
                AITask.GROUNDED_RAG_EXPLAIN: _pick_model(settings.nvidia_model_rag, "nvidia", AITask.GROUNDED_RAG_EXPLAIN),
                AITask.DEEP_REASONING_SYNTHESIS: _pick_model(settings.nvidia_model_synthesis, "nvidia", AITask.DEEP_REASONING_SYNTHESIS),
                AITask.VISION_SECOND_OPINION: _pick_model(settings.nvidia_model_vision, "nvidia", AITask.VISION_SECOND_OPINION),
            },
            prototype_only=True,
        ),
        "opencode": ProviderSpec(
            name="opencode",
            api_key=settings.opencode_api_key,
            base_url=settings.opencode_base_url,
            models={
                AITask.FAST_ROUTE_JSON: settings.opencode_model_default,
                AITask.GROUNDED_RAG_EXPLAIN: settings.opencode_model_default,
                AITask.DEEP_REASONING_SYNTHESIS: settings.opencode_model_default,
            },
        ),
    }


CompletionFn = Callable[
    [ProviderSpec, str, list[dict[str, Any]], float, int, float],
    tuple[str, int | None, int | None],
]


def _default_openai_completion(
    provider: ProviderSpec,
    model: str,
    messages: list[dict[str, Any]],
    temperature: float,
    max_tokens: int,
    timeout: float,
) -> tuple[str, int | None, int | None]:
    """Call any OpenAI-compatible provider with max_retries=0 for instant failover."""
    from openai import OpenAI

    client = OpenAI(
        api_key=provider.api_key,
        base_url=provider.base_url,
        timeout=timeout,
        max_retries=0,
        default_headers=provider.extra_headers or None,
    )
    resp = client.chat.completions.create(
        model=model,
        messages=messages,
        temperature=temperature,
        max_tokens=max_tokens,
    )
    content = (resp.choices[0].message.content or "").strip() if resp.choices else ""
    usage = getattr(resp, "usage", None)
    return (
        content,
        getattr(usage, "prompt_tokens", None) if usage else None,
        getattr(usage, "completion_tokens", None) if usage else None,
    )


class AIGateway:
    """Routes tasks across specialized providers with automatic failover & circuit breaker."""

    def __init__(
        self,
        settings: Settings | None = None,
        completion_fn: CompletionFn | None = None,
        clock: Callable[[], float] | None = None,
        sleeper: Callable[[float], None] | None = None,
    ) -> None:
        self.settings = settings or get_settings()
        self.providers = build_provider_registry(self.settings)
        self._complete = completion_fn or _default_openai_completion
        self._clock = clock or time.monotonic
        self._sleeper = sleeper or time.sleep
        self._circuits: dict[str, CircuitState] = {}
        # Optional per-attempt telemetry hook; settable post-construction:
        #   gateway.usage_recorder = lambda event: ...
        self.usage_recorder: Callable[[AIUsageEvent], None] | None = None

    def _sanitize_messages(self, messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if not self.settings.ai_pii_redaction_enabled:
            return messages
        cleaned: list[dict[str, Any]] = []
        for msg in messages:
            content = msg.get("content")
            if isinstance(content, str):
                cleaned.append({**msg, "content": redact_pii(content)})
            elif isinstance(content, list):
                parts = []
                for part in content:
                    if isinstance(part, dict) and part.get("type") == "text" and isinstance(part.get("text"), str):
                        parts.append({**part, "text": redact_pii(part["text"])})
                    else:
                        parts.append(part)
                cleaned.append({**msg, "content": parts})
            else:
                cleaned.append(msg)
        return cleaned

    def _eligible_chain(self, task: AITask) -> list[tuple[ProviderSpec, str]]:
        now = self._clock()
        chain: list[tuple[ProviderSpec, str]] = []
        for name in self.settings.route_for_task(task.value):
            spec = self.providers.get(name)
            if spec is None or not spec.is_configured:
                continue
            if spec.prototype_only and not self.settings.ai_allow_prototype_only_providers:
                continue
            model = spec.model_for(task)
            if not model:
                continue
            circuit = self._circuits.get(name)
            if circuit and circuit.is_open(now):
                continue
            chain.append((spec, model))
        return chain

    def _record_failure(self, provider_name: str, exc: Exception) -> None:
        now = self._clock()
        state = self._circuits.setdefault(provider_name, CircuitState())
        state.failures += 1
        state.last_error = type(exc).__name__
        # Always record the failure + last_error; only OPEN the circuit once the
        # configured consecutive-failure threshold is reached (default 1 preserves
        # the original single-failure trip behavior).
        if state.failures >= self.settings.ai_circuit_failure_threshold:
            state.open_until = now + self.settings.ai_circuit_cooldown_seconds
            logger.warning(
                "AI provider '%s' circuit opened for %ss after %s (failures=%s)",
                provider_name,
                self.settings.ai_circuit_cooldown_seconds,
                type(exc).__name__,
                state.failures,
            )

    def _record_success(self, provider_name: str) -> None:
        if provider_name in self._circuits:
            self._circuits[provider_name] = CircuitState()

    def _emit_usage(
        self,
        *,
        task: AITask,
        provider: str,
        model: str,
        status: str,
        attempt: int,
        latency_ms: int,
        prompt_tokens: int | None,
        completion_tokens: int | None,
        error_type: str | None,
        fallback_used: bool,
    ) -> None:
        """Safely publish one AIUsageEvent; recorder failures must never break completion."""
        recorder = self.usage_recorder
        if recorder is None:
            return
        event = AIUsageEvent(
            task=task.value,
            provider=provider,
            model=model,
            status=status,
            attempt=attempt,
            latency_ms=latency_ms,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            error_type=error_type,
            fallback_used=fallback_used,
        )
        try:
            recorder(event)
        except Exception:  # noqa: BLE001 - telemetry is advisory only
            logger.warning("AI usage recorder raised; event ignored.", exc_info=True)

    def generate(
        self,
        task: AITask,
        messages: list[dict[str, Any]],
        *,
        temperature: float = 0.2,
        max_tokens: int = 800,
        advisory_label: str | None = None,
    ) -> GatewayResponse:
        if not self.settings.ai_gateway_enabled:
            raise AIGatewayUnavailableError("External AI gateway is disabled.", attempted=[])

        chain = self._eligible_chain(task)
        if not chain:
            raise AIGatewayUnavailableError(
                f"No eligible configured provider for task '{task.value}'.",
                attempted=[],
            )

        safe_messages = self._sanitize_messages(messages)
        attempted: list[str] = []
        warnings: list[str] = []
        deadline = self._clock() + self.settings.ai_failover_budget_seconds
        retries_allowed = max(0, int(self.settings.ai_transient_retry_attempts))

        for idx, (spec, model) in enumerate(chain):
            # Bounded failover: never START a new provider past the deadline
            # (the first provider is always given its one chance).
            if idx > 0 and self._clock() >= deadline:
                raise AIGatewayUnavailableError(
                    f"Failover budget exhausted for task '{task.value}'.",
                    attempted=attempted,
                )
            attempted.append(spec.name)
            started = self._clock()
            attempt = 0
            while True:
                try:
                    text, p_tok, c_tok = self._complete(
                        spec,
                        model,
                        safe_messages,
                        temperature,
                        max_tokens,
                        self.settings.ai_request_timeout_seconds,
                    )
                    if not text:
                        raise ValueError("Empty completion returned.")
                    self._record_success(spec.name)
                    if spec.prototype_only:
                        warnings.append(f"Provider '{spec.name}' is prototyping/non-commercial only.")
                    latency_ms = int((self._clock() - started) * 1000)
                    self._emit_usage(
                        task=task,
                        provider=spec.name,
                        model=model,
                        status="success",
                        attempt=attempt + 1,
                        latency_ms=latency_ms,
                        prompt_tokens=p_tok,
                        completion_tokens=c_tok,
                        error_type=None,
                        fallback_used=idx > 0,
                    )
                    return GatewayResponse(
                        text=text,
                        provider=spec.name,
                        model=model,
                        task=task,
                        latency_ms=latency_ms,
                        attempted_providers=tuple(attempted),
                        fallback_used=idx > 0,
                        prompt_tokens=p_tok,
                        completion_tokens=c_tok,
                        warnings=tuple(warnings),
                        advisory_label=advisory_label,
                    )
                except Exception as exc:
                    transient = is_transient_ai_error(exc)
                    latency_ms = int((self._clock() - started) * 1000)
                    if transient and attempt < retries_allowed:
                        self._emit_usage(
                            task=task,
                            provider=spec.name,
                            model=model,
                            status="transient_failure",
                            attempt=attempt + 1,
                            latency_ms=latency_ms,
                            prompt_tokens=None,
                            completion_tokens=None,
                            error_type=type(exc).__name__,
                            fallback_used=idx > 0,
                        )
                        self._sleeper(min(1.0, 0.25 * (2**attempt)))
                        attempt += 1
                        continue
                    # Retries exhausted (or non-transient): the provider is now
                    # marked failed for circuit-breaker purposes.
                    self._record_failure(spec.name, exc)
                    self._emit_usage(
                        task=task,
                        provider=spec.name,
                        model=model,
                        status="failure",
                        attempt=attempt + 1,
                        latency_ms=latency_ms,
                        prompt_tokens=None,
                        completion_tokens=None,
                        error_type=type(exc).__name__,
                        fallback_used=idx > 0,
                    )
                    warnings.append(f"{spec.name} failed ({type(exc).__name__}); trying next.")
                    break

        raise AIGatewayUnavailableError(
            f"All providers failed for task '{task.value}'.",
            attempted=attempted,
        )

    def generate_json(
        self,
        task: AITask,
        messages: list[dict[str, Any]],
        schema: type[TModel],
        *,
        temperature: float = 0.0,
        max_tokens: int = 800,
    ) -> tuple[TModel, GatewayResponse]:
        """Request strict JSON validated against a Pydantic schema with 1 repair attempt."""
        resp = self.generate(task, messages, temperature=temperature, max_tokens=max_tokens)
        try:
            parsed = schema.model_validate(json.loads(_strip_json_fences(resp.text)))
            return parsed, resp
        except (json.JSONDecodeError, ValidationError) as first_err:
            repair_messages = [
                *messages,
                {"role": "assistant", "content": resp.text},
                {
                    "role": "user",
                    "content": (
                        f"Your previous output failed JSON validation ({type(first_err).__name__}). "
                        "Return ONLY valid JSON matching the requested schema with no markdown fences."
                    ),
                },
            ]
            retry_resp = self.generate(task, repair_messages, temperature=0.0, max_tokens=max_tokens)
            parsed = schema.model_validate(json.loads(_strip_json_fences(retry_resp.text)))
            return parsed, retry_resp

    def vision_second_opinion(
        self,
        image_bytes: bytes,
        content_type: str,
        allowed_categories: list[str],
        primary_top_label: str,
        primary_confidence: float,
    ) -> GatewayResponse:
        """Advisory-only multimodal check when MobileNetV3 flags needs_human_review=true."""
        b64 = base64.b64encode(image_bytes).decode("ascii")
        data_uri = f"data:{content_type};base64,{b64}"
        prompt = (
            "You are providing an advisory waste-sorting second opinion because the primary "
            f"evaluated CV model was uncertain (top guess: '{primary_top_label}', confidence: "
            f"{primary_confidence:.2f}). Choose the closest category ONLY from: "
            f"{', '.join(allowed_categories)}. State briefly why and flag if human review "
            "is still required. Return JSON: {\"suggested_category\": string, \"reason\": string, "
            "\"recommend_human_review\": boolean}."
        )
        messages: list[dict[str, Any]] = [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {"type": "image_url", "image_url": {"url": data_uri}},
                ],
            }
        ]
        return self.generate(
            AITask.VISION_SECOND_OPINION,
            messages,
            temperature=0.0,
            max_tokens=300,
            advisory_label="advisory_second_opinion",
        )

    def status_summary(self) -> dict[str, Any]:
        """Public non-secret readiness matrix (never leaks API keys)."""
        now = self._clock()
        provider_status = {}
        for name, spec in self.providers.items():
            circuit = self._circuits.get(name)
            provider_status[name] = {
                "configured": spec.is_configured,
                "prototype_only": spec.prototype_only,
                "allowed_in_env": (not spec.prototype_only) or self.settings.ai_allow_prototype_only_providers,
                "circuit_open": bool(circuit and circuit.is_open(now)),
                "models_configured": {
                    t.value: bool(spec.model_for(t)) for t in AITask if spec.model_for(t)
                },
            }
        routes = {
            t.value: [spec.name for spec, _ in self._eligible_chain(t)]
            for t in AITask
        }
        return {
            "enabled": self.settings.ai_gateway_enabled,
            "pii_redaction": self.settings.ai_pii_redaction_enabled,
            "providers": provider_status,
            "active_routes": routes,
        }
