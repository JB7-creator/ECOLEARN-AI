"""Provider-agnostic OIDC/Supabase JWT verification and server-side 6-role RBAC (ADR-001).

Key guarantees:
1. Authentication != Authorization: IdP proves `sub`; role & is_active are ALWAYS loaded from PostgreSQL.
2. Self-signup NEVER honors client-editable metadata for elevated roles.
3. Universal no-self-verification across ALL roles (including admin).
4. Supports HS256 (dev/legacy Supabase secret) and RS256/ES256 via JWKS (PyJWT[crypto]).
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from enum import StrEnum
from functools import lru_cache
from typing import Any
from uuid import UUID

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db

try:
    import jwt as pyjwt
    from jwt import PyJWKClient
except ImportError:  # pragma: no cover - PyJWT[crypto] is pinned in requirements.txt
    pyjwt = None
    PyJWKClient = None


class Role(StrEnum):
    STUDENT = "student"
    EDUCATOR = "educator"
    WASTE_STAFF = "waste_staff"
    FACILITIES_STAFF = "facilities_staff"
    ADMIN = "admin"
    MANAGEMENT = "management"


@dataclass(frozen=True, slots=True)
class AuthenticatedUser:
    id: UUID
    email: str
    role: Role
    is_active: bool
    auth_provider: str
    auth_subject: str
    institution_id: UUID | None = None


bearer_scheme = HTTPBearer(auto_error=False)


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def _verify_hs256_stdlib(
    token: str,
    secret: str,
    *,
    audience: str | None = None,
    issuer: str | None = None,
) -> dict[str, Any]:
    """RFC 7519 HS256 verification fallback when PyJWT is not yet installed."""
    parts = token.split(".")
    if len(parts) != 3:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed bearer token.")

    header_b64, payload_b64, sig_b64 = parts
    try:
        header = json.loads(_b64url_decode(header_b64))
        payload = json.loads(_b64url_decode(payload_b64))
        provided_sig = _b64url_decode(sig_b64)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token encoding.") from exc

    if header.get("alg") != "HS256":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unsupported JWT algorithm; install PyJWT[crypto] for RS256/ES256 JWKS.",
        )

    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    expected_sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    if not hmac.compare_digest(expected_sig, provided_sig):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token signature.")

    now = int(time.time())
    if "exp" in payload and int(payload["exp"]) < now:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token expired.")
    if "nbf" in payload and int(payload["nbf"]) > now:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token not yet valid.")
    if audience:
        token_aud = payload.get("aud")
        aud_ok = (token_aud == audience) or (isinstance(token_aud, list) and audience in token_aud)
        if not aud_ok:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token audience.")
    if issuer and payload.get("iss") != issuer:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token issuer.")
    return payload


@lru_cache(maxsize=4)
def _get_jwks_client(jwks_url: str) -> Any:
    if PyJWKClient is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="JWKS verification requires PyJWT[crypto].",
        )
    return PyJWKClient(jwks_url, cache_keys=True)


def verify_access_token(token: str, settings: Settings | None = None) -> dict[str, Any]:
    """Verify a Supabase Auth / OIDC JWT via JWKS (preferred) or HS256 secret."""
    cfg = settings or get_settings()
    audience = cfg.auth_jwt_audience or None
    issuer = cfg.auth_jwt_issuer or None

    # Asymmetric JWKS path (Supabase asymmetric signing, Clerk, Auth0, Entra ID)
    if cfg.auth_jwks_url:
        if pyjwt is None:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Asymmetric JWKS verification requires PyJWT[crypto].",
            )
        try:
            signing_key = _get_jwks_client(cfg.auth_jwks_url).get_signing_key_from_jwt(token)
            options = {"verify_aud": bool(audience)}
            return pyjwt.decode(
                token,
                signing_key.key,
                algorithms=["RS256", "ES256"],
                audience=audience,
                issuer=issuer,
                options=options,
            )
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid OIDC token.") from exc

    # Symmetric HS256 path (legacy Supabase JWT secret / local dev)
    if not cfg.supabase_jwt_secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Auth JWT verification is not configured.",
        )

    if pyjwt is not None:
        try:
            options = {"verify_aud": bool(audience)}
            return pyjwt.decode(
                token,
                cfg.supabase_jwt_secret,
                algorithms=["HS256"],
                audience=audience,
                issuer=issuer,
                options=options,
            )
        except Exception as exc:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token.") from exc

    return _verify_hs256_stdlib(
        token,
        cfg.supabase_jwt_secret,
        audience=audience,
        issuer=issuer,
    )


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthenticatedUser:
    """Authenticate JWT and ALWAYS reload role + is_active from PostgreSQL."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    claims = verify_access_token(credentials.credentials, settings)
    subject = str(claims.get("sub") or "").strip()
    if not subject:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token missing subject claim.")

    from app.modules.auth.models import User

    stmt = select(User).where(
        User.auth_provider == settings.auth_provider,
        User.auth_subject == subject,
    )
    user = db.execute(stmt).scalar_one_or_none()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account is not provisioned in EcoLearn AI.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account is deactivated.",
        )

    return AuthenticatedUser(
        id=user.id,
        email=user.email,
        role=Role(user.role),
        is_active=user.is_active,
        auth_provider=user.auth_provider,
        auth_subject=user.auth_subject,
        institution_id=user.institution_id,
    )


def require_roles(*allowed_roles: Role) -> Callable[..., AuthenticatedUser]:
    """Dependency enforcing that the DB-loaded user role is explicitly permitted."""
    allowed_set = set(allowed_roles)

    def _checker(user: AuthenticatedUser = Depends(get_current_user)) -> AuthenticatedUser:
        if user.role not in allowed_set:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions for this resource.",
            )
        return user

    return _checker


def enforce_no_self_verify(submission_user_id: UUID, actor: AuthenticatedUser) -> None:
    """Universal rule: NO role (including staff/admin) may verify its own submission."""
    if submission_user_id == actor.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Self-verification is strictly prohibited for all roles.",
        )


def enforce_domain_verifier(
    allowed_verifier_roles: Iterable[str | Role],
    actor: AuthenticatedUser,
    *,
    submission_user_id: UUID | None = None,
    allow_admin_override: bool = True,
) -> None:
    """Enforce both no-self-verify and domain-scoped verifier role membership."""
    if submission_user_id is not None:
        enforce_no_self_verify(submission_user_id, actor)

    allowed = {Role(r) if not isinstance(r, Role) else r for r in allowed_verifier_roles}
    if actor.role in allowed:
        return
    if allow_admin_override and actor.role == Role.ADMIN:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Your role is not authorized to verify this challenge domain.",
    )


def enforce_owner_or_roles(
    owner_user_id: UUID,
    actor: AuthenticatedUser,
    *elevated_roles: Role,
) -> None:
    """IDOR prevention for personal records."""
    if actor.id == owner_user_id:
        return
    if actor.role in set(elevated_roles):
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="You may only access your own records.",
    )
