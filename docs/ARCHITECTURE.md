# EcoLearn AI — System Architecture & API Contract (v2)

> **Architecture Style:** Three-tier **Modular Monolith** (not distributed microservices).  
> **Status:** Target design baseline — implementation starts in Sprint 0.

---

## 1. Three-Tier Architecture Diagram

```mermaid
flowchart TB
    subgraph Presentation["PRESENTATION LAYER — React + TypeScript (Vite)"]
        S_UI["Student Interface\n(Learn, Waste, Carbon, Challenges)"]
        ST_UI["Staff Interface\n(Educator, Waste Staff, Facilities)"]
        AD_UI["Admin & Management Dashboard\n(RBAC Admin, SDG KPIs, Reports)"]
    end

    subgraph App["APPLICATION & INTELLIGENCE LAYER — Python + FastAPI (Modular Monolith)"]
        AUTH["Auth, RBAC & Audit Logging"]
        M1["education"]
        M2["waste"]
        M3["resources"]
        M4["carbon"]
        M5["challenges"]
        M6["analytics / reporting"]
        SHARED["Shared Intelligence\nai_services · recommendations · grounded LLM"]
    end

    subgraph Data["DATA LAYER"]
        PG[("PostgreSQL\n(Users, Roles, Readings, Records,\nAssessments, Rules, Audit Logs)")]
        OBJ[("File / Object Storage\n(Waste Images, Evidence, Reports)\nLocal Disk or S3-compatible")]
        EVAL[("ML Artifacts & Held-Out Evals\n(ml/waste, ml/resources, ml/eval)")]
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

## 2. Target Monorepo Layout

```text
ECOLEARN-AI/
├── docker-compose.yml              # PostgreSQL + FastAPI + React (1-command parity & offline demo)
├── backend/
│   ├── alembic/                    # Database migrations
│   ├── app/
│   │   ├── main.py                 # FastAPI entrypoint, CORS, startup loader
│   │   ├── core/                   # config.py, database.py, security.py (JWT+RBAC), audit.py, storage.py
│   │   ├── modules/
│   │   │   ├── auth/               # Users, roles, login, profile
│   │   │   ├── education/          # Topics, lessons, quizzes, pre/post assessments, assistant
│   │   │   ├── waste/              # Image upload, CV inference, disposal rules, collection/recovery logs
│   │   │   ├── resources/          # Buildings, meters, manual readings, anomalies, forecasts
│   │   │   ├── carbon/             # Documented emission factors, formulas, history, institutional calc
│   │   │   ├── challenges/         # Campaigns, submissions (self-reported vs verified), points, badges
│   │   │   ├── analytics/          # Cross-module KPIs, SDG indicators, traceability metadata
│   │   │   └── reporting/          # Authorized CSV/PDF report export
│   │   └── services/
│   │       ├── waste_cv.py         # PyTorch MobileNetV3-Small inference + uncertainty flag
│   │       ├── forecasting.py      # Statistical / XGBoost + anomaly detection + SHAP
│   │       ├── recommendations.py  # Rule/score-based learning & conservation guidance
│   │       └── grounded_ai.py      # Grounded LLM wrapper (approved sources only; optional fallback)
│   ├── tests/                      # pytest: RBAC, validation, carbon formulas, API integration
│   ├── seed.py                     # Seed roles, sample buildings, emission factors, disposal rules
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── api/                    # Typed API client (shared contracts)
│   │   ├── auth/                   # Auth context & RBAC route guards
│   │   ├── components/             # Shared UI, TraceabilityBadge, EmptyDataState ("No data", not 0)
│   │   ├── features/
│   │   │   ├── education/
│   │   │   ├── waste/
│   │   │   ├── resources/
│   │   │   ├── carbon/
│   │   │   ├── challenges/
│   │   │   ├── dashboard/
│   │   │   └── admin/
│   │   └── App.tsx
│   ├── package.json
│   └── tsconfig.json
├── ml/
│   ├── waste/                      # Dataset prep, MobileNetV3 training, labels, held-out eval
│   ├── resources/                  # Synthetic demo generator, forecasting/anomaly trainer, SHAP
│   └── eval/                       # Committed JSON/CSV evaluation reports (P/R/F1, MAE/RMSE/R²)
├── docs/
│   ├── PRODUCT_SPEC.md
│   ├── MVP_PLAN.md
│   ├── ARCHITECTURE.md
│   ├── TEAM_WORKFLOW.md
│   └── EOI_DRAFT.md
├── .env.example
├── .gitignore
└── README.md
```

---

## 3. Core PostgreSQL Data Model (Summary)

| Domain | Tables | Key Traceability / Integrity Fields |
|---|---|---|
| **Identity & Audit** | `users`, `roles`, `institutions`, `buildings`, `departments`, `audit_logs` | `role`, `actor_user_id`, `action`, `entity_type`, `entity_id`, `before_json`, `after_json`, `created_at` |
| **Education (M1)** | `topics`, `lessons`, `learning_pathways`, `assessments`, `assessment_attempts` | `source_ref` (approved material citation), `is_approved`, `attempt_type` (`pre`/`post`/`quiz`) |
| **Waste (M2)** | `waste_disposal_rules`, `waste_classifications`, `waste_collections`, `waste_recovery_records` | `confidence`, `needs_human_review`, `image_storage_key`, `classification_vs_recovery` status, `evidence_storage_key`, `verified_by` |
| **Resources (M3)** | `meters`, `resource_readings`, `resource_anomalies`, `resource_forecasts` | `source_type` (`manual`/`iot`/`synthetic_demo`), `anomaly_status` (`open_investigation`/`resolved`), `min_history_met` |
| **Carbon (M4)** | `emission_factors`, `carbon_calculations` | `factor_version`, `source_citation`, `assumptions_json`, `formula_version`, `scope` (`individual`/`institutional`) |
| **Challenges (M5)** | `challenges`, `challenge_submissions`, `point_ledger`, `badges`, `user_badges`, `certificates` | `verification_status` (`self_reported`/`pending`/`verified`/`rejected`), `verified_by`, `evidence_key`, `rule_reason` |
| **Reporting (M6)** | `generated_reports` | `generated_by`, `period_start`, `period_end`, `filters_json`, `storage_key` |

---

## 4. Authenticated REST API Surface (v2 Contract)

All non-public endpoints require a valid **Bearer JWT** and enforce role permissions server-side.

| Module | Endpoint | Allowed Roles | Notes |
|---|---|---|---|
| **Health** | `GET /api/health` | Public | DB status, storage status, loaded model status |
| **Auth** | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me` | Public / Authenticated | Returns user + role claims (`student` default on self-signup) |
| **Education (M1)** | `GET /api/education/topics`, `GET /api/education/lessons/{id}` | All authenticated | Returns approved content + citations |
| **Education (M1)** | `POST /api/education/assessments/{id}/submit` | `student`, `educator`, `admin` | Grades, updates progress & returns pathway recommendations |
| **Education (M1)** | `POST /api/education/assistant` | All authenticated | Grounded RAG/context over **approved** lessons only; cites lesson IDs |
| **Waste (M2)** | `POST /api/waste/classify` | All authenticated | Image upload → CV class, confidence, `needs_human_review`, configurable disposal rule |
| **Waste (M2)** | `POST /api/waste/collections`, `POST /api/waste/recovery` | `waste_staff`, `admin` | Tracks actual collection & evidence-backed recovery (distinct from classification!) |
| **Waste (M2)** | `GET/PUT /api/waste/rules` | Read: all; Write: `admin` | Configurable bins, categories, collectors & local rules |
| **Resources (M3)** | `POST /api/resources/readings` | `facilities_staff`, `admin` | Manual meter reading (audit-logged; `source_type="manual"`) |
| **Resources (M3)** | `GET /api/resources/summary`, `GET /api/resources/forecast` | `facilities_staff`, `management`, `admin` | Forecast returns `status: "insufficient_history"` if data < threshold; anomalies flagged for investigation |
| **Resources (M3)** | `POST /api/resources/anomalies/{id}/investigate` | `facilities_staff`, `admin` | Record investigation outcome |
| **Carbon (M4)** | `GET /api/carbon/factors` | All authenticated | Versioned emission factors + sources |
| **Carbon (M4)** | `POST /api/carbon/calculate`, `GET /api/carbon/history` | All (`institutional` scope: `facilities_staff`/`management`/`admin`) | Deterministic formula only; returns `assumptions` & `factor_version` |
| **Challenges (M5)** | `GET /api/challenges`, `POST /api/challenges/{id}/submit` | All authenticated | Submission starts as `self_reported` (never self-verified!) |
| **Challenges (M5)** | `POST /api/challenges/submissions/{id}/verify` | `educator`, `waste_staff`, `facilities_staff`, `admin` | Transitions to `verified`/`rejected`, writes `point_ledger` & audit log |
| **Challenges (M5)** | `POST /api/challenges` | `admin` | Create/manage campaigns & transparent point rules |
| **Dashboard (M6)** | `GET /api/analytics/dashboard` | `educator`, `management`, `admin` | Returns KPIs with `{ value \| null, status, source, period, method }` — **never silent `0`!** |
| **Reports (M6)** | `POST /api/reports/export` | `management`, `admin` | Generates traceable CSV/PDF report stored via `storage.py` |
| **Admin** | `/api/admin/users`, `/api/admin/audit-logs` | `admin` | Role management & read-only audit trail |

---

## 5. Missing-Data Envelope Standard (Dashboard Honesty Rule)

Every dashboard metric object uses this consistent envelope:
```json
{
  "key": "verified_waste_recovery_kg",
  "value": null,
  "unit": "kg",
  "status": "no_verified_data",
  "data_source": "waste_recovery_records",
  "period": "2026-12-01 to 2026-12-31",
  "calculation_method": "SUM(weight_kg) WHERE evidence_storage_key IS NOT NULL AND verified_by IS NOT NULL"
}
```
The React frontend renders `status: "no_verified_data"` or `"insufficient_history"` clearly as an informative empty state — **never `0 kg`**.
