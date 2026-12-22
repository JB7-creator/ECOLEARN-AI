# AI Layer Implementation Plan (feature/ai-layer)

> Branch: `feature/ai-layer` from `main` @ 06088f3. Baseline verified: `python -m pytest tests -q` → **127 passed** (backend), `npm run build` passing state assumed from repo status.
> This plan records the audit findings and the file-by-file change plan for the intelligence layer. Written before implementation; updated as slices complete.

## 1. Audit summary (what exists, what is missing)

### Existing strengths (preserved, reused)
- **AI Gateway** (`backend/app/services/ai_gateway.py`): task-routed providers (gemini/groq/openrouter/nvidia/opencode, all OpenAI-compatible), circuit breaker (single-failure trip, in-memory), PII redaction, `generate_json` with 1 repair attempt, lesson-citation verifier, `prototype_only` gating, DI seams (`completion_fn`, `clock`). Tests fake it via injected `completion_fn`.
- **Grounded assistant**: `POST /api/education/assistant` — tsvector retrieval over approved lessons, decline-on-no-source, extractive fallback, verified citations.
- **RBAC**: 6 roles (`student`, `educator`, `waste_staff`, `facilities_staff`, `admin`, `management`), `require_roles`, no-self-verify, owner-scoping, DB-backed role checks per request.
- **Honesty conventions**: KPI envelope with `data_source/period/calculation_method/contains_synthetic_data`, null ≠ 0, `open_investigation` anomaly state machine, verified-vs-self-reported everywhere.
- **Education schema**: `topics`, `lessons` (flat markdown, `is_approved` bool), `assessments/questions/question_options` (server-side grading, `is_correct` never serialized), `user_lesson_progress`, `assessment_attempts` (full `answers_json` history), `pathway_items`.
- **Analytics**: `compute_institutional_dashboard()` returns 7 KPI envelopes — importable, the only sanctioned numeric source for management AI.
- **Frontend**: `EducationExperience.tsx` (topics→lessons→quiz→progress→assistant), hand-rolled safe markdown renderer, `useResource` fetch convention, consistent loading/error/empty states, design tokens (forest/espresso/burnt palette, Space Grotesk/IBM Plex Sans).

### Gaps the AI layer must fill
1. No DB-backed usage tracking, daily limits, 429s, or caching for AI.
2. No bounded failover time; no transient-error retries; `/api/ai/status` unauthenticated.
3. Route order is task-inconsistent with the Gemini → Groq → OpenRouter preference.
4. No lesson translations/language fields anywhere; no interactive block content; no approval workflow endpoints (`is_approved` only settable by direct DB writes; `approved_by` never populated).
5. No studio/draft pipeline; no coach recommendations (only `weak_assessment_score` pathway items); no management insight generation; no facilities anomaly explainer; no mission coach.
6. Prototype-only providers allowed by default in every env (must be disabled in production).
7. 429 exists in the error-map but nothing emits it.

## 2. Design decisions (recorded)

