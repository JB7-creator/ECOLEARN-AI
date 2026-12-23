"""Executable unit & contract tests for EcoLearn AI Sprint 0 core foundation."""

from __future__ import annotations

import base64
import hashlib
import hmac
import io
import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException
from PIL import Image
from pydantic import BaseModel
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.audit import log_audit, redact_secrets  # noqa: E402
from app.core.config import Settings  # noqa: E402
from app.core.database import Base  # noqa: E402
from app.core.security import (  # noqa: E402
    AuthenticatedUser,
    Role,
    enforce_domain_verifier,
    enforce_no_self_verify,
    enforce_owner_or_roles,
    verify_access_token,
)
from app.core.storage import (  # noqa: E402
    LocalPrivateStorageAdapter,
    StorageRouter,
    sanitize_csv_cell,
    validate_and_sanitize_image,
    validate_document_upload,
)
from app.modules.auth.models import AuditLog, Institution, User  # noqa: E402
from app.services.ai_gateway import (  # noqa: E402
    AIGateway,
    AIGatewayUnavailableError,
    AITask,
    redact_pii,
    verify_lesson_citations,
)


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _make_hs256_jwt(payload: dict, secret: str) -> str:
    header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}).encode("utf-8"))
    body = _b64url(json.dumps(payload).encode("utf-8"))
    sig = _b64url(hmac.new(secret.encode("utf-8"), f"{header}.{body}".encode("ascii"), hashlib.sha256).digest())
    return f"{header}.{body}.{sig}"


def _make_jpeg_bytes_with_exif() -> bytes:
    img = Image.new("RGB", (64, 64), color=(34, 139, 34))
    exif = Image.Exif()
    exif[0x010F] = "EcoLearnTestCamera"
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif.tobytes())
    return buf.getvalue()


class TestConfigSecurity(unittest.TestCase):
    def test_production_rejects_change_me_and_demo_mode(self):
        with self.assertRaises(ValueError):
            Settings(_env_file=None, app_env="production", demo_mode=True)

    def test_production_rejects_missing_cloudinary_creds(self):
        with self.assertRaises(ValueError):
            Settings(
                _env_file=None,
                app_env="production",
                demo_mode=False,
                database_url="postgresql+psycopg://db.host:5432/eco",
                supabase_jwt_secret="super-strong-prod-secret-value-123456",
                first_admin_password="super-strong-admin-password-123",
                image_storage_backend="cloudinary",
                document_storage_backend="local",
            )

    def test_production_accepts_complete_secure_config(self):
        cfg = Settings(
            _env_file=None,
            app_env="production",
            demo_mode=False,
            database_url="postgresql+psycopg://db.host:5432/eco",
            auth_jwks_url="https://example.supabase.co/auth/v1/.well-known/jwks.json",
            first_admin_password="super-strong-admin-password-123",
            image_storage_backend="cloudinary",
            cloudinary_cloud_name="ecolearn",
            cloudinary_api_key="key123",
            cloudinary_api_secret="sec456",
            document_storage_backend="b2",
            b2_bucket="ecolearn-private",
            b2_region="eu-central-003",
            b2_key_id="b2key123",
            b2_application_key="b2sec456",
            # Complete secure production config must also disable prototype-only providers.
            ai_allow_prototype_only_providers=False,
        )
        self.assertEqual(cfg.effective_b2_endpoint, "https://s3.eu-central-003.backblazeb2.com")
        router = StorageRouter(cfg)
        self.assertEqual(router.adapter_for("document").name, "b2")

    def test_production_rejects_missing_b2_creds(self):
        with self.assertRaises(ValueError):
            Settings(
                _env_file=None,
                app_env="production",
                demo_mode=False,
                database_url="postgresql+psycopg://db.host:5432/eco",
                auth_jwks_url="https://example.supabase.co/auth/v1/.well-known/jwks.json",
                first_admin_password="super-strong-admin-password-123",
                image_storage_backend="local",
                document_storage_backend="b2",
            )


