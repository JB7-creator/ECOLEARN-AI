# EcoLearn AI — Architecture Decision Records (ADRs)

**Date:** 19 December 2026
**Status:** Accepted Baseline (pre-frontend brand tokens)
**Target Standard:** Institutional & UNEP-grade reliability, security, auditability, and honest AI evaluation.

This document replaces ad-hoc choices with explicit **compare-and-contrast decisions** across Authentication, Media/Object Storage, Multi-Model AI Routing, and Cloud Hosting (including **verified December 2026 GitHub Student Developer Pack** offers).

---

## ADR-001: Multi-Provider Authentication & Decoupled DB-Backed RBAC

**Requirement:** Support **Email/Password**, **Google OAuth**, **Microsoft/Entra ID** (institutional/student accounts), **GitHub OAuth**, optional **Magic Link / TOTP MFA**, and survive future IdP migration without rewriting business modules — while maintaining strict server-side **6-role RBAC** (`student`, `educator`, `waste_staff`, `facilities_staff`, `admin`, `management`) and immediate revocation.

| Option | Free Tier (Dec 2026) | OAuth / SSO Support | Lock-in & Scaling | Strengths / Weaknesses |
|---|---|---|---|---|
| **Supabase Auth** | **50,000 MAU** | Unlimited social providers (**Google, Microsoft/Azure Entra ID, GitHub**), Email+Password, Magic Link, TOTP MFA | **Low** — open-source GoTrue, standard JWT/JWKS, self-hostable | Best raw scale & cost (`$0.00325/MAU` beyond Pro). Pairs natively with Postgres. **Catch:** must never trust client-editable `user_metadata` for roles. |
| **Clerk** | **50,000 MRU** *(retained >24h)* | 20+ connectors (Google, Microsoft, GitHub), pre-built React UI | **Medium-High** — proprietary hosted SaaS (`$0.02/MRU` overage) | Fastest polished UI widgets, great DX. **Catch:** higher scaling bill & heavier lock-in for a university system. |
| **Auth0 (Okta)** | **25,000 MAU** | Unlimited social logins; **only 1 enterprise connection** on Free | **High** — steep paid cliffs after free tier | Enterprise compliance pedigree, overkill & expensive for multi-institution academic scaling. |
| **Appwrite Education** | Pro limits for **6 months** (Student Pack) | Email + OAuth | **Medium** — credit cliff after 6 months | Great short-term hackathons; weak fit for a university platform meant to persist past July 2027. |

### Decision
**Primary Identity Provider:** **Supabase Auth** configured with **Email/Password + Google OAuth + Microsoft (Azure Entra ID) + GitHub OAuth** (and optional MFA for `admin`/`management`).
**Architectural Guardrail (Zero IdP Lock-In):**
1. FastAPI verifies **any standards-compliant OIDC/JWT** (HS256 secret for legacy/dev, or RS256/ES256 via `AUTH_JWKS_URL` — works with Supabase, Clerk, Auth0, or Keycloak without changing a single module).
2. **Authentication ≠ Authorization:** The IdP proves *who* signed in (`sub` UUID). Every FastAPI request queries **`public.users`** in PostgreSQL for `role` and `is_active`. Self-registration **always** provisions `role = 'student'`. Deactivating a user in PostgreSQL revokes API access **immediately**, even before their JWT expires.

---

## ADR-002: Split Media vs. Compliance Object Storage

**Requirement:** Fast, compressed mobile waste-scan photos **plus** private, large, tamper-traceable compliance evidence (recovery receipts, CSV/PDF reports, ML artifacts) with **zero public exposure** of sensitive uploads.

