"""Vercel Functions entry point for the EcoLearn AI FastAPI backend.

Vercel's Python runtime imports this module and serves the ASGI ``app`` for
every request (FastAPI framework preset — detected from the root
``requirements.txt``). The repository root and ``backend/`` are prepended to
``sys.path`` so ``app.main`` resolves without packaging changes.

Heavy ML dependencies (torch, pandas, statsforecast, numpy) are intentionally
absent from the Vercel requirements; the affected services degrade to explicit
"unavailable" statuses at request time instead of failing at import time.
"""

from __future__ import annotations

import os
import sys

_PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_BACKEND_DIR = os.path.join(_PROJECT_ROOT, "backend")

for _path in (_PROJECT_ROOT, _BACKEND_DIR):
    if _path not in sys.path:
        sys.path.insert(0, _path)

from app.main import app  # noqa: E402