class TestSecurityAndRBAC(unittest.TestCase):
    def setUp(self):
        self.secret = "test-secret-key-987654321-extra-entropy-32b"
        self.settings = Settings(
            _env_file=None,
            app_env="test",
            supabase_jwt_secret=self.secret,
            auth_jwks_url="",
            auth_jwt_audience="authenticated",
            auth_jwt_issuer="",
        )

    def test_valid_jwt_passes(self):
        sub = str(uuid4())
        tok = _make_hs256_jwt(
            {"sub": sub, "aud": "authenticated", "exp": int(time.time()) + 300},
            self.secret,
        )
        claims = verify_access_token(tok, self.settings)
        self.assertEqual(claims["sub"], sub)

    def test_expired_and_tampered_jwt_rejected(self):
        expired = _make_hs256_jwt(
            {"sub": "u1", "aud": "authenticated", "exp": int(time.time()) - 10},
            self.secret,
        )
        with self.assertRaises(HTTPException) as ctx:
            verify_access_token(expired, self.settings)
        self.assertEqual(ctx.exception.status_code, 401)

        tampered = _make_hs256_jwt(
            {"sub": "u1", "aud": "authenticated", "exp": int(time.time()) + 300},
            "wrong-secret",
        )
        with self.assertRaises(HTTPException) as ctx2:
            verify_access_token(tampered, self.settings)
        self.assertEqual(ctx2.exception.status_code, 401)

    def test_universal_no_self_verify_blocks_even_admin(self):
        uid = uuid4()
        for role in Role:
            actor = AuthenticatedUser(
                id=uid,
                email=f"{role.value}@mnuc.ac.ke",
                role=role,
                is_active=True,
                auth_provider="supabase",
                auth_subject=str(uid),
            )
            with self.assertRaises(HTTPException) as ctx:
                enforce_no_self_verify(uid, actor)
            self.assertEqual(ctx.exception.status_code, 403)

    def test_domain_verifier_and_owner_scoping(self):
        owner_id = uuid4()
        waste_staff = AuthenticatedUser(
            id=uuid4(), email="w@mnuc.ac.ke", role=Role.WASTE_STAFF, is_active=True,
            auth_provider="supabase", auth_subject="s2",
        )
        educator = AuthenticatedUser(
            id=uuid4(), email="e@mnuc.ac.ke", role=Role.EDUCATOR, is_active=True,
            auth_provider="supabase", auth_subject="s3",
        )
        # waste_staff cannot verify an educator-only challenge
        with self.assertRaises(HTTPException) as ctx:
            enforce_domain_verifier([Role.EDUCATOR], waste_staff, submission_user_id=owner_id)
        self.assertEqual(ctx.exception.status_code, 403)
        # educator can verify
        enforce_domain_verifier([Role.EDUCATOR], educator, submission_user_id=owner_id)
        # student cannot view another student's personal record
        other_student = AuthenticatedUser(
            id=uuid4(), email="st@mnuc.ac.ke", role=Role.STUDENT, is_active=True,
            auth_provider="supabase", auth_subject="s4",
        )
        with self.assertRaises(HTTPException) as ctx2:
            enforce_owner_or_roles(owner_id, other_student, Role.ADMIN)
        self.assertEqual(ctx2.exception.status_code, 403)


class TestAuditAndDatabaseModels(unittest.TestCase):
    def test_redact_secrets_recursive(self):
        dirty = {
            "email": "user@mnuc.ac.ke",
            "password_hash": "secret123",
            "nested": {"access_token": "tok_abc", "safe": 42, "items": [{"api_key": "sk-1"}]},
        }
        clean = redact_secrets(dirty)
        self.assertEqual(clean["email"], "user@mnuc.ac.ke")
        self.assertEqual(clean["password_hash"], "[REDACTED]")
        self.assertEqual(clean["nested"]["access_token"], "[REDACTED]")
        self.assertEqual(clean["nested"]["safe"], 42)
        self.assertEqual(clean["nested"]["items"][0]["api_key"], "[REDACTED]")

    def test_same_tx_audit_log_persists_with_user(self):
        engine = create_engine("sqlite:///:memory:", future=True)
        Base.metadata.create_all(engine)
        SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)
        with SessionLocal() as db:  # type: Session
            inst = Institution(name="Mama Ngina University College", code="MNUC")
            db.add(inst)
            db.flush()
            user = User(
                institution_id=inst.id,
                auth_provider="supabase",
                auth_subject="sub-001",
                email="Student@MNUC.ac.ke",
                role=Role.STUDENT.value,
            )
            db.add(user)
            db.flush()
            log_audit(
                db,
                actor_user_id=user.id,
                action="user.provisioned",
                entity_type="user",
                entity_id=str(user.id),
                after_state={"role": "student", "access_token": "should-redact"},
            )
            db.commit()

            saved = db.query(AuditLog).one()
            self.assertEqual(saved.after_json["access_token"], "[REDACTED]")
            self.assertEqual(saved.after_json["role"], "student")


