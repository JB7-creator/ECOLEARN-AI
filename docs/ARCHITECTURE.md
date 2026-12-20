# EcoLearn AI — System Architecture & API Contract (v2.1)

> **Architecture Style:** Three-tier **Modular Monolith** (not distributed microservices).
> **Architecture Decisions:** See [`docs/ARCHITECTURE_DECISIONS.md`](ARCHITECTURE_DECISIONS.md) for finalized Auth (Supabase Auth w/ Google + Microsoft/Entra ID + GitHub + Email), Dual-Tier Storage (`Cloudinary authenticated` images + `Cloudflare R2` private docs/evidence), Task-Routed Multi-Provider AI Gateway (Gemini / Groq / OpenRouter / NVIDIA NIM), and verified Dec 2026 GitHub Student Developer Pack hosting.
> **Status:** Hardened target design baseline — Sprint 0 freezes `openapi.json` → `frontend/src/api/schema.d.ts` before parallel feature work begins.

---

## 1. Three-Tier Architecture Diagram

```mermaid
flowchart TB
    subgraph Presentation["PRESENTATION LAYER — React + TypeScript (Vite)"]
        S_UI["Student Interface\n(Learn, Waste, Carbon, Challenges)"]
        E_UI["Educator Interface\n(Content, Cohort Progress, Verify Edu)"]
        W_UI["Waste Staff Interface\n(Collections, Recovery Evidence)"]
        F_UI["Facilities Staff Interface\n(Meters, Readings, Investigations)"]
        AD_UI["Admin & Management Dashboard\n(RBAC, Config, SDG KPIs, Reports)"]
    end

    subgraph App["APPLICATION & INTELLIGENCE LAYER — Python + FastAPI (Modular Monolith)"]
        AUTH["Auth, DB-Checked RBAC & Same-Tx Audit Logging"]
        M1["modules/education"]
        M2["modules/waste"]
        M3["modules/resources"]
        M4["modules/carbon (formulas.py)"]
        M5["modules/challenges"]
        M6["modules/analytics & reporting"]
        SHARED["backend/app/services/\nwaste_cv · forecasting · recommendations · grounded_ai"]
    end

    subgraph Data["DATA LAYER"]
        PG[("PostgreSQL 16+\n(Users, Roles, Meters, Readings,\nRecords, Assessments, Factors, Audit Logs)")]
        OBJ[("Private File / Object Storage\n(Waste Images, Evidence, Reports)\nLocal Disk or S3-compatible")]
        EVAL[("ML Artifacts & Held-Out Evals\n(weights gitignored; eval JSONs tracked)")]
    end

    subgraph Future["Future Controlled Integrations"]
        IOT["Smart Meters / ESP32 IoT"]
        LMS["Moodle / External LMS"]
    end

    Presentation <-->|"Authenticated REST JSON / Multipart"| AUTH
    AUTH --> M1 & M2 & M3 & M4 & M5 & M6
    M1 & M2 & M3 & M4 & M5 & M6 <--> SHARED
    M1 & M2 & M3 & M4 & M5 & M6 <--> PG
    M2 & M5 & M6 <--> OBJ
    SHARED --- EVAL
    IOT -.->|"Controlled Ingest API"| M3
    LMS -.->|"Controlled Sync API"| M1
```

---

## 2. Canonical Monorepo Layout

