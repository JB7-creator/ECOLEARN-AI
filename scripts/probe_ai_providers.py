"""Probe configured AI providers' /models endpoints using httpx (avoids urllib UA 403s).

Usage (from repo root, after copying .env.example -> .env and filling keys):
    python scripts/probe_ai_providers.py
"""

from __future__ import annotations

import sys
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.core.config import get_settings  # noqa: E402
from app.services.ai_gateway import build_provider_registry  # noqa: E402


def fetch_models(base_url: str, api_key: str, extra_headers: dict[str, str]) -> list[str]:
    url = base_url.rstrip("/") + "/models"
    headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json", **extra_headers}
    resp = httpx.get(url, headers=headers, timeout=15)
    resp.raise_for_status()
    items = resp.json().get("data") or []
    return sorted({str(item.get("id")) for item in items if item.get("id")})


def main() -> int:
    settings = get_settings()
    registry = build_provider_registry(settings)
    any_configured = False

    for name, spec in registry.items():
        if not spec.is_configured:
            print(f"[SKIP] {name}: API key or base URL not set.")
            continue
        any_configured = True
        tag = " (PROTOTYPE_ONLY)" if spec.prototype_only else ""
        try:
            models = fetch_models(spec.base_url, spec.api_key, spec.extra_headers)
            preview = ", ".join(models[:12])
            more = f" (+{len(models) - 12} more)" if len(models) > 12 else ""
            print(f"[OK]   {name}{tag}: {len(models)} models -> {preview}{more}")
        except httpx.HTTPStatusError as exc:
            print(f"[FAIL] {name}{tag}: HTTP {exc.response.status_code}")
        except Exception as exc:
            print(f"[FAIL] {name}{tag}: {type(exc).__name__}: {exc}")

    if not any_configured:
        print("\nNo AI provider keys configured in .env yet.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