class TestStorageHardening(unittest.TestCase):
    def test_fake_jpeg_rejected_by_magic_bytes(self):
        with self.assertRaises(HTTPException) as ctx:
            validate_and_sanitize_image(b"#!/bin/bash\necho hacked\n")
        self.assertEqual(ctx.exception.status_code, 400)

    def test_valid_jpeg_strips_exif(self):
        raw = _make_jpeg_bytes_with_exif()
        clean = validate_and_sanitize_image(raw)
        self.assertEqual(clean.content_type, "image/jpeg")
        with Image.open(io.BytesIO(clean.data)) as img:
            self.assertEqual(len(img.getexif()), 0)

    def test_document_accepts_pdf_and_csv_sanitization(self):
        pdf = validate_document_upload(b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\n", "application/pdf")
        self.assertEqual(pdf.extension, "pdf")
        self.assertEqual(sanitize_csv_cell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0")
        self.assertEqual(sanitize_csv_cell("Normal value"), "Normal value")

    def test_local_adapter_blocks_path_traversal_and_router_stores(self):
        with tempfile.TemporaryDirectory() as tmp:
            adapter = LocalPrivateStorageAdapter(tmp)
            with self.assertRaises(HTTPException):
                adapter.get_bytes("../secret.env")

            settings = Settings(
                app_env="test",
                image_storage_backend="local",
                document_storage_backend="local",
                local_storage_path=tmp,
            )
            router = StorageRouter(settings)
            stored_img = router.store_image(_make_jpeg_bytes_with_exif(), namespace="waste")
            self.assertEqual(stored_img.category, "image")
            self.assertEqual(stored_img.backend, "local")
            self.assertTrue(len(adapter.get_bytes(stored_img.key)) > 0)


class _TopicTag(BaseModel):
    topic: str
    confidence: float


class TestAIGateway(unittest.TestCase):
    def _settings(self, **overrides) -> Settings:
        base = dict(
            app_env="test",
            ai_gateway_enabled=True,
            ai_circuit_cooldown_seconds=60,
            ai_allow_prototype_only_providers=True,
            gemini_api_key="gem-test",
            gemini_model_rag="gemini-rag-test",
            gemini_model_fast="gemini-fast-test",
            groq_api_key="groq-test",
            groq_model_fast="groq-fast-test",
            openrouter_api_key="or-test",
            openrouter_model_fast="openrouter/free",
            openrouter_model_rag="openrouter/free",
            nvidia_api_key="nv-test",
            nvidia_model_rag="nvidia-rag-test",
        )
        base.update(overrides)
        return Settings(**base)

    def test_pii_redaction_and_citation_verification(self):
        clean = redact_pii("Contact alice@mnuc.ac.ke or +254 712 345 678 about solar.")
        self.assertNotIn("alice@mnuc.ac.ke", clean)
        self.assertNotIn("712 345 678", clean)
        self.assertIn("[REDACTED_EMAIL]", clean)
        self.assertIn("[REDACTED_PHONE]", clean)

        res = verify_lesson_citations(["les_1", "les_fake"], {"les_1", "les_2"})
        self.assertEqual(res.verified_ids, ("les_1",))
        self.assertEqual(res.stripped_ids, ("les_fake",))
        self.assertFalse(res.grounded)

        ok = verify_lesson_citations(["les_1"], {"les_1", "les_2"})
        self.assertTrue(ok.grounded)

    def test_failover_and_circuit_breaker(self):
        calls: list[str] = []

        def fake_complete(provider, model, messages, temp, max_tok, timeout):
            calls.append(provider.name)
            # Default route order is now gemini,groq,openrouter — the first
            # provider fails so the request must fall over to the second.
            if provider.name == "gemini":
                raise RuntimeError("HTTP 429 rate limited")
            return '{"topic": "water", "confidence": 0.91}', 20, 12

        gw = AIGateway(self._settings(), completion_fn=fake_complete)
        parsed, resp = gw.generate_json(
            AITask.FAST_ROUTE_JSON,
            [{"role": "user", "content": "Email me at bob@mnuc.ac.ke about leaks"}],
            _TopicTag,
        )
        self.assertEqual(parsed.topic, "water")
        self.assertEqual(resp.provider, "groq")
        self.assertTrue(resp.fallback_used)
        self.assertEqual(calls, ["gemini", "groq"])

        # Second call immediately skips gemini because circuit breaker is open!
        calls.clear()
        _, resp2 = gw.generate_json(
            AITask.FAST_ROUTE_JSON,
            [{"role": "user", "content": "solar panel tips"}],
            _TopicTag,
        )
        self.assertEqual(calls, ["groq"])
        self.assertFalse(resp2.fallback_used)

    def test_prototype_only_provider_skipped_when_disallowed(self):
        settings = self._settings(
            ai_allow_prototype_only_providers=False,
            ai_route_rag_explain="nvidia,openrouter",
        )
        gw = AIGateway(settings, completion_fn=lambda *a: ("grounded ok", 5, 5))
        resp = gw.generate(AITask.GROUNDED_RAG_EXPLAIN, [{"role": "user", "content": "composting"}])
        self.assertEqual(resp.provider, "openrouter")
        self.assertEqual(resp.attempted_providers, ("openrouter",))

    def test_all_providers_failed_raises_unavailable(self):
        def always_fail(*args):
            raise RuntimeError("timeout")

        gw = AIGateway(self._settings(ai_route_fast_json="groq,gemini"), completion_fn=always_fail)
        with self.assertRaises(AIGatewayUnavailableError) as ctx:
            gw.generate(AITask.FAST_ROUTE_JSON, [{"role": "user", "content": "hi"}])
        self.assertEqual(ctx.exception.attempted, ["groq", "gemini"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
