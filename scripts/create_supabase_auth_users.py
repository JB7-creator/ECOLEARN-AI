"""Provision Supabase Auth users so email/password sign-in works.

WHY THIS EXISTS
---------------
EcoLearn splits identity into two stores:
1. Supabase Auth (auth.users)  — holds email + password credentials.
2. Backend public.users        — holds profile + role (provisioned at first
   login via POST /api/auth/bootstrap, never trusted from the client).

`backend/seed.py` only seeds store (2). Without a matching Supabase Auth
account, sign-in always fails with "Invalid login credentials". This script
creates the missing Supabase Auth accounts using the service-role ADMIN API.

SECURITY
--------
- Server-side only. SUPABASE_SERVICE_ROLE_KEY must never reach the frontend,
  the browser, or git. This script reads it from backend/.env (gitignored).
- Created accounts are email-confirmed so first sign-in works immediately.
- Roles are NOT set here: every new account is provisioned server-side as
  least-privilege "student" by the bootstrap endpoint. The pre-seeded admin
  row (auth_subject="bootstrap-admin") is bound automatically when the
  FIRST_ADMIN_EMAIL account signs in for the first time.

USAGE
-----
    python scripts/create_supabase_auth_users.py                 # seed FIRST_ADMIN_EMAIL from .env
    python scripts/create_supabase_auth_users.py --email a@b.ac.ke --password 'S3cret!' --full-name "A. N."
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]


def load_env(path: Path) -> dict[str, str]:
    if not path.is_file():
        return {}
    values: dict[str, str] = {}
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        values[key.strip()] = value.strip()
    return values


def admin_request(base_url: str, service_key: str, method: str, path: str, payload: dict | None = None) -> tuple[int, dict]:
    request = urllib.request.Request(
        f"{base_url}/auth/v1{path}",
        data=json.dumps(payload).encode("utf-8") if payload is not None else None,
        headers={
            "Authorization": f"Bearer {service_key}",
            "apikey": service_key,
            "Content-Type": "application/json",
        },
        method=method,
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            body = response.read().decode("utf-8")
            return response.status, (json.loads(body) if body else {})
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        try:
            return exc.code, json.loads(body)
        except json.JSONDecodeError:
            return exc.code, {"raw": body}


def create_user(base_url: str, service_key: str, email: str, password: str, full_name: str) -> str:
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
    if status in (200, 201):
        return f"created  {email} (id={body.get('id', '?')})"
    # 422 = user already exists (or weak password); surface the real reason.
    message = body.get("msg") or body.get("message") or body.get("error_description") or body.get("raw") or json.dumps(body)
    return f"SKIPPED  {email}: HTTP {status} — {message}"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--email", help="Email of the account to provision (default: FIRST_ADMIN_EMAIL from .env)")
    parser.add_argument("--password", help="Password to set (default: FIRST_ADMIN_PASSWORD from .env)")
    parser.add_argument("--full-name", default="", help="Display name stored in user_metadata.full_name")
    parser.add_argument("--env-file", default=str(REPO_ROOT / ".env"), help="Path to the env file (default: repo .env)")
    args = parser.parse_args()

    env = load_env(Path(args.env_file))
    base_url = env.get("SUPABASE_URL", "").rstrip("/")
    service_key = env.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not base_url or not service_key:
        print("ERROR: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in the env file.", file=sys.stderr)
        return 2

    email = (args.email or env.get("FIRST_ADMIN_EMAIL", "")).strip().lower()
    password = args.password or env.get("FIRST_ADMIN_PASSWORD", "")
    if not email or not password:
        print("ERROR: no --email/--password given and FIRST_ADMIN_EMAIL/FIRST_ADMIN_PASSWORD missing.", file=sys.stderr)
        return 2

    full_name = args.full_name or email.split("@")[0].replace(".", " ").title()
    print(f"Provisioning Supabase Auth user at {base_url} ...")
    print(create_user(base_url, service_key, email, password, full_name))
    print("Done. Roles are assigned by the backend at first sign-in (POST /api/auth/bootstrap).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