| Option | Free Tier (Dec 2026) | Image Transforms | Raw / PDF / CSV Support | Private Signed Access | Verdict |
|---|---|---|---|---|---|
| **Cloudinary** | **25 pooled credits/mo** (~25 GB storage/bandwidth or 25k transforms) | **Best-in-class** (auto-WebP/AVIF, resize, CDN delivery) | Weak — **10 MB max raw file**, burns credits | `type="authenticated"` + `sign_url=True` (locks both original & transforms!) | **Use for IMAGES only** |
| **Backblaze B2** | **10 GB always free**, **no credit card**, free egress up to 3× stored | None built-in (pair w/ Cloudinary or backend Pillow) | **Best-in-class** (S3-compatible, private bucket, zero card barrier) | Private by default + S3v4 presigned URLs | **Use for EVIDENCE, REPORTS & ARTIFACTS (Primary)** |
| **Cloudflare R2** | **10 GB/mo**, 1M Class A, 10M Class B, **$0 egress** *(card required to activate)* | None built-in | Excellent (up to 5 TiB) | Private by default + S3 presigned URLs | Optional swap once card/billing is available |
| **Supabase Storage** | **1 GB**, 5 GB egress, no card | Paid Pro feature only | Good | Private buckets + signed URLs | Weakest media quota — fallback only |
| **Azure Blob Storage** | Via Student Pack **$100 credit** | None built-in | Enterprise-grade (regional, incl. South Africa North) | SAS tokens / RBAC | Best future institutional/data-residency upgrade |

### Decision — Dual-Tier `StorageRouter` (`backend/app/core/storage.py`)
1. **Tier 1 — Image Media (`media_images`):** **Cloudinary** (`type="authenticated"`, `sign_url=True`, EXIF/GPS stripped & magic-byte checked in FastAPI *before* upload). Fast mobile rendering & bandwidth savings for waste scans and UI thumbnails.
2. **Tier 2 — Private Documents & Evidence (`private_docs`):** **Backblaze B2** (S3v4-compatible private bucket, 10 GB always free, **no credit card required**, short-lived presigned URLs returned only after FastAPI RBAC check) for waste recovery evidence PDFs/receipts, exported CSV/PDF institutional reports, and model snapshots. *(Swap to `r2` or `s3` later via 1 env flag — zero code changes.)*
3. **Dev / CI / Offline Mirror:** `local` private disk adapter (`./storage`, never mounted via `StaticFiles`) automatically used in tests or when cloud credentials are omitted.

---

## ADR-003: Task-Routed Multi-Provider AI Gateway (No Single-Key Bottleneck)

**Requirement:** Never force one LLM API key to handle every task, never hit a single free-tier `429` dead end during live demos, and **never** use an LLM where a deterministic formula or evaluated ML model is scientifically required.

### Layer A — Non-LLM Core Intelligence (Mandatory for Scientific & UNEP Rigor)
- **Waste Classification (Primary):** Fine-tuned **`MobileNetV3-Small`** (PyTorch CPU, TrashNet + local Kenyan waste photos) — delivers reproducible held-out **Precision, Recall, F1, Confusion Matrix, and ECE calibration**.
- **Water & Electricity Forecasting/Anomalies:** Tiered **`<14d` `insufficient_history`** → **`14–59d` `Nixtla/statsforecast` (`SeasonalNaive`/`AutoETS`, Apache 2.0) 95% interval anomaly check** *(with rolling IQR/MAD fallback)* → **`>=60d` temporal-split `XGBoost` (`.json`/`.ubj`) + `SHAP` benchmarked against `SeasonalNaive`**. See [`docs/REPO_ASSESSMENT.md`](REPO_ASSESSMENT.md).
- **Carbon Accounting:** Pure **deterministic Python** (`formulas.py`) + versioned **Kenya EPRA / UK DESNZ-DEFRA / IPCC** emission factors. **Zero LLM math.**

### Layer B — Task-Routed Multi-Provider LLM Gateway (`backend/app/services/ai_gateway.py`)
All providers speak OpenAI-compatible HTTP (`openai` SDK / `httpx`). Every task routes to its **best-fit model class** with automatic **`429` / `5xx` / timeout failover** and a **per-provider circuit breaker**:

| Task Key | Purpose | Primary Provider (Strength) | Fallback Chain | Hard Guardrail |
|---|---|---|---|---|
| `fast_route_json` | Intent classification, topic tagging, JSON extraction, quiz hint routing | **Groq** (ultra-low LPU latency; *watch strict 8K TPM / daily RPD caps*) | `gemini` → `openrouter` (`openrouter/free`) → deterministic rules | Pydantic JSON schema validation; retry once on invalid JSON |
| `grounded_rag_explain` | **M1 Learning Assistant** explaining concepts (English & Swahili) | **Gemini API** (1M+ context, strong citation adherence & multilingual; *5–15 RPM free cap*) | `openrouter` → `groq` → `nvidia` *(dev/proto only!)* → extractive DB snippets | Retrieves Postgres `tsvector` **`is_approved=true`** lessons first; **strips/rejects any unverified `lesson_id`** |
| `deep_reasoning_synthesis` | **M6 Executive SDG Summaries** & cross-module policy briefs | **Gemini Carbon/Neon** (frontier reasoning + 1M context) | `openrouter` (DeepSeek V4.1 / reasoning) → `nvidia` *(dev/proto only!)* → deterministic summary | Fed **only** computed KPI envelopes (incl. `null` & `contains_synthetic_data`); cannot invent numbers |
| `vision_second_opinion` | **M2 Advisory Second Opinion** *only* when `MobileNetV3` flags `needs_human_review=true` | **Gemini Multimodal** (native image understanding) | `nvidia` (Nemotron VL, *proto only*) → `openrouter` (vision free/low-cost) → human review queue | Always tagged **`advisory_second_opinion`**; **never** replaces `MobileNetV3` held-out metrics or sets `verified` recovery |

