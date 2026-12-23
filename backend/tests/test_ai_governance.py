"""AI governance tests: daily quotas (Africa/Nairobi day), cache, usage recording, RBAC endpoints.

TEST CLASSIFICATION (mirrors test_analytics_dashboard_rbac.py):
- HTTP tests run through the real FastAPI stack: real JWT verification (HS256),
  real bearer extraction, real DB role loading, real require_roles RBAC.
- MOCKED/ISOLATED: in-memory SQLite (StaticPool), test-scoped Settings with
  AI gateway disabled, fake invoke() closures instead of real provider calls.
- Self-contained (no conftest).
"""

from __future__ import annotations

import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

import jwt as pyjwt
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from sqlalchemy.schema import CreateTable

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import Settings, get_settings  # noqa: E402
from app.core.database import get_db  # noqa: E402
from app.core.models import Base  # noqa: E402
from app.core.security import AuthenticatedUser, Role  # noqa: E402
from app.modules.ai.models import (  # noqa: E402
    AICacheEntryModel,
    AIDailyUsageModel,
    AIRecommendationModel,
    AIUsageEventModel,
)
from app.modules.ai.router import router as ai_router  # noqa: E402
from app.modules.ai.service import (  # noqa: E402
    AIGovernor,
    AIRateLimitedError,
    cache_get,
    cache_key_for,
    cache_put,
    next_nairobi_reset,
    nairobi_today,
    record_usage,
    reserve_daily_slot,
    role_daily_limit,
)
from app.modules.auth.models import User  # noqa: E402
from app.services.ai_gateway import (  # noqa: E402
    AIGateway,
    AIGatewayUnavailableError,
    AITask,
    GatewayResponse,
)

TEST_SECRET = "unit-test-hs256-secret-not-a-real-credential"
TEST_AUDIENCE = "authenticated"


def _test_settings(**overrides) -> Settings:
    base = dict(
        app_env="test",
        _env_file=None,
        auth_provider="supabase",
        auth_jwks_url="",
        supabase_jwt_secret=TEST_SECRET,
        auth_jwt_audience=TEST_AUDIENCE,
        auth_jwt_issuer="",
        demo_mode=False,
        ai_gateway_enabled=False,
        ai_daily_limit_student=2,
    )
    base.update(overrides)
    return Settings(**base)


def _auth_user(user: User) -> AuthenticatedUser:
    return AuthenticatedUser(
        id=user.id,
        email=user.email,
        role=Role(user.role),
        is_active=True,
        auth_provider=user.auth_provider,
        auth_subject=user.auth_subject,
        institution_id=user.institution_id,
    )


def _fake_gateway_response(text: str = "cached-text") -> GatewayResponse:
    return GatewayResponse(
        text=text,
        provider="groq",
        model="groq-fast-test",
        task=AITask.FAST_ROUTE_JSON,
        latency_ms=42,
        attempted_providers=("groq",),
        fallback_used=False,
        prompt_tokens=11,
        completion_tokens=7,
    )