```text
ECOLEARN-AI/
├── .github/workflows/ci.yml        # pytest (Postgres) + tsc --noEmit + vite build + openapi drift check
├── docker-compose.yml              # PostgreSQL (healthcheck) + FastAPI (CPU-only PyTorch) + React/Vite
├── backend/
│   ├── alembic/                    # Single migration owner: Member 3
│   ├── app/
│   │   ├── main.py                 # FastAPI lifespan preload, CORS, rate limiting, error handlers
│   │   ├── core/
│   │   │   ├── config.py           # Pydantic settings; fail-fast on CHANGE_ME/DEMO_MODE outside dev
│   │   │   ├── database.py         # SQLAlchemy 2.0 engine (psycopg v3)
│   │   │   ├── security.py         # Password hashing, JWT, get_current_user() re-checks DB role/is_active
│   │   │   ├── audit.py            # Same-transaction audit writer + secret field denylist
│   │   │   └── storage.py          # Private local disk / S3 abstraction (UUID keys, never publicly mounted)
│   │   ├── modules/
│   │   │   ├── auth/               # Users, roles, login, profile, admin user PATCH
│   │   │   ├── education/          # Topics, lessons, questions, assessments, cohort progress, assistant
│   │   │   ├── waste/              # Image classify, configurable disposal rules, collections & recovery
│   │   │   ├── resources/          # Buildings, meters, cumulative/interval readings, anomalies, forecasts
│   │   │   ├── carbon/             # formulas.py (deterministic!), emission_factors, calculations, history
│   │   │   ├── challenges/         # Campaigns, submissions (no self-verify!), verification queue, ledger
│   │   │   ├── analytics/          # Cross-module KPIs, SDG indicators, traceability + synthetic flags
│   │   │   └── reporting/          # Authorized CSV/PDF report export (formula-injection safe)
│   │   └── services/
│   │       ├── waste_cv.py         # CPU MobileNetV3-Small (weights=None, sync def, EXIF transpose, margin flag)
│   │       ├── forecasting.py      # Tiered: <14d none, 14–59d statistical anomaly, ≥60d XGBoost (.json/.ubj) + SHAP
│   │       ├── recommendations.py  # Rule/score-based learning & conservation guidance
│   │       └── grounded_ai.py      # Postgres tsvector over approved lessons; verified lesson_id citations only
│   ├── tests/                      # pytest against PostgreSQL: negative RBAC matrix, formulas, API flows
│   ├── seed.py                     # Strictly idempotent; fails fast outside dev on default admin password
│   └── requirements.txt            # Pinned Python 3.11/3.12 + CPU-only torch wheel
├── frontend/
│   ├── src/
│   │   ├── api/schema.d.ts         # Auto-generated from backend openapi.json via openapi-typescript
│   │   ├── auth/                   # Auth context & RBAC route guards
│   │   ├── components/             # TraceabilityBadge, EmptyDataState ("No data", never 0), ErrorBanner
│   │   ├── features/               # education/, waste/, resources/, carbon/, challenges/, dashboard/, admin/
│   │   └── App.tsx
│   ├── package.json
│   └── tsconfig.json
├── ml/
│   ├── waste/                      # Dataset prep, train_mobilenet.py, calibration; weights gitignored
│   │                               # Committed metadata: labels.json, preprocess_config.json
│   ├── resources/                  # Synthetic demo generator, temporal train/eval, XGBoost .json/.ubj + SHAP
│   └── eval/                       # Committed JSON/CSV evaluation reports (P/R/F1, ECE, MAE/RMSE/R², anomaly F1)
├── docs/
│   ├── PRODUCT_SPEC.md
│   ├── MVP_PLAN.md
│   ├── ARCHITECTURE.md
│   ├── TEAM_WORKFLOW.md
│   └── EOI_DRAFT.md
├── .env.example
├── .gitattributes
├── .gitignore
└── README.md
```

---

## 3. Hardened PostgreSQL Data Model & Integrity Constraints

| Domain | Tables | Mandatory Integrity / Traceability Rules |
|---|---|---|
| **Identity, Org & Audit** | `institutions`, `buildings`, `departments`, `roles`, `users`, `audit_logs` | Single seeded MNUC `institution_id` (extensible later). Case-insensitive unique `email` (`CITEXT` or `lower(email)` index). Soft-delete users (`is_active=false`). `audit_logs` written **in the same DB transaction**, `ON DELETE RESTRICT` on `actor_user_id`, DB trigger/revoke blocks `UPDATE`/`DELETE`, secret denylist strips `password_hash`/tokens. |
| **Education (M1)** | `topics`, `lessons`, `questions`, `question_options`, `user_lesson_progress`, `pathway_items`, `assessments`, `assessment_attempts` | `is_approved`, `source_ref` citation, PostgreSQL `tsvector` GIN index on approved lessons. **Never expose `is_correct` in student GET payloads.** |
| **Waste (M2)** | `waste_disposal_rules`, `waste_classifications`, `waste_collections`, `waste_recovery_records` | **Item guesses decoupled from bulk weight logs.** `waste_classifications`: `confidence`, `top2_margin`, `needs_human_review`, `image_storage_key`, nullable `reviewed_by`. `waste_disposal_rules` keyed by `category_key` matching `labels.json`. `waste_recovery_records`: `weight_kg > 0` + DB `CHECK (verified_by IS NULL OR evidence_storage_key IS NOT NULL)`. |
| **Resources (M3)** | `meters`, `resource_readings`, `resource_anomalies`, `resource_forecasts` | `meters(building_id, unit, reading_kind ['cumulative'\|'interval_delta'], is_active)`. `resource_readings(meter_id, recorded_at TIMESTAMPTZ, value NUMERIC(14,4), delta_value NUMERIC(14,4), source_type ['manual'\|'iot'\|'synthetic_demo'], is_meter_reset, idempotency_key, voided_at, replaces_reading_id)` with `UNIQUE(meter_id, recorded_at)`. UTC stored; daily/monthly bucketing in **`Africa/Nairobi`**. Reject decreasing cumulative readings unless `is_meter_reset=true`. Corrections use non-destructive void/replace + audit log. |
| **Carbon (M4)** | `emission_factors`, `carbon_calculations` | `emission_factors` is **append-only versioned** (`factor_version`, `source_citation`, `unit`, `value`). `carbon_calculations` snapshots **`factor_value_used`**, `factor_version`, `formula_version`, `assumptions_json`, and `scope` (`individual` \| `institutional`). |
| **Challenges (M5)** | `challenges`, `challenge_submissions`, `point_ledger`, `badges`, `user_badges`, `certificates` | `challenges.allowed_verifier_roles` restricts who can verify. Verification runs inside a transaction with **`SELECT ... FOR UPDATE`** on submission row. `point_ledger` enforces **`UNIQUE(source_type, source_id, user_id)`** to prevent double awards. |
| **Reporting (M6)** | `generated_reports` | `generated_by`, `period_start`, `period_end`, `filters_json`, `storage_key`. |

