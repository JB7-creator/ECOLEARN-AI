"""Tests for POST /api/auth/bootstrap least-privilege provisioning & deactivation guard."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import sys
import time
import unittest
from pathlib import Path
from types import SimpleNamespace

from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import Settings  # noqa: E402
from app.core.models import AuditLog, Base, Institution, User  # noqa: E402
from app.modules.auth.router import bootstrap_authenticated_user  # noqa: E402


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _token(payload: dict, secret: str) -> HTTPAuthorizationCredentials:
    header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}).encode("utf-8"))
    body = _b64url(json.dumps(payload).encode("utf-8"))
    sig = _b64url(hmac.new(secret.encode("utf-8"), f"{header}.{body}".encode("ascii"), hashlib.sha256).digest())
    return HTTPAuthorizationCredentials(scheme="Bearer", credentials=f"{header}.{body}.{sig}")


class TestAuthBootstrap(unittest.TestCase):
    def setUp(self):
        self.secret = "bootstrap-test-secret-key-at-least-32-bytes"
        self.settings = Settings(
            _env_file=None,
            app_env="test",
            auth_provider="supabase",
            supabase_jwt_secret=self.secret,
            auth_jwks_url="",
            auth_jwt_audience="authenticated",
            auth_jwt_issuer="",
        )
        engine = create_engine("sqlite:///:memory:", future=True)
        Base.metadata.create_all(engine)
        self.db = sessionmaker(bind=engine, expire_on_commit=False)()
        self.db.add(Institution(name="MNUC", code="MNUC"))
        self.db.commit()

    def tearDown(self):
        self.db.close()

    def test_new_oauth_user_always_provisioned_as_student_even_with_admin_metadata(self):
        creds = _token(
            {
                "sub": "supa-uuid-123",
                "email": "Sneaky@MNUC.ac.ke",
                "aud": "authenticated",
                "exp": int(time.time()) + 300,
                "user_metadata": {"role": "admin", "full_name": "Sneaky Student"},
            },
            self.secret,
        )
        req = SimpleNamespace(state=SimpleNamespace(request_id="req_boot_1"))
        res = bootstrap_authenticated_user(req, creds, self.db, self.settings)
        self.assertEqual(res["role"], "student")
        self.assertEqual(res["email"], "sneaky@mnuc.ac.ke")
        self.assertTrue(res["provisioned"])

        # Same-transaction audit entry recorded
        audit = self.db.execute(select(AuditLog)).scalar_one()
        self.assertEqual(audit.action, "auth.user.provisioned")

        # Calling again returns existing user without duplicating
        res2 = bootstrap_authenticated_user(req, creds, self.db, self.settings)
        self.assertFalse(res2["provisioned"])
        self.assertEqual(res2["id"], res["id"])

        # Deactivating immediately blocks bootstrap with 401
        user = self.db.execute(select(User)).scalar_one()
        user.is_active = False
        self.db.commit()
        with self.assertRaises(HTTPException) as ctx:
            bootstrap_authenticated_user(req, creds, self.db, self.settings)
        self.assertEqual(ctx.exception.status_code, 401)


if __name__ == "__main__":
    unittest.main(verbosity=2)