> **Provider Terms & Model Rotation Warnings (Verified Dec 2026):**
> - **NVIDIA NIM (`build.nvidia.com`):** Old finite credit system is retired; free tier is rate-limited and restricted to **non-commercial prototyping / research only**. Keep NVIDIA behind **dev/proto failover** (never sole commercial dependency).
> - **OpenRouter (`openrouter/free`):** Free models rotate dynamically and carry privacy caveats (some providers may log prompts for training). Never send personally identifiable user data (emails, IDs, GPS) to free-tier LLM endpoints — strip PII in the gateway!
> - **Groq:** Fastest tokens/sec via LPUs, but strict free-tier TPM/RPD caps — reserve for short `fast_route_json` prompts and fallback duty, not giant context dumps.
> - **OpenCode:** Optional OpenAI-compatible proxy/dev-tool slot (`OPENCODE_API_KEY`); primarily a coding tool, disabled unless explicitly configured.
> - **Live Model Verification:** Run `python scripts/probe_ai_providers.py` after filling `.env` to verify active model IDs via each provider's `/models` endpoint before locking production env vars.

---

## ADR-004: Hosting & GitHub Student Developer Pack Utilization (Verified Dec 2026)

> **Correction to common stale blog posts:**
> - **DigitalOcean** left the GitHub Student Developer Pack in mid-2026 — **do not plan around DigitalOcean student credits**.
> - **GitHub Models** was retired on **July 30, 2026** (migrated to Azure AI Foundry) — **do not wire API traffic to GitHub Models**.

### Active Student Pack Perks We Actually Use
| Offer (Verified Dec 2026) | Value | EcoLearn AI Role |
|---|---|---|
| **Namecheap (`.me`)** or **`.TECH` (`.tech`)** | Free domain + SSL for 1 year | Professional HTTPS domain (e.g., `ecolearn-mnuc.tech`) for UNEP evaluators & mobile camera `getUserMedia()` |
| **Sentry (Student Tier)** | 50K errors, 100K txns, 1 GB attachments, 500 replays/yr | Live error tracking, FastAPI/React crash telemetry & demo-day observability |
| **Microsoft Azure for Students** | **$100 credit** (18+, no card) + 25+ free services | Primary cloud container host option (**Azure Container Apps / App Service**, region: South Africa North for low East Africa latency) or **Azure AI Foundry** / Blob backup |
| **Heroku** | **$13/mo × 24 mo ($312)** *(card required)* | Reliable alternative/backup host for containerized FastAPI backend (2 years of runway!) |
| **GitHub Pro + Codespaces + Copilot Student** | Free during studies | CI/CD (`ci.yml`), branch protection, cloud dev parity |

### Recommended Production Topology (Zero-to-Low Cost, Evaluator-Ready)
1. **Frontend (HTTPS + CDN):** **Cloudflare Pages** or **Vercel** connected to custom **`.tech`/`.me` domain** (Student Pack).
2. **Backend + ML Container (`Docker`):** **Azure Container Apps / App Service** (Student Pack `$100` credit, **2 GB RAM** so CPU PyTorch + XGBoost/SHAP never OOM) *or* **Heroku** (`$312` Student Pack credit) *or* **Railway**.
3. **Database:** **Supabase PostgreSQL 16+** (Session Pooler / Direct URI for Alembic + `FOR UPDATE`).
4. **Auth:** **Supabase Auth** (Email + Google + Microsoft/Entra ID + GitHub).
5. **Storage:** **Cloudinary** (`authenticated` signed URLs for images) + **Cloudflare R2** (private bucket, `$0` egress for evidence/reports/ML weights).
6. **Observability:** **Sentry** (Student Pack) for both FastAPI and React.
7. **Offline Exhibition Insurance:** Same `docker-compose.yml` tested locally in airplane mode on primary + backup laptops.

