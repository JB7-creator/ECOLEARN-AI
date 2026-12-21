"""One-shot diagnostic: measure each network leg of the signup/sign-in flow.

Creates a disposable account, times every call, deletes the account.
Run:  python scripts/diagnose_signup_latency.py
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]


def load_env(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if line and not line.startswith("#") and "=" in line:
            k, _, v = line.partition("=")
            values[k.strip()] = v.strip()
    return values


def timed(label: str, fn):
    start = time.perf_counter()
    try:
        result = fn()
        elapsed = (time.perf_counter() - start) * 1000
        print(f"{label:<42} {elapsed:8.0f} ms   OK")
        return result, elapsed
    except urllib.error.HTTPError as exc:
        elapsed = (time.perf_counter() - start) * 1000
        body = exc.read().decode("utf-8", errors="replace")[:200]
        print(f"{label:<42} {elapsed:8.0f} ms   HTTP {exc.code}: {body}")
        return None, elapsed
    except Exception as exc:  # noqa: BLE001
        elapsed = (time.perf_counter() - start) * 1000
        print(f"{label:<42} {elapsed:8.0f} ms   ERROR: {exc}")
        return None, elapsed


def call(url: str, method: str, headers: dict, payload: dict | None = None) -> dict:
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode() if payload is not None else None,
        headers=headers,
        method=method,
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        raw = response.read().decode()
        return json.loads(raw) if raw else {}


def main() -> None:
    env = load_env(REPO_ROOT / ".env")
    fe = load_env(REPO_ROOT / "frontend" / ".env.local")
    base = env["SUPABASE_URL"].rstrip("/")
    anon = {"apikey": fe["VITE_SUPABASE_ANON_KEY"], "Content-Type": "application/json"}
    service = {"apikey": env["SUPABASE_SERVICE_ROLE_KEY"], "Authorization": f"Bearer {env['SUPABASE_SERVICE_ROLE_KEY']}", "Content-Type": "application/json"}
    test_email = "latency-probe@mnuc.ac.ke"

    print(f"Supabase project: {base}\n")

    # 0. JWKS fetch (what the backend pays on first token verification)
    timed("JWKS fetch (backend verification cost)", lambda: call(f"{base}/auth/v1/.well-known/jwks.json", "GET", {}))

    # 1. Sign-up exactly as the frontend does
    signup, _ = timed(
        f"signUp ({test_email})",
        lambda: call(
            f"{base}/auth/v1/signup",
            "POST",
            anon,
            {"email": test_email, "password": "LatencyProbe#2026", "data": {"full_name": "Latency Probe"}},
        ),
    )
    if signup is None:
        return
    session_returned = bool(signup.get("access_token"))
    print(f"{'  -> session returned immediately?':<42} {'YES (no email confirmation)' if session_returned else 'NO  (email confirmation is ON)'}\n")

    token = signup.get("access_token")
    user_id = (signup.get("user") or {}).get("id")

    # 2. If confirmation blocked the session, measure password grant instead
    if token is None:
        grant, _ = timed(
            "password grant (sign-in attempt)",
            lambda: call(f"{base}/auth/v1/token?grant_type=password", "POST", anon, {"email": test_email, "password": "LatencyProbe#2026"}),
        )
        if grant and grant.get("access_token"):
            token = grant["access_token"]

    # 3. Bootstrap (backend provisioning round-trip)
    if token:
        timed("POST /api/auth/bootstrap", lambda: call("http://127.0.0.1:8000/api/auth/bootstrap", "POST", {**anon, "Authorization": f"Bearer {token}"}))

    # 4. Cleanup: delete the disposable user
    if user_id:
        timed("cleanup: delete probe user (admin API)", lambda: call(f"{base}/auth/v1/admin/users/{user_id}", "DELETE", service))


if __name__ == "__main__":
    main()
