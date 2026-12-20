"""Bootstrap tool: set a user's role directly in the EcoLearn database.

WHY THIS EXISTS
---------------
Role-based access works like this in EcoLearn:
1. Everyone self-registers via Supabase Auth and is provisioned server-side
   as least-privilege "student" by POST /api/auth/bootstrap.
2. AFTER an administrator exists, roles are changed professionally through
   the audited API: PATCH /api/admin/users/{user_id} (ADMIN only, audit-logged).
3. The very first administrator cannot use (2) — no admin exists yet to grant
   it (chicken-and-egg). This script breaks the deadlock exactly once.

SECURITY
--------
- Server-side only. Reads DATABASE_URL from the repo .env (gitignored).
- Audit trail: the change is logged in audit_logs with action
  "bootstrap.role_promoted" so it is never a silent privilege escalation.
- Prefer PATCH /api/admin/users/{id} for all later role changes.

USAGE
-----
    python scripts/set_user_role.py --email billyelcie7@gmail.com --role admin
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

VALID_ROLES = {"student", "educator", "waste_staff", "facilities_staff", "management", "admin"}


def load_env(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.is_file():
        return values
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        values[key.strip()] = value.strip()
    return values


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--email", required=True, help="Email of the account to promote")
    parser.add_argument("--role", required=True, choices=sorted(VALID_ROLES), help="Role to assign")
    parser.add_argument("--env-file", default=str(REPO_ROOT / ".env"))
    args = parser.parse_args()

    env = load_env(Path(args.env_file))
    database_url = env.get("DATABASE_URL", "")
    if not database_url:
        print("ERROR: DATABASE_URL missing from the env file.", file=sys.stderr)
        return 2

    from sqlalchemy import select

    from app.core.database import get_session_factory
    from app.core.audit import log_audit
    from app.modules.auth.models import User

    session_factory = get_session_factory()
    with session_factory() as db:
        user = db.execute(
            select(User).where(User.email == args.email.strip().lower())
        ).scalar_one_or_none()
        if user is None:
            print(f"ERROR: no EcoLearn profile found for {args.email}. Sign in once so the "
                  "backend provisions the profile (POST /api/auth/bootstrap), then re-run.",
                  file=sys.stderr)
            return 1

        previous_role = user.role
        if previous_role == args.role:
            print(f"No change: {user.email} already has role '{args.role}'.")
            return 0

        user.role = args.role
        log_audit(
            db,
            actor_user_id=user.id,
            action="bootstrap.role_promoted",
            entity_type="user",
            entity_id=str(user.id),
            before_state={"role": previous_role},
            after_state={"role": args.role, "reason": "first-admin bootstrap via scripts/set_user_role.py"},
        )
        db.commit()
        print(f"Promoted {user.email}: {previous_role} -> {args.role} (audit log written)")
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
