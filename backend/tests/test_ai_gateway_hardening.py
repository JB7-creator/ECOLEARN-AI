"""Gateway hardening tests: bounded failover budget, transient retries, circuit threshold, usage hook.

Self-contained (no conftest): direct-call pattern against AIGateway with fake
completion functions, fake clocks and fake sleepers. No network, no openai import.
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import Settings  # noqa: E402
from app.services.ai_gateway import (  # noqa: E402
    AIGateway,
    AIGatewayUnavailableError,
    AITask,
    is_transient_ai_error,
)

_MSG_OK = [{"role": "user", "content": "hello"}]


class _FakeClock:
    """Deterministic monotonic clock the test advances manually."""

    def __init__(self, start: float = 0.0) -> None:
        self.t = start

    def __call__(self) -> float:
        return self.t

    def advance(self, seconds: float) -> None:
        self.t += seconds


class _FakeRateLimitError(Exception):
    """Mimics an openai RateLimitError shape (status_code attribute, no import)."""

    def __init__(self, status_code: int = 429) -> None:
        super().__init__(f"HTTP {status_code}")
        self.status_code = status_code


class GatewayHardeningTest(unittest.TestCase):
    def _settings(self, **overrides) -> Settings:
        base = dict(
            app_env="test",
            ai_gateway_enabled=True,
            ai_circuit_cooldown_seconds=60,
            ai_allow_prototype_only_providers=True,
            ai_route_fast_json="groq,gemini",
            groq_api_key="groq-test",
            groq_model_fast="groq-fast-test",
            gemini_api_key="gem-test",
            gemini_model_fast="gemini-fast-test",
        )
        base.update(overrides)
        return Settings(**base)

    # ------------------------------------------------------------------
    # 1. Bounded failover budget
    # ------------------------------------------------------------------
    def test_failover_budget_stops_chain(self):
        clock = _FakeClock()

        def slow_failure(provider, model, messages, temp, max_tok, timeout):
            clock.advance(5.0)  # each provider "call" burns 5s
            raise ValueError("provider exploded")

        gw = AIGateway(
            self._settings(ai_failover_budget_seconds=1.0),
            completion_fn=slow_failure,
            clock=clock,
        )
        with self.assertRaises(AIGatewayUnavailableError) as ctx:
            gw.generate(AITask.FAST_ROUTE_JSON, _MSG_OK)
        self.assertIn("Failover budget exhausted", str(ctx.exception))
        # Only the first provider was ever STARTED; the second is never attempted.
        self.assertEqual(ctx.exception.attempted, ["groq"])

    def test_failover_budget_allows_chain_within_deadline(self):
        clock = _FakeClock()

        def first_fails_second_ok(provider, model, messages, temp, max_tok, timeout):
            clock.advance(0.5)
            if provider.name == "groq":
                raise ValueError("boom")
            return "recovered", 5, 5

        gw = AIGateway(
            self._settings(ai_failover_budget_seconds=30.0),
            completion_fn=first_fails_second_ok,
            clock=clock,
        )
        resp = gw.generate(AITask.FAST_ROUTE_JSON, _MSG_OK)
        self.assertEqual(resp.provider, "gemini")
        self.assertEqual(resp.attempted_providers, ("groq", "gemini"))

    # ------------------------------------------------------------------
    # 2. Transient-error retries (same provider, exponential backoff)
    # ------------------------------------------------------------------
    def test_transient_error_retries_same_provider_then_succeeds(self):
        calls: list[str] = []
        sleeps: list[float] = []

        def flaky(provider, model, messages, temp, max_tok, timeout):
            calls.append(provider.name)
            if len(calls) == 1:
                raise _FakeRateLimitError(429)
            return "ok", 7, 3

        gw = AIGateway(
            self._settings(ai_transient_retry_attempts=1),
            completion_fn=flaky,
            sleeper=sleeps.append,
        )
        resp = gw.generate(AITask.FAST_ROUTE_JSON, _MSG_OK)
        # Same provider attempted twice (one retry), no fallback needed.
        self.assertEqual(calls, ["groq", "groq"])
        self.assertEqual(resp.provider, "groq")
        self.assertFalse(resp.fallback_used)
        # Backoff after attempt 0 is 0.25 * 2**0 = 0.25s.
        self.assertEqual(sleeps, [0.25])

    def test_transient_retries_exhausted_then_fails_over(self):
        calls: list[str] = []
        sleeps: list[float] = []

        def always_rate_limited_on_groq(provider, model, messages, temp, max_tok, timeout):
            calls.append(provider.name)
            if provider.name == "groq":
                raise _FakeRateLimitError(429)
            return "fallback ok", 1, 1

        gw = AIGateway(
            self._settings(ai_transient_retry_attempts=1),
            completion_fn=always_rate_limited_on_groq,
            sleeper=sleeps.append,
        )
        resp = gw.generate(AITask.FAST_ROUTE_JSON, _MSG_OK)
        self.assertEqual(calls, ["groq", "groq", "gemini"])
        self.assertEqual(resp.provider, "gemini")
        self.assertEqual(sleeps, [0.25])  # only groq's single retry slept

    def test_non_transient_error_is_not_retried(self):
        calls: list[str] = []
        sleeps: list[float] = []

        def bad_request_then_ok(provider, model, messages, temp, max_tok, timeout):
            calls.append(provider.name)
            if provider.name == "groq":
                raise ValueError("invalid request (permanent)")
            return "ok", 1, 1

        gw = AIGateway(
            self._settings(ai_transient_retry_attempts=3),
            completion_fn=bad_request_then_ok,
            sleeper=sleeps.append,
        )
        resp = gw.generate(AITask.FAST_ROUTE_JSON, _MSG_OK)
        # ValueError is non-transient: zero retries despite 3 being allowed.
        self.assertEqual(calls, ["groq", "gemini"])
        self.assertEqual(sleeps, [])
        self.assertEqual(resp.provider, "gemini")

    def test_zero_retry_attempts_means_no_retry(self):
        calls: list[str] = []

        def always_rate_limited_on_groq(provider, model, messages, temp, max_tok, timeout):
            calls.append(provider.name)
            if provider.name == "groq":
                raise _FakeRateLimitError(429)
            return "ok", 1, 1

        gw = AIGateway(
            self._settings(ai_transient_retry_attempts=0),
            completion_fn=always_rate_limited_on_groq,
        )
        resp = gw.generate(AITask.FAST_ROUTE_JSON, _MSG_OK)
        self.assertEqual(calls, ["groq", "gemini"])

    # ------------------------------------------------------------------
    # 3. Circuit failure threshold
    # ------------------------------------------------------------------
    def test_circuit_threshold_two_requires_two_failures_before_skip(self):
        calls: list[str] = []

        def groq_always_fails(provider, model, messages, temp, max_tok, timeout):
            calls.append(provider.name)
            if provider.name == "groq":
                raise ValueError("permanent failure")
            return "ok", 1, 1

        gw = AIGateway(
            self._settings(ai_circuit_failure_threshold=2),
            completion_fn=groq_always_fails,
        )
        # Request 1: groq fails once (threshold 2 -> circuit stays closed), gemini serves.
        gw.generate(AITask.FAST_ROUTE_JSON, _MSG_OK)
        # Request 2: groq tried AGAIN (2nd failure now opens the circuit), gemini serves.
        gw.generate(AITask.FAST_ROUTE_JSON, _MSG_OK)
        # Request 3: groq is now skipped entirely.
        gw.generate(AITask.FAST_ROUTE_JSON, _MSG_OK)
        self.assertEqual(calls, ["groq", "gemini", "groq", "gemini", "gemini"])

    def test_circuit_threshold_default_one_trips_immediately(self):
        calls: list[str] = []

        def groq_always_fails(provider, model, messages, temp, max_tok, timeout):
            calls.append(provider.name)
            if provider.name == "groq":
                raise ValueError("permanent failure")
            return "ok", 1, 1

        gw = AIGateway(self._settings(), completion_fn=groq_always_fails)
        gw.generate(AITask.FAST_ROUTE_JSON, _MSG_OK)
        gw.generate(AITask.FAST_ROUTE_JSON, _MSG_OK)
        self.assertEqual(calls, ["groq", "gemini", "gemini"])

    # ------------------------------------------------------------------
    # 4. Usage recorder hook
    # ------------------------------------------------------------------
    def test_usage_recorder_receives_success_event(self):
        events = []
        gw = AIGateway(
            self._settings(ai_route_fast_json="groq"),
            completion_fn=lambda *a: ("ok", 20, 12),
        )
        gw.usage_recorder = events.append
        gw.generate(AITask.FAST_ROUTE_JSON, _MSG_OK)
        self.assertEqual(len(events), 1)
        ev = events[0]
        self.assertEqual(ev.task, "fast_route_json")
        self.assertEqual(ev.provider, "groq")
        self.assertEqual(ev.model, "groq-fast-test")
        self.assertEqual(ev.status, "success")
        self.assertEqual(ev.attempt, 1)
        self.assertEqual(ev.prompt_tokens, 20)
        self.assertEqual(ev.completion_tokens, 12)
        self.assertIsNone(ev.error_type)
        self.assertFalse(ev.fallback_used)

    def test_usage_recorder_receives_transient_then_success_events(self):
        events = []
        calls: list[str] = []

        def flaky(provider, model, messages, temp, max_tok, timeout):
            calls.append(provider.name)
            if len(calls) == 1:
                raise _FakeRateLimitError(429)
            return "ok", 7, 3

        gw = AIGateway(
            self._settings(ai_route_fast_json="groq", ai_transient_retry_attempts=1),
            completion_fn=flaky,
            sleeper=lambda _s: None,
        )
        gw.usage_recorder = events.append
        gw.generate(AITask.FAST_ROUTE_JSON, _MSG_OK)
        self.assertEqual([e.status for e in events], ["transient_failure", "success"])
        self.assertEqual([e.attempt for e in events], [1, 2])
        self.assertEqual(events[0].error_type, "_FakeRateLimitError")

    def test_usage_recorder_receives_failure_events(self):
        events = []

        def always_fail(provider, model, messages, temp, max_tok, timeout):
            raise ValueError("nope")

        gw = AIGateway(self._settings(), completion_fn=always_fail)
        gw.usage_recorder = events.append
        with self.assertRaises(AIGatewayUnavailableError):
            gw.generate(AITask.FAST_ROUTE_JSON, _MSG_OK)
        self.assertEqual([e.status for e in events], ["failure", "failure"])
        self.assertEqual([e.provider for e in events], ["groq", "gemini"])
        self.assertEqual([e.fallback_used for e in events], [False, True])
        self.assertTrue(all(e.error_type == "ValueError" for e in events))

    def test_usage_recorder_exception_never_breaks_completion(self):
        def exploding_recorder(_event):
            raise RuntimeError("telemetry down")

        gw = AIGateway(
            self._settings(ai_route_fast_json="groq"),
            completion_fn=lambda *a: ("ok", 1, 1),
        )
        gw.usage_recorder = exploding_recorder
        resp = gw.generate(AITask.FAST_ROUTE_JSON, _MSG_OK)
        self.assertEqual(resp.text, "ok")

    def test_no_usage_recorder_by_default(self):
        gw = AIGateway(
            self._settings(ai_route_fast_json="groq"),
            completion_fn=lambda *a: ("ok", 1, 1),
        )
        self.assertIsNone(gw.usage_recorder)
        resp = gw.generate(AITask.FAST_ROUTE_JSON, _MSG_OK)
        self.assertEqual(resp.text, "ok")

    # ------------------------------------------------------------------
    # 5. is_transient_ai_error classification
    # ------------------------------------------------------------------
    def test_transient_classification(self):
        class RateLimitError(Exception):  # matched by type NAME
            pass

        class _WithStatus(Exception):
            def __init__(self) -> None:
                super().__init__("x")
                self.status = 429

        class _WithResponse(Exception):
            def __init__(self) -> None:
                super().__init__("x")
                self.response = type("R", (), {"status_code": 502})()

        class _Permanent(Exception):
            status_code = 400

        self.assertTrue(is_transient_ai_error(RateLimitError("by name")))
        self.assertTrue(is_transient_ai_error(_FakeRateLimitError(429)))
        self.assertTrue(is_transient_ai_error(_WithStatus()))
        self.assertTrue(is_transient_ai_error(_WithResponse()))
        self.assertTrue(is_transient_ai_error(TimeoutError("stdlib timeout")))
        for status_code in (429, 500, 502, 503, 504):
            self.assertTrue(is_transient_ai_error(_FakeRateLimitError(status_code)))
        self.assertFalse(is_transient_ai_error(ValueError("plain")))
        self.assertFalse(is_transient_ai_error(_Permanent()))
        self.assertFalse(is_transient_ai_error(RuntimeError("random")))


if __name__ == "__main__":
    unittest.main(verbosity=2)