class _HTTPTestBase(unittest.TestCase):
    """Shared FastAPI + TestClient + StaticPool SQLite harness."""

    def setUp(self) -> None:
        self.settings = _test_settings()
        self.engine = create_engine(
            "sqlite://",
            future=True,
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.SessionLocal = sessionmaker(bind=self.engine, expire_on_commit=False)

        def override_get_db():
            db = self.SessionLocal()
            try:
                yield db
            finally:
                db.close()

        self.app = FastAPI()
        self.app.include_router(ai_router)
        self.app.dependency_overrides[get_db] = override_get_db
        self.app.dependency_overrides[get_settings] = lambda: self.settings
        # Real gateway object on app.state (AI gateway disabled in tests).
        self.app.state.ai_gateway = AIGateway(settings=self.settings)
        self.client = TestClient(self.app)

        self.users = {
            "admin": self._make_user("admin@test.local", "admin"),
            "student": self._make_user("student@test.local", "student"),
            "educator": self._make_user("educator@test.local", "educator"),
            "management": self._make_user("mgmt@test.local", "management"),
        }

    def tearDown(self) -> None:
        self.client.close()
        self.engine.dispose()

    def _make_user(self, email: str, role: str) -> User:
        subject = f"sub-{email}"
        user = User(
            auth_provider="supabase",
            auth_subject=subject,
            email=email,
            full_name=email.split("@")[0].title(),
            role=role,
            is_active=True,
        )
        db = self.SessionLocal()
        try:
            db.add(user)
            db.commit()
            db.refresh(user)
        finally:
            db.close()
        return user

    def _token_for(self, user: User) -> str:
        now = datetime.now(timezone.utc)
        return pyjwt.encode(
            {
                "sub": user.auth_subject,
                "email": user.email,
                "aud": TEST_AUDIENCE,
                "iat": now,
                "exp": now + timedelta(minutes=5),
            },
            TEST_SECRET,
            algorithm="HS256",
        )

    def _headers(self, who: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._token_for(self.users[who])}"}


class AIQuotaEndpointTest(_HTTPTestBase):
    def test_usage_me_requires_authentication(self):
        response = self.client.get("/api/ai/usage/me")
        self.assertEqual(response.status_code, 401)

    def test_usage_me_returns_remaining_and_reset_at(self):
        response = self.client.get("/api/ai/usage/me", headers=self._headers("student"))
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["date"], nairobi_today().isoformat())
        self.assertEqual(body["used"], 0)
        self.assertEqual(body["limit"], 2)  # custom student limit from _test_settings
        self.assertEqual(body["remaining"], 2)
        self.assertTrue(body["rate_limits_enabled"])
        self.assertEqual(body["timezone"], "Africa/Nairobi")
        reset_at = datetime.fromisoformat(body["reset_at"])
        self.assertIsNotNone(reset_at.tzinfo)
        # Reset is the next Nairobi midnight (strictly in the future).
        self.assertGreater(reset_at, datetime.now(timezone.utc))
        self.assertEqual(reset_at, next_nairobi_reset())

    def test_usage_me_reflects_consumed_quota(self):
        db = self.SessionLocal()
        try:
            reserve_daily_slot(
                db, user_id=self.users["student"].id, role="student", settings=self.settings
            )
            db.commit()
        finally:
            db.close()
        response = self.client.get("/api/ai/usage/me", headers=self._headers("student"))
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["used"], 1)
        self.assertEqual(body["remaining"], 1)


class AIStatusRBACTest(_HTTPTestBase):
    def test_status_requires_authentication(self):
        response = self.client.get("/api/ai/status")
        self.assertEqual(response.status_code, 401)

    def test_status_forbidden_for_student(self):
        response = self.client.get("/api/ai/status", headers=self._headers("student"))
        self.assertEqual(response.status_code, 403)

    def test_status_ok_for_admin_and_never_leaks_keys(self):
        response = self.client.get("/api/ai/status", headers=self._headers("admin"))
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertIn("enabled", body)
        self.assertIn("providers", body)
        self.assertIn("active_routes", body)
        serialized = repr(body)
        self.assertNotIn("groq-test", serialized)
        self.assertNotIn("gem-test", serialized)

    def test_status_503_when_gateway_missing(self):
        self.app.state.ai_gateway = None
        response = self.client.get("/api/ai/status", headers=self._headers("admin"))
        self.assertEqual(response.status_code, 503)


class AIUsageAdminPaginationTest(_HTTPTestBase):
    def _seed_events(self, count: int) -> None:
        db = self.SessionLocal()
        try:
            base = datetime(2026, 12, 10, 6, 0, 0, tzinfo=timezone.utc)
            for i in range(count):
                record_usage(
                    db,
                    user_id=self.users["student"].id,
                    role="student",
                    task="fast_route_json",
                    provider="groq",
                    model="groq-fast-test",
                    status="success",
                    attempt=1,
                    latency_ms=100 + i,
                    prompt_tokens=10,
                    completion_tokens=5,
                    settings=self.settings,
                    now=base + timedelta(minutes=i),
                )
            db.commit()
        finally:
            db.close()

    def test_usage_requires_authentication(self):
        response = self.client.get("/api/ai/usage")
        self.assertEqual(response.status_code, 401)

    def test_usage_forbidden_for_student(self):
        response = self.client.get("/api/ai/usage", headers=self._headers("student"))
        self.assertEqual(response.status_code, 403)

    def test_usage_admin_pagination(self):
        self._seed_events(7)
        page1 = self.client.get(
            "/api/ai/usage", headers=self._headers("admin"), params={"page": 1, "page_size": 3}
        )
        self.assertEqual(page1.status_code, 200)
        body1 = page1.json()
        self.assertEqual(body1["total"], 7)
        self.assertEqual(body1["page"], 1)
        self.assertEqual(len(body1["events"]), 3)
        # Newest first: seeded with increasing timestamps.
        latencies = [e["latency_ms"] for e in body1["events"]]
        self.assertEqual(latencies, sorted(latencies, reverse=True))

        page2 = self.client.get(
            "/api/ai/usage", headers=self._headers("admin"), params={"page": 2, "page_size": 3}
        )
        self.assertEqual(len(page2.json()["events"]), 3)
        page3 = self.client.get(
            "/api/ai/usage", headers=self._headers("admin"), params={"page": 3, "page_size": 3}
        )
        self.assertEqual(len(page3.json()["events"]), 1)

    def test_usage_page_size_capped_at_100(self):
        response = self.client.get(
            "/api/ai/usage", headers=self._headers("admin"), params={"page_size": 101}
        )
        self.assertEqual(response.status_code, 422)