| # | Decision | Rationale |
|---|---|---|
| D1 | **Admin approves** studio drafts (per language); educators create/edit/submit/reject-own. | Existing architecture: "Content write/approve: `admin`"; preserves no-self-approval for AI-generated content. |
| D2 | Curriculum seeds **approved** (human-curated, evidence-cited), except one Swahili translation left unapproved to demonstrate per-language gating; studio drafts are always unapproved until decided. | Deliverable 3 requires reporting approval status; test #3 requires unapproved content never reaching students. |
| D3 | The **3 existing lessons become the 3 flagship interactives** (IDs preserved): `waste-segregation-basics` → Waste Detective; `water-anomaly-investigation` → Water Meter Mystery; `kenya-grid-context` → Energy Detective. 18 new lessons added (2 more per those topics + 3 per topic for climate/biodiversity/food/consumption) = 21 lessons, 42 translations. | "Preserve existing lesson IDs… never overwrite working features"; minimal additive design. |
| D4 | Spaced review is computed **statelessly** from `assessment_attempts` + `user_lesson_progress` (SM-2-lite intervals). No new schedule table. | Minimal additive migrations; derivable data stays derived. |
| D5 | New AI capabilities reuse the **4 existing `AITask` routes**; no new provider clients or chatbot module. Tutor/coach/facilities → `grounded_rag_explain`; studio generation & management briefs → `deep_reasoning_synthesis`; mission ranking → `fast_route_json`. | "Extend the AI Gateway… do not create another model client." |
| D6 | RLS: **enable + deny-by-default** on all new tables; only scoped policies (approved translations readable by authenticated users; usage rows readable by owner; admin diagnostics by `users.role='admin'`). The FastAPI service connection (postgres role) bypasses RLS — matches current no-RLS posture while adding defense-in-depth for Supabase-side access. | "RLS policies consistent with the existing architecture" (backend is the authorization authority). |
| D7 | `/api/ai/status` moves behind `require_roles(Role.ADMIN)`. | "Restrict provider diagnostics to administrators." |
| D8 | Daily limits keyed `(user_id, usage_date)` with `usage_date` computed in **Africa/Nairobi**; AI responses cached DB-side keyed by `(task, scope, context_hash)` with TTL; cache hits do **not** consume quota. | Spec §2; serverless cold starts make in-memory state unusable. |
| D9 | AI cost is an **estimate** from configurable per-token price defaults; stored `cost_estimate_usd` is labeled estimated and never displayed as a billed amount. | Never present estimates as official figures. |
| D10 | Lesson translations are additive rows keyed `(lesson_id, language_code)`; the existing `lessons` row remains the English master fallback. Seed upserts only when the translation is absent **or** still unapproved-and-unedited; never touches approved/educator-edited translations. | Spec §6 (idempotent, version-aware, never silent overwrite). |

## 3. Slices and file-by-file changes

### Slice 1 — Gateway hardening + governance (no behavior change to existing endpoints)
| File | Change |
|---|---|
| `backend/app/services/ai_gateway.py` | Add bounded failover (`ai_failover_budget_seconds` deadline in `generate()`), transient-error classification (429/5xx/timeout → retry same provider up to `ai_transient_retry_attempts` with small backoff + Retry-After respect), configurable circuit threshold (`ai_circuit_failure_threshold`), `usage_recorder` hook emitting `AIUsageEvent` dataclass per attempt, prototype warnings preserved. No signature breaks. |
| `backend/app/core/config.py` | New settings: routes reordered `gemini,groq,openrouter` (fast/rag/deep; vision stays `gemini,nvidia,openrouter`), `ai_failover_budget_seconds=30`, `ai_transient_retry_attempts=1`, `ai_circuit_failure_threshold=1`, `ai_rate_limits_enabled=true`, `ai_daily_limit_student=20`, `ai_daily_limit_educator=30`, `ai_daily_limit_management=10`, `ai_daily_limit_facilities_staff=20`, `ai_daily_limit_default=5`, `ai_rate_limit_timezone="Africa/Nairobi"`, `ai_cache_enabled=true`, `ai_cache_default_ttl_seconds=3600`, `ai_price_usd_per_million_tokens` (JSON, defaults for known models). Production validator: fail if `ai_allow_prototype_only_providers` is true outside dev/test. |
| `backend/app/modules/ai/__init__.py`, `models.py` | New tables: `ai_usage_events` (user, role, task, provider, model, status, latency_ms, tokens, `cost_estimate_usd`, `usage_date` (Nairobi), `context_hash`, error type, created_at; indexes on `(user_id, created_at)` and `(usage_date)`), `ai_daily_usage` (unique `(user_id, usage_date)`, `request_count`), `ai_cache_entries` (`cache_key` unique, task, scope, `response_json`, model, `expires_at`, `hit_count`), `ai_recommendations` (kind, status `proposed|accepted|dismissed`, title, body, `evidence_json`, `suggested_owner_role`, period, `is_synthetic`, model/provider, decided_by/at, `source_refs_json`). |
| `backend/app/modules/ai/service.py` | `AIAccessService`: `enforce_daily_limit(db, user)` → raises `AIRateLimitedError(reset_at)` (HTTP 429 mapping), `record_usage`, `cache_get/cache_put` (scoped keys, TTL), `nairobi_today()`. |
| `backend/app/modules/ai/router.py` | `GET /api/ai/usage/me` (own usage + remaining quota + reset time), admin: `GET /api/ai/status` (moved from main.py), `GET /api/ai/usage` (paginated). |
| `backend/app/main.py` | Remove unauthenticated `/api/ai/status`; register ai router; 429 handled by existing error map (`RATE_LIMITED`). |
| `backend/app/core/models.py` | Register new models. |
| `backend/alembic/versions/0002_ai_layer_tables.py` | Explicit `op.create_table` for 4 tables + indexes (additive only). |
| Tests | `test_ai_gateway_hardening.py` (budget stops chain, transient retry, threshold), `test_ai_governance.py` (429 + Nairobi reset per role, cache hit ≠ quota, owner-scoped usage, admin-only status 401/403). |