---

## ADR-005: Governed AI Intelligence Layer (Single Gateway + Deny-by-Default RLS)

**Requirement:** Add an AI intelligence layer to all six modules — lesson tutor, learning coach, Lesson Studio with English/Swahili translations, management insights, facilities anomaly explainer, mission coach — **without** breaking the honesty conventions (verified vs. self-reported, `null` ≠ `0`), without a second model client, and without exposing Supabase-side data access beyond what the backend authorizes.

| Option | Verdict |
|---|---|
| **One hardened `AIGateway` + `AIGovernor` pipeline (cache → quota → invoke → usage)** reusing the four ADR-003 task routes | **Chosen** — one place for PII redaction, budget, retries, telemetry; no new provider clients |
| Per-feature LLM clients / a separate chatbot module | Rejected — duplicated API keys, circuit breakers and cost controls; drifts from ADR-003 |
| In-memory rate limiting / caching | Rejected — serverless cold starts lose state; quotas must survive restarts and be auditable |
| Let AI compute official statistics or confirm faults | Rejected — violates the honesty conventions; AI may only explain verified data |
| AI-layer tables without RLS | Rejected — usage telemetry and drafts are user-identifiable; defense-in-depth demanded |

### Decision
1. **Single hardened pipeline:** every AI capability flows through one `AIGovernor` sequence — **cache check (TTL, hit never consumes quota) → DB-backed daily quota → gateway invoke → usage record**. The gateway keeps PII redaction, bounded failover, transient-error retries (429/5xx/timeout), a per-provider circuit breaker, and `usage_recorder` telemetry (one `ai_usage_events` row per attempt, including cache hits).
2. **Provider failover with a bounded budget:** the whole failover chain per request is capped by `AI_FAILOVER_BUDGET_SECONDS=30` (wall-clock), so live demos can never hang on a dead provider. The task-routed chain stays **Gemini → Groq → OpenRouter** (vision: Gemini → NVIDIA → OpenRouter, prototype-gated); `/api/ai/status` diagnostics are **admin-only**.
3. **DB-backed daily limits on the Africa/Nairobi calendar day:** `ai_daily_usage` keyed `(user_id, usage_date)`; limits student **20**, educator **30**, `facilities_staff` **20**, `management` **10**, default **5**; exhaustion raises HTTP 429 carrying the Nairobi reset time.
4. **Human per-language approval for published lessons:** Lesson Studio drafts (`lesson_drafts`) and translations (`lesson_translations`) reach students only after an **admin approves each language**; educators create/edit/submit but can never approve (no self-approval for AI-generated content). Seeding and regeneration **never overwrite** an approved or educator-edited translation.
5. **Verified-data-only rules:** AI never computes official statistics and never confirms faults. Management insights receive only `compute_institutional_dashboard()` KPI envelopes (with `contains_synthetic_data` and missing-data labels); the facilities explainer receives only anomaly-row facts plus approved lessons and is framed as *indication, not confirmed fault*; mission coaching never mutates challenges, points, or submissions. Stored `cost_estimate_usd` is a configurable price-table estimate, never a billed amount.
6. **RLS deny-by-default:** all six new tables (`ai_usage_events`, `ai_daily_usage`, `ai_cache_entries`, `ai_recommendations`, `lesson_translations`, `lesson_drafts`) enable Row Level Security with scoped `SELECT` policies only — own rows for users, approved translations for authenticated users, admin/management diagnostics via `users.role` — and **no** write policies: all writes flow through the FastAPI service connection, which remains the single authorization authority (bypasses RLS by design).
7. **Schema delivery:** Alembic (`0002_ai_layer_tables`, `0003_education_ai_tables`) remains the source of truth; [`docs/supabase/ai_layer_setup.sql`](supabase/ai_layer_setup.sql) — generated deterministically by `scripts/generate_ai_layer_sql.py` from the same SQLAlchemy metadata plus the committed curriculum JSONs — is the idempotent Supabase SQL Editor deliverable (schema, indexes, RLS, seeds, rollback guidance) and is never executed by CI.