### Explicit State Machines
- **`challenge_submissions.verification_status`:** `self_reported` → `verified` \| `rejected` *(optional resubmission creates a new row referencing prior attempt; no silent overwrite).*
- **`resource_anomalies.anomaly_status`:** `open_investigation` → `confirmed_issue` \| `false_positive` \| `resolved`.

---

## 4. Universal Security, RBAC & File Handling Rules

1. **DB-Backed JWT Verification:** Keep JWT TTL short (`60m`); `get_current_user()` queries `users.role` and `users.is_active` from PostgreSQL on every request (prevents stale 8-hour revoked/demoted tokens).
2. **Universal No-Self-Verification:** `submission.user_id != current_user.id` is enforced for **ALL roles** (`student`, `educator`, `waste_staff`, `facilities_staff`, `admin`) — `403` on self-approval.
3. **Domain-Scoped Verification:** Only roles listed in `challenges.allowed_verifier_roles` (or audit-logged `admin` override) may verify a submission.
4. **Strict Owner Scoping (IDOR Prevention):** Personal list endpoints (`/waste/classifications`, `/carbon/history`, `/challenges/submissions/mine`, `/education/progress`) filter `WHERE user_id = current_user.id` unless caller holds explicit staff/admin scope.
5. **Private Storage & Upload Hardening:**
   - **Never** mount `LOCAL_STORAGE_PATH` via `StaticFiles`. Serve images/evidence/reports strictly via authenticated FastAPI endpoints with RBAC checks + `X-Content-Type-Options: nosniff` + `Content-Disposition: attachment` for reports.
   - Enforce `MAX_UPLOAD_SIZE_MB=5`, PIL `Image.MAX_IMAGE_PIXELS` cap, magic-byte MIME verification (`JPEG`/`PNG`/`WEBP`), `ImageOps.exif_transpose()` + strip EXIF/GPS metadata, store under random UUID keys.
6. **CSV Formula-Injection Protection:** Prefix any exported CSV cell starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with `'`.
7. **Rate Limiting:** Protect `/api/auth/login`, `/api/auth/register`, `/api/waste/classify`, `/api/education/assistant`, and `/api/reports/export`.

---

## 5. Runtime AI, CV & Forecasting Standards

- **Waste CV (`waste_cv.py`):**
  - Install **CPU-only PyTorch wheels** (`--index-url https://download.pytorch.org/whl/cpu`).
  - Use `weights=None` at inference (no hidden offline downloads!). Load `.pt` + `labels.json` + `preprocess_config.json` once in FastAPI **`lifespan`**.
  - Execute inference in **sync `def` route** (or `run_in_threadpool`) with `model.eval()` + `torch.inference_mode()`.
  - Apply temperature-scaled confidence calibration + **top-2 margin check** (`top1 - top2 < WASTE_REVIEW_MARGIN_THRESHOLD` → `needs_human_review = true`).
  - When model file is absent, `/api/health` reports `waste_model_status: "unavailable"` and `/api/waste/classify` returns **`503`** (never fake guesses!).
- **Resource Forecasting & Anomalies (`forecasting.py`):**
  - Tiered strictly by history length:
    - `< 14 days` → `status: "insufficient_history"`
    - `14–59 days` → **statistical anomaly detection only** (rolling IQR/MAD/z-score) + naive baseline
    - `>= 60 days` → **XGBoost (`.json`/`.ubj`, never `.pkl`)** with **temporal train/test split** (never random shuffle!) + SHAP attribution
  - All anomalies are marked `open_investigation` (indication for investigation, not proof of fault/leak).
