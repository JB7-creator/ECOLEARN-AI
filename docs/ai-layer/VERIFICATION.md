# AI Layer Verification Checklist (spec §9)

> Status legend: ☐ pending · ✅ verified (command + result recorded) · ⚠️ partial (reason).
> Every ✅ must name the exact command or browser interaction that produced the result. No assumed results.

| # | Requirement (spec §9) | Status | Evidence |
|---|---|---|---|
| 1 | Natural English and Swahili lesson retrieval | ☐ | |
| 2 | Correct recommendations based on individual progress | ☐ | |
| 3 | Unapproved lessons never reach students | ☐ | |
| 4 | Off-topic and unsupported questions are declined | ☐ | |
| 5 | All-provider failure produces honest fallbacks | ☐ | |
| 6 | Daily limits return HTTP 429 with correct reset time | ☐ | |
| 7 | Cross-user and cross-role access is denied | ☐ | |
| 8 | Educators can review and approve each translation independently | ☐ | |
| 9 | Lesson imports are idempotent and preserve existing progress | ☐ | |
| 10 | Management recommendations use only supplied verified metrics | ☐ | |
| 11 | Facilities responses never claim an anomaly is a confirmed fault | ☐ | |
| 12 | Existing waste classification behaviour remains unchanged | ☐ | |

## Regression gates
- [ ] Full backend suite: `cd backend; python -m pytest tests -q`
- [ ] Frontend typecheck + build: `cd frontend; npm run build`
- [ ] PostgreSQL parity (not SQLite alone): docker compose PostgreSQL run of Alembic migrations + seed + key queries (or documented limitation)
- [ ] `npm run typecheck`

## Results log
- 2026-12-22: Baseline before changes — `python -m pytest tests -q` → 127 passed.
- 2026-12-23: After Slice 1 (gateway + governance) — 169 passed (`pytest tests -q`, includes 40 new governance/hardening tests + disabled-gateway short-circuit fix).