### Slice 2 — Education intelligence (translations, tutor, coach, studio, curriculum)
| File | Change |
|---|---|
| `backend/app/modules/education/models.py` | Add `LessonTranslation` (`lesson_translations`: lesson_id FK CASCADE, `language_code` CHECK ('en','sw'), title, body_markdown, `content_blocks` JSON, `blocks_version` default 1, `source_url`, `source_citation`, `is_approved` default False, `approved_by` FK SET NULL, `approved_at`, `rejection_note`, `version` default 1, timestamps, UNIQUE `(lesson_id, language_code)`) and `LessonDraft` (`lesson_drafts`: topic_id, created_by, title, status CHECK draft/in_review/approved/rejected, `source_material`, `source_url`, `ai_generation_json`, `en_content`/`sw_content` JSON, `en_status`/`sw_status` CHECK draft/approved/rejected, `admin_note`, `published_lesson_id`, timestamps). |
| `backend/app/modules/education/router.py` | `GET /lessons/{id}?language=en|sw` (approved-only for students; falls back to master), tutor actions on `POST /assistant` (`action`: ask/explain_simply/hint/example/quiz_me/swahili + optional `lesson_id`; hint-first prompts; misconception correction; decline-outside-approved-knowledge), `GET /coach/next` + `GET /coach/reviews` (stateless spaced review from attempts/progress/pathway), Lesson Studio endpoints (educator create/list/edit/submit; admin approve/reject per language; materialization into `lesson_translations` + optional new lesson + assessment; source inspection fields; audit `education.studio.*`). All AI paths via `AIAccessService`. |
| `backend/app/modules/education/schemas.py` (new) | Strict Pydantic schemas incl. `TutorActionOutput`, `LessonDraftBlock` union (discriminated by `type`; approved block types only), `StudioGenerationSchema` (en+sw+quiz), `CoachNextOutput`. |
| `backend/seed_data/curriculum/*.json` (new) | 21 lessons × en/sw: idempotent source of truth (objective, scenario, Kenyan campus example with evidence + citation, action, 3 questions with explanations, misconception check, reflection, source URL + page/section). Flagship three carry `content_blocks` (scenario_decision, drag_sort, predict_reveal, calculation, quiz, misconception, reflection, mission_link). |
| `backend/seed.py` | Curriculum loader: by-slug insert-if-absent for lessons; translations inserted when missing or unapproved-unedited; per-run report of inserted/skipped; never mutates approved/edited rows. |
| `backend/app/core/models.py`, alembic `0003_education_ai_tables.py` | Register + additive migration for 2 tables (+ FTS index over approved translations where useful). |
| Tests | `test_lesson_translations.py`, `test_tutor_actions.py` (incl. off-topic decline, unapproved never returned), `test_coach.py`, `test_lesson_studio.py` (schema rejection, per-language approval, admin-only, educator own-draft scoping), `test_curriculum_seed.py` (42 records, idempotent rerun, approved content preserved). |