- **Grounded Assistant (`grounded_ai.py`):**
  - Uses **PostgreSQL `tsvector` FTS** over `lessons WHERE is_approved = true` returning verified `lesson_id` citations.
  - When `LLM_PROVIDER=none`, returns deterministic extractive snippets from approved lessons. When an LLM is enabled, verify every cited `lesson_id` exists in the retrieved set (otherwise decline).

---

## 6. REST API Surface (v2.1 Contract — Frozen via `openapi.json`)

**Conventions:** `snake_case` JSON, cursor/page pagination (`page`, `page_size`, `total`), `Authorization: Bearer <jwt>` on protected routes.
**Standard Error Envelope:**
```json
{ "code": "FORBIDDEN", "message": "Students cannot verify submissions.", "detail": null, "request_id": "req_01j..." }
```

| Module | Endpoints | Allowed Roles |
|---|---|---|
| **Health** | `GET /api/health` | Public (`db`, `storage`, `waste_model_status`, `forecast_model_status`) |
| **Auth / Admin** | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me` | Public / All auth (`register` assigns `student` only) |
| **Admin / Org** | `GET/PATCH /api/admin/users/{id}`, `GET /api/admin/audit-logs`, `GET/POST/PATCH /api/org/{buildings\|departments}` | `admin` (org reads: staff/`management`) |
| **Education (M1)** | `GET /api/education/topics`, `GET /api/education/lessons/{id}`, `GET /api/education/assessments/{id}`, `POST /api/education/assessments/{id}/submit`, `GET /api/education/progress`, `GET /api/education/pathways`, `GET /api/education/recommendations`, `POST /api/education/assistant` | All auth (owner-scoped; student DTOs redact `is_correct`) |
| **Education Cohort** | `GET /api/education/cohort-progress`, `POST/PATCH /api/education/lessons` (approval flag) | Cohort: `educator`, `admin`; Content write/approve: `admin` |
| **Waste (M2)** | `POST /api/waste/classify`, `GET /api/waste/classifications`, `GET /api/waste/files/{id}` | All auth (owner-scoped for `student`; full for `waste_staff`/`admin`) |
| **Waste Rules** | `GET /api/waste/rules`, `POST/PATCH /api/waste/rules/{category_key}` | Read: all auth; Write: `admin` |
| **Waste Ops** | `GET/POST /api/waste/collections`, `GET/POST /api/waste/recovery` | `waste_staff`, `admin` (`management` read-only) |
| **Resources (M3)** | `GET/POST /api/resources/meters`, `GET/POST /api/resources/readings`, `POST /api/resources/readings/{id}/void`, `GET /api/resources/summary`, `GET /api/resources/anomalies`, `POST /api/resources/anomalies/{id}/investigate`, `GET /api/resources/forecast` | Write/investigate: `facilities_staff`, `admin`; Read: `facilities_staff`, `management`, `admin` |
| **Carbon (M4)** | `GET /api/carbon/factors`, `POST /api/carbon/factors` (new version), `POST /api/carbon/calculate`, `GET /api/carbon/history` | Factor write: `admin`; `individual` calc/history: owner-scoped all auth; `institutional` calc/history: `facilities_staff`, `management`, `admin` |
| **Challenges (M5)** | `GET /api/challenges`, `POST /api/challenges`, `POST /api/challenges/{id}/submit`, `GET /api/challenges/submissions/mine`, `GET /api/challenges/submissions?status=self_reported`, `POST /api/challenges/submissions/{id}/verify`, `GET /api/challenges/leaderboard`, `GET /api/challenges/badges` | Create: `admin`; Verify: `allowed_verifier_roles` (no self-verify!); Queue: verifier roles + `admin` |
| **Dashboard (M6)** | `GET /api/analytics/dashboard?include_synthetic=false` | `management`, `admin` *(NOT `educator` — use `/education/cohort-progress`!)* |
| **Reports (M6)** | `GET /api/reports`, `POST /api/reports/export`, `GET /api/reports/{id}/download` | `management`, `admin` |

### Standard Dashboard KPI Envelope (Honesty Rule)
```json
{
  "key": "verified_waste_recovery_kg",
  "value": null,
  "unit": "kg",
  "status": "no_verified_data",
  "data_source": "waste_recovery_records",
  "period": "2026-12-01 to 2026-12-31 (Africa/Nairobi)",
  "calculation_method": "SUM(weight_kg) WHERE evidence_storage_key IS NOT NULL AND verified_by IS NOT NULL",
  "contains_synthetic_data": false
}
```
When `DEMO_MODE=true` or `include_synthetic=true` surfaces simulated records, `contains_synthetic_data` is **`true`** and the React UI must display a prominent banner. Missing values (`null`) render explicit empty states — **never `0`**.
