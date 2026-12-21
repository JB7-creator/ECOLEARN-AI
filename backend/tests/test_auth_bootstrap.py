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
from app.core.security import AuthenticatedUser, Role  # noqa: E402
from app.modules.auth.router import (  # noqa: E402
    RoleSelectionRequest,
    bootstrap_authenticated_user,
    select_workspace_role,
)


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

    def _bootstrap(self, sub: str, email: str, metadata: dict) -> dict:
        creds = _token(
            {
                "sub": sub,
                "email": email,
                "aud": "authenticated",
                "exp": int(time.time()) + 300,
                "user_metadata": metadata,
            },
            self.secret,
        )
        req = SimpleNamespace(state=SimpleNamespace(request_id="req_test"))
        return bootstrap_authenticated_user(req, creds, self.db, self.settings)

    def _actor_for(self, user: User) -> AuthenticatedUser:
        return AuthenticatedUser(
            id=user.id,
            email=user.email,
            role=Role(user.role),
            is_active=user.is_active,
            auth_provider=user.auth_provider,
            auth_subject=user.auth_subject,
            institution_id=user.institution_id,
        )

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


    def test_requested_non_privileged_role_is_honored(self):
        res = self._bootstrap(
            "supa-edu-1", "Lecturer@MNUC.ac.ke", {"requested_role": "educator", "full_name": "Test Educator"}
        )
        self.assertEqual(res["role"], "educator")
        self.assertTrue(res["provisioned"])
        self.assertFalse(res["role_selection_pending"])

        audit = self.db.execute(select(AuditLog).where(AuditLog.action == "auth.user.provisioned")).scalar_one()
        self.assertEqual(audit.after_json["role"], "educator")
        self.assertEqual(audit.after_json["requested_role"], "educator")

    def test_admin_requested_role_falls_back_to_student_with_pending_selection(self):
        res = self._bootstrap(
            "supa-sneaky-2", "Sneaky@MNUC.ac.ke", {"requested_role": "admin", "full_name": "Sneaky Two"}
        )
        self.assertEqual(res["role"], "student")
        self.assertTrue(res["role_selection_pending"])

    def test_unknown_requested_role_falls_back_to_student(self):
        res = self._bootstrap("supa-unk-3", "Unknown@Example.com", {"requested_role": "principal"})
        self.assertEqual(res["role"], "student")
        self.assertTrue(res["role_selection_pending"])

    def test_oauth_user_without_metadata_gets_one_time_selection(self):
        res = self._bootstrap("supa-oauth-4", "Oauth.User@Gmail.com", {})
        self.assertEqual(res["role"], "student")
        self.assertTrue(res["role_selection_pending"])

    def test_select_role_endpoint_allows_exactly_one_non_admin_choice(self):
        res = self._bootstrap("supa-oauth-5", "Chooser@Gmail.com", {})
        user = self.db.execute(select(User)).scalar_one()
        actor = self._actor_for(user)
        req = SimpleNamespace(state=SimpleNamespace(request_id="req_select_1"))

        chosen = select_workspace_role(RoleSelectionRequest(role=Role.WASTE_STAFF), req, actor, self.db)
        self.assertEqual(chosen["role"], "waste_staff")
        self.assertFalse(chosen["role_selection_pending"])
        self.db.refresh(user)
        self.assertEqual(user.role, "waste_staff")

        selection_audit = self.db.execute(
            select(AuditLog).where(AuditLog.action == "auth.role.self_selected")
        ).scalar_one()
        self.assertEqual(selection_audit.before_json, {"role": "student"})
        self.assertEqual(selection_audit.after_json["role"], "waste_staff")

        # Second choice is locked — role changes now belong to administrators.
        with self.assertRaises(HTTPException) as repeat:
            select_workspace_role(RoleSelectionRequest(role=Role.EDUCATOR), req, actor, self.db)
        self.assertEqual(repeat.exception.status_code, 409)

        # Admin can never be self-selected, even on a fresh account.
        fresh = self._bootstrap("supa-oauth-6", "Second@Gmail.com", {})
        self.assertTrue(fresh["role_selection_pending"])
        user2 = self.db.execute(select(User).where(User.email == "second@gmail.com")).scalar_one()
        with self.assertRaises(HTTPException) as admin_attempt:
            select_workspace_role(
                RoleSelectionRequest(role=Role.ADMIN), req, self._actor_for(user2), self.db
            )
        self.assertEqual(admin_attempt.exception.status_code, 403)
        self.db.refresh(user2)
        self.assertEqual(user2.role, "student")

    def test_admin_managed_update_locks_onboarding_selection(self):
        self._bootstrap("supa-admin-7", "Managed@MNUC.ac.ke", {})
        user = self.db.execute(select(User)).scalar_one()
        self.db.add(
            AuditLog(
                actor_user_id=user.id,
                action="admin.user.updated",
                entity_type="user",
                entity_id=str(user.id),
                before_json={"role": "student"},
                after_json={"role": "educator"},
            )
        )
        self.db.commit()

        req = SimpleNamespace(state=SimpleNamespace(request_id="req_select_2"))
        with self.assertRaises(HTTPException) as locked:
            select_workspace_role(
                RoleSelectionRequest(role=Role.EDUCATOR), req, self._actor_for(user), self.db
            )
        self.assertEqual(locked.exception.status_code, 409)


if __name__ == "__main__":
    unittest.main(verbosity=2)
