"""Provision the five EcoLearn demo/test users (Supabase Auth + app `users` rows).

RUN ORDER
---------
    python backend/seed.py                  # baseline (institution, challenges, ...)
    python scripts/create_test_users.py     # THIS SCRIPT
    python backend/seed_demo_data.py        # demo readings/waste/attempts

WHAT IT DOES
------------
For each of the five demo emails (defined once in backend/seed_demo_data.py):
1. Supabase Auth: POST {SUPABASE_URL}/auth/v1/admin/users (service-role key,
   Authorization Bearer header) with an email-confirmed account. If the user
   already exists (HTTP 422 "already registered"), it is fetched gracefully via
   GET /auth/v1/admin/users?email=... (with a paged list fallback) and reused.
2. App `users` row: upsert by email (auth_provider="supabase",
   auth_subject=<supabase user id>, role, institution_id = first institution,
   is_active=True). Idempotent; re-running only repairs drift (subject/role/
   institution/activation) and reports it.

PASSWORD
--------
Read from the ECOLEARN_DEMO_PASSWORD environment variable (REQUIRED — the
script exits with a clear error when it is unset, so no default credential
is ever shipped in git). Existing demo accounts have their password (re)set
to this value on every run, so re-running with a new value rotates them.
The password value itself is NEVER printed, and no secret from .env is
ever printed (only the Supabase project URL, which is not a secret).

SAFETY
------
- Refuses to run when APP_ENV=production.
- If Supabase cannot create/verify an auth user, that user's app row is
  SKIPPED (never fabricated with a placeholder auth_subject — a fake subject
  would permanently break first-login binding, which returns 409 for an email
  linked to a different identity).
"""

from __future__ import annotations

import os
import sys
import urllib.parse
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
for _path in (str(BACKEND_DIR), str(REPO_ROOT / "scripts")):
    if _path not in sys.path:
        sys.path.insert(0, _path)

from sqlalchemy import func, select  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402

from app.core.config import Settings  # noqa: E402
from app.core.database import get_engine  # noqa: E402
from app.core.models import Institution, User  # noqa: E402
from create_supabase_auth_users import admin_request  # noqa: E402
from seed_demo_data import DEMO_USERS  # noqa: E402

def _load_settings() -> Settings:
    """Resolve Settings from the repo's .env regardless of the caller's CWD."""
    for candidate in (REPO_ROOT / ".env", BACKEND_DIR / ".env"):
        if candidate.is_file():
            return Settings(_env_file=str(candidate))
    return Settings(_env_file=None)


def resolve_password() -> tuple[str, str]:
    """Return (password, source-label). The value is never printed by callers.

    There is deliberately NO built-in default: a committed fallback credential
    fails secret-scanning (GitGuardian) and is a real exposure once pushed.
    """
    from_env = (os.environ.get("ECOLEARN_DEMO_PASSWORD") or "").strip()
    if from_env:
        return from_env, "ECOLEARN_DEMO_PASSWORD environment variable"
    print(
        "ERROR: ECOLEARN_DEMO_PASSWORD is not set. Choose a demo password and run:\n"
        "  PowerShell:  $env:ECOLEARN_DEMO_PASSWORD='<your-demo-password>'; python scripts/create_test_users.py\n"
        "  bash:        ECOLEARN_DEMO_PASSWORD='<your-demo-password>' python scripts/create_test_users.py",
        file=sys.stderr,
    )
    raise SystemExit(2)


def find_auth_user_by_email(base_url: str, service_key: str, email: str) -> str | None:
    """Look up a Supabase Auth user id by exact (case-insensitive) email."""
    query = urllib.parse.quote(email, safe="")
    status, body = admin_request(base_url, service_key, "GET", f"/admin/users?email={query}")
    candidates = body.get("users") if isinstance(body, dict) else body
    if isinstance(candidates, list):
        for user in candidates:
            if str(user.get("email", "")).lower() == email and user.get("id"):
                return str(user["id"])
    # Fallback: page through the admin user list (some GoTrue versions ignore
    # the email filter). Bounded so a huge project cannot stall the script.
    for page in range(1, 11):
        status, body = admin_request(
            base_url, service_key, "GET", f"/admin/users?page={page}&per_page=50"
        )
        candidates = body.get("users") if isinstance(body, dict) else body
        if not isinstance(candidates, list) or not candidates:
            break
        for user in candidates:
            if str(user.get("email", "")).lower() == email and user.get("id"):
                return str(user["id"])
    return None


