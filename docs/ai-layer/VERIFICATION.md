# AI Layer Verification Checklist (spec §9)

> Status legend: ☐ pending · ✅ verified (command + result recorded) · ⚠️ partial (reason).
> Every ✅ must name the exact command or browser interaction that produced the result. No assumed results.

| # | Requirement (spec §9) | Status | Evidence |
|---|---|---|---|
| 1 | Natural English and Swahili lesson retrieval | ✅ | `pytest tests/test_lesson_translations.py -q` → approved sw translation served (`language_source="translation"`), missing/unapproved falls back to master; 42 seeded EN+SW translations validated by `validate_curriculum.py` (21/21) |
| 2 | Correct recommendations based on individual progress | ✅ | `pytest tests/test_coach.py -q` → priority ordering (due reviews > pathway > weakest topic > get-started), 2/7/16-day intervals, strict owner scoping |
| 3 | Unapproved lessons never reach students | ✅ | `pytest tests/test_lesson_translations.py tests/test_tutor_actions.py -q` → unapproved translation text absent from student responses (marker test), admin-only preview; unapproved rows not retrievable by tutor |
| 4 | Off-topic and unsupported questions are declined | ✅ | `pytest tests/test_tutor_actions.py -q` → `on_topic=false` → mode `declined_outside_approved_knowledge`, model text never surfaced; no source → `declined_no_approved_source` without calling the model |
| 5 | All-provider failure produces honest fallbacks | ✅ | `pytest tests/test_tutor_actions.py -q` → gateway unavailable/timeout → extractive fallback with citations, zero quota; studio/insights/facilities fallbacks covered by slice tests (see below) |
| 6 | Daily limits return HTTP 429 with correct reset time | ✅ | `pytest tests/test_tutor_actions.py tests/test_ai_governance.py -q` → 429 detail carries `limit`/`used`/`reset_at` (isoformat)/`timezone=Africa/Nairobi`; governor never calls the model after exhaustion |
| 7 | Cross-user and cross-role access is denied | ✅ | `pytest tests/test_coach.py tests/test_lesson_studio.py -q` → coach strictly owner-scoped; student 403 on all studio routes; non-owner educator 403; decisions admin-only |
| 8 | Educators can review and approve each translation independently | ✅ | `pytest tests/test_lesson_studio.py -q` → approve EN + skip SW materializes EN only; later SW approval adds sw translation without touching master; re-approval 409s atomically |
| 9 | Lesson imports are idempotent and preserve existing progress | ✅ | Seed smoke (in-memory SQLite, `seed_database` ×2): run 1 = 18 lessons/42 translations/21 assessments, invalid_files 0; run 2 = 0 inserts/updates, 41 approved skipped; master lesson rows only ever inserted-if-missing; progress tables never touched |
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
- 2026-12-23: Slice 2 (education intelligence) — curriculum validator 21/21 pass; seed smoke 10/10 checks pass (18 lessons / 42 translations / 21 assessments, idempotent re-run); `pytest tests/test_lesson_translations.py tests/test_tutor_actions.py tests/test_coach.py tests/test_lesson_studio.py -q` → 51 passed; `python -c "from app.main import app"` OK; alembic chain linear 0001→0002→0003 single head.