### Slice 3 — Management, Facilities, Missions
| File | Change |
|---|---|
| `backend/app/modules/analytics/router.py` | `POST /api/analytics/ai-insights` (management/admin): `compute_institutional_dashboard` envelopes → `deep_reasoning_synthesis` with strict `InsightBundle` schema; each recommendation carries `evidence` (kpi key/value/period/method), `suggested_owner_role`, `is_synthetic`/missing-data labels; persists `ai_recommendations`; `GET` list; `POST /{id}/decide` (accept/dismiss; audited). AI prompt receives only KPI envelopes; deterministic fallback when AI unavailable. |
| `backend/app/modules/resources/router.py` | `POST /api/resources/anomalies/{id}/ai-explanation` (facilities_staff/management/admin): grounded on the anomaly row facts + approved related lessons; strict schema (`possible_causes[]`, `inspection_checklist[]`, `framing` fixed: indication-not-confirmed); cached; fallback = deterministic checklist. |
| `backend/app/modules/challenges/router.py` | `GET /api/challenges/ai-mission-coach` (any authenticated): candidates = active challenges minus user's already-verified/submitted, context = own lesson progress; AI ranks/explains via `fast_route_json` (strict schema), deterministic fallback ordering; never mutates challenges/points/submissions. |
| Tests | `test_management_insights.py` (prompt contains only supplied KPIs — asserted via fake gateway capture; RBAC; decide flow; synthetic labels), `test_facilities_explainer.py` (never "confirmed fault"), `test_mission_coach.py` (no points awarded; cross-user isolation). |

### Slice 4 — Frontend
| File | Change |
|---|---|
| `frontend/src/api/ai.ts` (new) | usage/quota + admin status/diagnostics clients. |
| `frontend/src/api/education.ts` | language param, tutor action call, coach endpoints, studio CRUD/decide. |
| `frontend/src/api/insights.ts`, `resources.ts`, `challenges.ts` | insights + decide; anomaly explain; mission coach. |
| `frontend/src/features/education/BlockRenderer.tsx` (new) + `blocks/*` | Typed, allow-listed renderer: `scenario_decision`, `explanation_card`, `visual_card`, `drag_sort`, `predict_reveal`, `calculation`, `quiz`, `misconception_check`, `reflection`, `mission_link`. Unknown type → neutral fallback card. Never evaluates strings/HTML. |
| `frontend/src/features/EducationExperience.tsx` | EN/SW switch in LessonReader; inline `LessonTutor` (5 contextual actions + free ask) inside the lesson; coach "next best action" + due reviews in ProgressPanel; Studio section (educator/admin): create-from-source, draft review, source inspection, per-language approve/reject; interactive blocks in lesson body. |
| `frontend/src/features/Modules.tsx` | DashboardModule: AI insights panel (evidence, owner, accept/dismiss, synthetic/missing labels). |
| `frontend/src/features/ResourcesModule.tsx` | "Explain with AI" on open anomalies (honest loading/fallback/429 states with Nairobi reset time). |
| `frontend/src/features/ChallengesModule.tsx` | "Suggested missions" panel (contextual recommendations only). |
| `frontend/src/components/ui.tsx` | Small additions only: `AiStateCard` (loading/unavailable/limited) reusing existing tokens. |

### Slice 5 — SQL deliverable, docs, verification
| File | Change |
|---|---|
| `docs/supabase/ai_layer_setup.sql` | Idempotent: preflight DO-block checks, `CREATE TABLE IF NOT EXISTS` for 6 new tables (+ indexes, CHECKs, RLS enable + deny-by-default + scoped policies), 42 translation INSERTs `ON CONFLICT DO NOTHING` (guarded against overwriting approved/edited rows), transaction boundaries, rollback guidance. **Never executed by us.** |
| `.env.example`, `README.md`, `docs/ARCHITECTURE.md`, `docs/ARCHITECTURE_DECISIONS.md` (ADR-005) | New AI settings documented; architecture delta. |
| Verification | Full backend suite, `npm run build`, PostgreSQL-parity checks (docker postgres when available), regression checklist from spec §9. |

## 4. Verification checklist (spec §9 mapping)
Tracked in `docs/ai-layer/VERIFICATION.md` (created in Slice 5 with honest results per item).

## 5. Status log
- 2026-12-22: Audit complete (5 subagent reports + first-hand reads). Plan written. Baseline: 127 backend tests pass.