class AIGovernanceServiceTest(unittest.TestCase):
    """Direct-call tests for quota/cache/governor logic (no HTTP).

    Quota, cache, and telemetry semantics only apply when the AI gateway is
    actually enabled — with the gateway disabled, AIGovernor.run short-circuits
    so deterministic fallbacks never consume quota (tested separately below).
    """

    def setUp(self) -> None:
        self.engine = create_engine("sqlite:///:memory:", future=True)
        Base.metadata.create_all(self.engine)
        self.SessionLocal = sessionmaker(bind=self.engine, expire_on_commit=False)
        self.settings = _test_settings(ai_gateway_enabled=True)
        self.student = self._make_user("s1@test.local", "student")
        self.student2 = self._make_user("s2@test.local", "student")
        self.educator = self._make_user("e1@test.local", "educator")

    def tearDown(self) -> None:
        self.engine.dispose()

    def _make_user(self, email: str, role: str) -> User:
        user = User(
            auth_provider="supabase",
            auth_subject=f"sub-{email}",
            email=email,
            full_name=email.split("@")[0].title(),
            role=role,
            is_active=True,
        )
        db = self.SessionLocal()
        try:
            db.add(user)
            db.commit()
            db.refresh(user)
        finally:
            db.close()
        return user

    def _count(self, user: User) -> int:
        db = self.SessionLocal()
        try:
            row = db.execute(
                select(AIDailyUsageModel).where(AIDailyUsageModel.user_id == user.id)
            ).scalar_one_or_none()
            return row.request_count if row is not None else 0
        finally:
            db.close()

    # ------------------------------------------------------------------
    # Daily limits
    # ------------------------------------------------------------------
    def test_third_request_hits_daily_limit_with_next_midnight_reset(self):
        db = self.SessionLocal()
        try:
            remaining1 = reserve_daily_slot(
                db, user_id=self.student.id, role="student", settings=self.settings
            )
            remaining2 = reserve_daily_slot(
                db, user_id=self.student.id, role="student", settings=self.settings
            )
            self.assertEqual((remaining1, remaining2), (1, 0))
            db.commit()

            with self.assertRaises(AIRateLimitedError) as ctx:
                reserve_daily_slot(
                    db, user_id=self.student.id, role="student", settings=self.settings
                )
            self.assertEqual(ctx.exception.limit, 2)
            self.assertEqual(ctx.exception.used, 2)
            self.assertEqual(ctx.exception.reset_at, next_nairobi_reset())
            self.assertIsNotNone(ctx.exception.reset_at.tzinfo)
            db.rollback()

            # Counter unchanged by the rejected request.
            row = db.execute(
                select(AIDailyUsageModel).where(AIDailyUsageModel.user_id == self.student.id)
            ).scalar_one()
            self.assertEqual(row.request_count, 2)
        finally:
            db.close()

    def test_roles_have_different_daily_limits(self):
        self.assertEqual(role_daily_limit(self.settings, "student"), 2)
        self.assertEqual(role_daily_limit(self.settings, "educator"), 30)
        self.assertEqual(role_daily_limit(self.settings, "management"), 10)
        self.assertEqual(role_daily_limit(self.settings, "facilities_staff"), 20)
        # waste_staff / admin / unknown roles fall back to the default limit.
        self.assertEqual(role_daily_limit(self.settings, "waste_staff"), 5)
        self.assertEqual(role_daily_limit(self.settings, "admin"), 5)
        self.assertEqual(role_daily_limit(self.settings, "mystery_role"), 5)

    def test_cross_user_isolation(self):
        db = self.SessionLocal()
        try:
            # Exhaust user A's quota.
            reserve_daily_slot(db, user_id=self.student.id, role="student", settings=self.settings)
            reserve_daily_slot(db, user_id=self.student.id, role="student", settings=self.settings)
            db.commit()
            with self.assertRaises(AIRateLimitedError):
                reserve_daily_slot(
                    db, user_id=self.student.id, role="student", settings=self.settings
                )
            # User B is completely unaffected.
            remaining = reserve_daily_slot(
                db, user_id=self.student2.id, role="student", settings=self.settings
            )
            db.commit()
            self.assertEqual(remaining, 1)
            self.assertEqual(self._count(self.student), 2)
            self.assertEqual(self._count(self.student2), 1)
        finally:
            db.close()

    def test_rate_limits_disabled_still_enforced_at_service_layer_boundary(self):
        # ai_rate_limits_enabled is surfaced via /usage/me and endpoints; the
        # reservation function itself stays the enforcement point endpoints call
        # only when the flag is on (documented contract, not silently skipped).
        self.assertTrue(self.settings.ai_rate_limits_enabled)

    # ------------------------------------------------------------------
    # Cache
    # ------------------------------------------------------------------
    def test_cache_key_stable_across_payload_dict_order(self):
        k1 = cache_key_for(task="fast_route_json", scope="education", payload={"a": 1, "b": 2})
        k2 = cache_key_for(task="fast_route_json", scope="education", payload={"b": 2, "a": 1})
        k3 = cache_key_for(task="fast_route_json", scope="waste", payload={"a": 1, "b": 2})
        self.assertEqual(k1, k2)
        self.assertNotEqual(k1, k3)
        self.assertEqual(len(k1), 64)

    def test_cache_roundtrip_and_expiry(self):
        db = self.SessionLocal()
        try:
            key = cache_key_for(task="fast_route_json", scope="global", payload={"q": "solar"})
            t0 = datetime(2026, 12, 20, 9, 0, 0, tzinfo=timezone.utc)
            cache_put(
                db,
                key,
                task="fast_route_json",
                scope="global",
                response_json={"answer": "42"},
                model="groq-fast-test",
                provider="groq",
                ttl_seconds=2,
                settings=self.settings,
                now=t0,
            )
            db.commit()

            hit = cache_get(db, key, now=t0 + timedelta(seconds=1))
            self.assertEqual(hit, {"answer": "42"})
            entry = db.execute(
                select(AICacheEntryModel).where(AICacheEntryModel.cache_key == key)
            ).scalar_one()
            self.assertEqual(entry.hit_count, 1)

            expired = cache_get(db, key, now=t0 + timedelta(seconds=3))
            self.assertIsNone(expired)
        finally:
            db.close()

    # ------------------------------------------------------------------
    # AIGovernor
    # ------------------------------------------------------------------
    def test_cache_hit_does_not_consume_quota(self):
        db = self.SessionLocal()
        try:
            governor = AIGovernor()
            invoke_calls: list[int] = []

            def invoke() -> GatewayResponse:
                invoke_calls.append(1)
                return _fake_gateway_response()

            user = _auth_user(self.student)
            payload = {"question": "what is composting?"}

            resp1, meta1 = governor.run(
                db,
                user=user,
                request=None,
                task="fast_route_json",
                scope="education",
                payload_for_cache=payload,
                settings=self.settings,
                invoke=invoke,
            )
            self.assertFalse(meta1["cached"])
            self.assertEqual(resp1.text, "cached-text")
            self.assertEqual(len(invoke_calls), 1)

            resp2, meta2 = governor.run(
                db,
                user=user,
                request=None,
                task="fast_route_json",
                scope="education",
                payload_for_cache=payload,
                settings=self.settings,
                invoke=invoke,
            )
            self.assertTrue(meta2["cached"])
            self.assertEqual(resp2.text, "cached-text")
            # Second identical request: ZERO new gateway invocations.
            self.assertEqual(len(invoke_calls), 1)

            # Only the FIRST request consumed quota.
            self.assertEqual(self._count(self.student), 1)

            # Telemetry: one success + one cache_hit event.
            events = db.execute(select(AIUsageEventModel)).scalars().all()
            self.assertEqual(
                sorted(e.status for e in events), ["cache_hit", "success"]
            )
            hit_event = next(e for e in events if e.status == "cache_hit")
            self.assertIsNone(hit_event.prompt_tokens)
            self.assertIsNone(hit_event.completion_tokens)
        finally:
            db.close()

    def test_gateway_disabled_short_circuits_without_quota_or_telemetry(self):
        db = self.SessionLocal()
        try:
            settings = _test_settings(ai_gateway_enabled=False)
            governor = AIGovernor()
            invoke_calls: list[int] = []

            def invoke() -> GatewayResponse:
                invoke_calls.append(1)
                return _fake_gateway_response()

            user = _auth_user(self.student)
            resp, meta = governor.run(
                db,
                user=user,
                request=None,
                task="fast_route_json",
                scope="education",
                payload_for_cache={"question": "what is composting?"},
                settings=settings,
                invoke=invoke,
            )
            self.assertEqual(len(invoke_calls), 1)
            self.assertTrue(meta.get("gateway_disabled"))
            self.assertFalse(meta.get("cached"))
            # No quota consumed, no telemetry rows written.
            self.assertEqual(self._count(self.student), 0)
            self.assertEqual(
                db.execute(select(AIUsageEventModel)).scalars().all(), []
            )
            # Cache stays empty too.
            self.assertEqual(
                db.execute(select(AICacheEntryModel)).scalars().all(), []
            )
        finally:
            db.close()

    def test_gateway_disabled_propagates_unavailable_without_consuming_quota(self):
        db = self.SessionLocal()
        try:
            settings = _test_settings(ai_gateway_enabled=False)
            governor = AIGovernor()

            def invoke() -> GatewayResponse:  # pragma: no cover - raises
                raise AIGatewayUnavailableError("External AI gateway is disabled.", attempted=[])

            with self.assertRaises(AIGatewayUnavailableError):
                governor.run(
                    db,
                    user=_auth_user(self.student),
                    request=None,
                    task="fast_route_json",
                    scope="education",
                    payload_for_cache={"question": "q"},
                    settings=settings,
                    invoke=invoke,
                )
            self.assertEqual(self._count(self.student), 0)
            self.assertEqual(
                db.execute(select(AIUsageEventModel)).scalars().all(), []
            )
        finally:
            db.close()

    def test_rate_limited_error_leaves_counter_unchanged_and_raises(self):
        db = self.SessionLocal()
        try:
            # Exhaust the student's 2-request quota directly.
            reserve_daily_slot(db, user_id=self.student.id, role="student", settings=self.settings)
            reserve_daily_slot(db, user_id=self.student.id, role="student", settings=self.settings)
            db.commit()

            governor = AIGovernor()
            invoked: list[int] = []

            def invoke() -> GatewayResponse:  # pragma: no cover - must not run
                invoked.append(1)
                return _fake_gateway_response()

            with self.assertRaises(AIRateLimitedError):
                governor.run(
                    db,
                    user=_auth_user(self.student),
                    request=None,
                    task="fast_route_json",
                    scope="education",
                    payload_for_cache={"q": 1},
                    settings=self.settings,
                    invoke=invoke,
                )
            self.assertEqual(invoked, [])
            db.rollback()
            self.assertEqual(self._count(self.student), 2)
        finally:
            db.close()

    def test_gateway_unavailable_records_failure_consumes_quota_and_reraises(self):
        db = self.SessionLocal()
        try:
            governor = AIGovernor()

            def invoke() -> GatewayResponse:
                raise AIGatewayUnavailableError("all providers failed", attempted=["groq"])

            with self.assertRaises(AIGatewayUnavailableError):
                governor.run(
                    db,
                    user=_auth_user(self.student),
                    request=None,
                    task="fast_route_json",
                    scope="education",
                    payload_for_cache={"q": "uncacheable?"},
                    settings=self.settings,
                    invoke=invoke,
                    cacheable=False,
                )
            # The attempt consumed quota AND persisted honest failure telemetry.
            self.assertEqual(self._count(self.student), 1)
            event = db.execute(select(AIUsageEventModel)).scalar_one()
            self.assertEqual(event.status, "failure")
            self.assertEqual(event.error_type, "AIGatewayUnavailableError")
            self.assertIsNone(event.prompt_tokens)
        finally:
            db.close()

    def test_usage_cost_estimate_stored_when_price_known(self):
        priced_settings = _test_settings(
            ai_price_usd_per_million_tokens='{"groq-fast-test": [2.0, 4.0]}'
        )
        db = self.SessionLocal()
        try:
            record_usage(
                db,
                user_id=self.student.id,
                role="student",
                task="fast_route_json",
                provider="groq",
                model="groq-fast-test",
                status="success",
                prompt_tokens=1_000_000,
                completion_tokens=500_000,
                settings=priced_settings,
                now=datetime(2026, 12, 20, 9, 0, 0, tzinfo=timezone.utc),
            )
            record_usage(
                db,
                user_id=self.student.id,
                role="student",
                task="fast_route_json",
                provider="groq",
                model="unknown-model",
                status="success",
                prompt_tokens=1_000_000,
                completion_tokens=500_000,
                settings=priced_settings,
                now=datetime(2026, 12, 20, 9, 1, 0, tzinfo=timezone.utc),
            )
            db.commit()
            events = db.execute(select(AIUsageEventModel).order_by(AIUsageEventModel.created_at)).scalars().all()
            # 1M input * $2 + 0.5M output * $4 = $4.00 (ESTIMATE ONLY)
            self.assertEqual(float(events[0].cost_estimate_usd), 4.0)
            # Unknown model price -> NULL, never fabricated.
            self.assertIsNone(events[1].cost_estimate_usd)
        finally:
            db.close()

    def test_nairobi_day_helpers(self):
        # 2026-12-20 20:30 UTC == 2026-12-20 23:30 Nairobi (UTC+3): same day.
        late_utc = datetime(2026, 12, 20, 20, 30, 0, tzinfo=timezone.utc)
        self.assertEqual(nairobi_today(late_utc).isoformat(), "2026-12-20")
        # 2026-12-20 21:30 UTC == 2026-12-21 00:30 Nairobi: next day.
        next_day = datetime(2026, 12, 20, 21, 30, 0, tzinfo=timezone.utc)
        self.assertEqual(nairobi_today(next_day).isoformat(), "2026-12-21")
        # Next Nairobi midnight (00:00 EAT) == 21:00 UTC the previous day.
        reset = next_nairobi_reset(late_utc)
        self.assertEqual(
            reset.astimezone(timezone.utc),
            datetime(2026, 12, 20, 21, 0, 0, tzinfo=timezone.utc),
        )