def ensure_supabase_auth_user(
    base_url: str, service_key: str, email: str, password: str, full_name: str
) -> tuple[str, str | None]:
    """Create (or fetch + rotate) one Supabase Auth user. Returns (outcome, auth_user_id).

    outcome is one of: "created", "rotated", "exists", "unavailable".
    Existing users have their password (re)set to the requested value, so
    re-running this script with a new ECOLEARN_DEMO_PASSWORD rotates them.
    """
    status, body = admin_request(
        base_url,
        service_key,
        "POST",
        "/admin/users",
        {
            "email": email,
            "password": password,
            "email_confirm": True,
            "user_metadata": {"full_name": full_name},
        },
    )
    if status in (200, 201) and isinstance(body, dict) and body.get("id"):
        return "created", str(body["id"])

    # Graceful path: user probably already exists — fetch by email and reuse.
    existing_id = find_auth_user_by_email(base_url, service_key, email)
    if existing_id is not None:
        rot_status, rot_body = admin_request(
            base_url, service_key, "PUT", f"/admin/users/{existing_id}", {"password": password}
        )
        if rot_status in (200, 201):
            return "rotated", existing_id
        message = ""
        if isinstance(rot_body, dict):
            message = str(
                rot_body.get("msg") or rot_body.get("message") or rot_body.get("error_description") or rot_body
            )
        else:
            message = str(rot_body)
        print(f"  WARN: could not (re)set password for {email}: HTTP {rot_status} — {message}")
        return "exists", existing_id

    message = ""
    if isinstance(body, dict):
        message = str(
            body.get("msg") or body.get("message") or body.get("error_description") or body.get("raw") or body
        )
    else:
        message = str(body)
    print(f"  WARN: could not create/verify Supabase Auth user {email}: HTTP {status} — {message}")
    return "unavailable", None


def upsert_app_users(db, institution_id, assignments: list[tuple[str, str, str, str]]) -> dict[str, int]:
    """Upsert app `users` rows by email; repairs drift idempotently; one commit."""
    counters = {"app_users_created": 0, "app_users_updated": 0, "app_users_unchanged": 0}
    for email, role, full_name, auth_subject in assignments:
        user = db.execute(select(User).where(func.lower(User.email) == email)).scalar_one_or_none()
        if user is None:
            db.add(
                User(
                    institution_id=institution_id,
                    auth_provider="supabase",
                    auth_subject=auth_subject,
                    email=email,
                    full_name=full_name,
                    role=role,
                    is_active=True,
                )
            )
            counters["app_users_created"] += 1
            continue
        changed = False
        if auth_subject and user.auth_subject != auth_subject:
            user.auth_subject = auth_subject  # bind the real Supabase identity
            changed = True
        if user.role != role:
            user.role = role
            changed = True
        if user.institution_id != institution_id:
            user.institution_id = institution_id
            changed = True
        if not user.is_active:
            user.is_active = True
            changed = True
        counters["app_users_updated" if changed else "app_users_unchanged"] += 1
    db.commit()
    return counters


def main() -> int:
    settings = _load_settings()
    if settings.app_env == "production":
        print("ERROR: refusing to provision demo users while APP_ENV is 'production'.", file=sys.stderr)
        return 2

    base_url = (settings.supabase_url or "").rstrip("/")
    service_key = settings.supabase_service_role_key
    if not base_url or not service_key:
        print(
            "ERROR: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set "
            "(repo-root or backend .env).",
            file=sys.stderr,
        )
        return 2

    password, password_source = resolve_password()
    print(f"Password source: {password_source}.")  # never prints the password value
    print(f"Supabase project: {base_url}")
    print(f"Provisioning {len(DEMO_USERS)} demo users ...")

    # The .env resolution used here must be the same one that resolves the DB
    # URL, so the engine is built from these settings explicitly.
    engine = get_engine(settings.database_url)
    session_factory = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    with session_factory() as db:
        institution = db.execute(
            select(Institution).order_by(Institution.created_at, Institution.id).limit(1)
        ).scalar_one_or_none()
        if institution is None:
            print("ERROR: no institution found — run backend/seed.py first.", file=sys.stderr)
            return 2

        auth_outcomes = {"created": 0, "rotated": 0, "exists": 0, "unavailable": 0}
        assignments: list[tuple[str, str, str, str]] = []
        for email, role, full_name in DEMO_USERS:
            outcome, auth_subject = ensure_supabase_auth_user(base_url, service_key, email, password, full_name)
            auth_outcomes[outcome] += 1
            print(f"  supabase auth: {outcome:<11} {email}")
            if outcome == "unavailable" or not auth_subject:
                print(
                    f"  WARN: app users row for {email} skipped — no verified Supabase id "
                    "(a placeholder auth_subject would break first-login binding)."
                )
                continue
            assignments.append((email, role, full_name, auth_subject))

        counters = upsert_app_users(db, institution.id, assignments)

    print("Demo user provisioning completed (idempotent):", {**auth_outcomes, **counters})
    print("Next: python backend/seed_demo_data.py")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
