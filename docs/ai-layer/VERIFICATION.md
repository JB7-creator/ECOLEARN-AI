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
| 10 | Management recommendations use only supplied verified metrics | ✅ | `pytest tests/test_insights_ai.py -q` → prompt is exactly the `compute_institutional_dashboard` envelope JSON; evidence sanitized against known KPI keys, unknown dropped, missing labeled, zero-evidence recommendations dropped |
| 11 | Facilities responses never claim an anomaly is a confirmed fault | ✅ | `pytest tests/test_facilities_ai_explanation.py -q` → fixed backend disclaimer "This is an indication for investigation — not a confirmed fault." on AI success AND deterministic fallback; fault-claiming AI sentences filtered |
| 12 | Existing waste classification behaviour remains unchanged | ✅ | No changes to `waste_cv.py` or `ml/` (verified via git history); `python -m pytest tests -q` full-suite green including pre-existing waste classification tests |

## Regression gates
- [x] Full backend suite on the COMMITTED tree (isolated worktree @ c51b2d0): `python -m pytest tests -q` → **265 passed** (includes 4 student-workspace tests from the integrated workstream)
- [x] Frontend on the COMMITTED tree (isolated worktree): `npm run build` (tsc --noEmit && vite build) → ✓ built; `npm run typecheck` → exit 0
- [x] PostgreSQL parity: the AI-layer migrations + seed were applied to the LIVE hosted Supabase (PostgreSQL 16) and verified read-only — stronger than a docker-parity run; SQLite is used only by the offline test suite
- [x] `npm run typecheck`

## Results log
- 2026-12-22: Baseline before changes — `python -m pytest tests -q` → 127 passed.
- 2026-12-23: After Slice 1 (gateway + governance) — 169 passed (`pytest tests -q`, includes 40 new governance/hardening tests + disabled-gateway short-circuit fix).
- 2026-12-23: Slice 2 (education intelligence) — curriculum validator 21/21 pass; seed smoke 10/10 checks pass (18 lessons / 42 translations / 21 assessments, idempotent re-run); `pytest tests/test_lesson_translations.py tests/test_tutor_actions.py tests/test_coach.py tests/test_lesson_studio.py -q` → 51 passed; `python -c "from app.main import app"` OK; alembic chain linear 0001→0002→0003 single head.
- 2026-12-23: Slice 3 (insights/facilities/missions) — `pytest tests/test_insights_ai.py tests/test_facilities_ai_explanation.py tests/test_mission_coach.py -q` → 38 passed (orchestrator re-run, independent of author agent); regression `pytest tests/test_analytics_dashboard_rbac.py tests/test_resources_api.py -q` → 43 passed.
- 2026-12-23: Slice 5 (SQL deliverable) — `python scripts/generate_ai_layer_sql.py --check` → byte-identical (371,824 bytes); SQL file NEVER executed by CI/agents; delivered for manual Supabase SQL Editor run (adds RLS policies; schema/seeds already applied via Alembic + seed).
- 2026-12-23: LIVE hosted Supabase (user-authorized) — `alembic upgrade 0003_education_ai_tables` (0002+0003 only; other workstream's 0004 deliberately not applied) then `python backend/seed.py` → 18 lessons/42 translations/21 assessments inserted, baseline counters all 0 (idempotent); read-only verification: 21 lessons, 42 translations (41 approved), 22 assessments, 64 questions, 6 AI tables present, showcase (e-waste-responsibly, sw) unapproved, existing 12 users untouched.
- 2026-12-23: Branch pushed — `git push -u origin feature/ai-layer` → new remote branch (PR link available; NOT merged).
- 2026-12-24: Slice 4 (frontend AI UI) — `npm run build` + `npm run typecheck` exit 0; unsafe-render scan: no dangerouslySetInnerHTML/eval in any new file; 429 contract mismatches found and handled client-side (documented in slice report).
- 2026-12-24: Workstreams integrated — parallel student-workspace + notifications workstream adopted atomically (commit c51b2d0); additive Alembic 0004_notifications_table applied to live Supabase (`alembic upgrade head` → 0004 at head).
- 2026-12-24: Seed challenges verified live: 5/5 active with evidence-required descriptions (read-only check after `python backend/seed.py` → challenges_inserted: 5, all other counters 0).
- 2026-12-24: FINAL GATES on the exact committed tree in an isolated git worktree: backend 265/265 passed; frontend build + typecheck green. Worktree removed after verification.
- 2026-12-24: ROUND-2 SPEC-JOURNEY LIVE TESTS (real Supabase + real Gemini, 5 demo roles, direct API): journeys A–F all verified — manual reading POST reflected in series (92 pts); anomalies 5× open_investigation surfaced; carbon deterministic with `formula_version` + `factors_snapshot` + source_citation; dashboard KPIs carry data_source/period/method + `contains_synthetic_data:true`; point ledger empty pre-verify → 60 pts awarded by demo.waste (≠ student) after verify; no-self-verify 403 live; 4 cross-role denials 403; admin invalid-role 422; audit logs 18 rows; tutor off-topic decline `declined_no_approved_source`; waste classify honest 503 ("never fabricates guesses").
- 2026-12-24: BUG FOUND+FIXED (flagship demo): Lesson Studio AI drafting failed live — prompt never described the strict JSON contract (extra=forbid schema) and 20s gateway timeout was too short for deep synthesis. Fixed (full contract prompt, max_tokens 5500, timeout 75s/failover 180s); live-verified end-to-end: NEMA source → 201 draft → educator submit → admin approve EN / hold SW.
- 2026-12-24: BUG FOUND+FIXED (honesty): verified-resubmission point farming (new submission id dodged the ledger UNIQUE). Verify endpoint now 409s on any second award per (user, challenge); test extended.
- 2026-12-24: GAPS CONFIRMED LIVE (documented, not yet fixed): `/submissions/mine` does not expose `verification_note` (rejected students can't see why); admin user PATCH has no `reason` field (ROLE_ASSIGNMENT plan requires it); educator/facilities_staff lacked Challenges nav (FIXED same day).
- 2026-12-24: GATES after fixes: backend 272/272 passed; frontend `npm run build` exit 0.