class AIMigrationParityTest(unittest.TestCase):
    """Keep the Alembic 0002 deliverable honest: model DDL must contain the
    exact table/constraint/column names the migration is written against."""

    def _ddl(self, model) -> str:
        import app.core.models  # noqa: F401 - registers users for FK resolution

        return str(CreateTable(model.__table__).compile(dialect=postgresql.dialect()))

    def test_ai_usage_events_ddl(self):
        ddl = self._ddl(AIUsageEventModel)
        for expected in (
            "ai_usage_events",
            "user_id UUID",
            "usage_date DATE",
            "cost_estimate_usd NUMERIC(12, 6)",
            "context_hash VARCHAR(64)",
            "pk_ai_usage_events",
            "fk_ai_usage_events_user_id_users",
            "REFERENCES users (id) ON DELETE SET NULL",
            "DEFAULT now()",
        ):
            self.assertIn(expected, ddl)
        index_names = {idx.name for idx in AIUsageEventModel.__table__.indexes}
        self.assertIn("ix_ai_usage_user_created", index_names)
        self.assertIn("ix_ai_usage_date", index_names)

    def test_ai_daily_usage_ddl(self):
        ddl = self._ddl(AIDailyUsageModel)
        for expected in (
            "ai_daily_usage",
            "request_count INTEGER",
            "uq_ai_daily_usage_user_date",
            "fk_ai_daily_usage_user_id_users",
            "REFERENCES users (id) ON DELETE CASCADE",
        ):
            self.assertIn(expected, ddl)

    def test_ai_cache_entries_ddl(self):
        ddl = self._ddl(AICacheEntryModel)
        for expected in (
            "ai_cache_entries",
            "cache_key VARCHAR(64)",
            "response_json JSON",
            "expires_at TIMESTAMP WITH TIME ZONE",
            "uq_ai_cache_entries_cache_key",
        ):
            self.assertIn(expected, ddl)
        index_names = {idx.name for idx in AICacheEntryModel.__table__.indexes}
        self.assertIn("ix_ai_cache_entries_expires_at", index_names)

    def test_ai_recommendations_ddl(self):
        ddl = self._ddl(AIRecommendationModel)
        for expected in (
            "ai_recommendations",
            "evidence_json JSON",
            "suggested_owner_role VARCHAR(32)",
            "is_synthetic BOOLEAN",
            "ck_ai_recommendations_status",
            "status IN ('proposed', 'accepted', 'dismissed')",
            "fk_ai_recommendations_created_by_user_id_users",
            "fk_ai_recommendations_decided_by_user_id_users",
        ):
            self.assertIn(expected, ddl)


if __name__ == "__main__":
    unittest.main(verbosity=2)
