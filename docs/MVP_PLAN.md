# EcoLearn AI — Signed MVP Execution Plan & Approach (v2)

**Institution:** Mama Ngina University College (MNUC) — Department of Computing & Information Technology  
**Event:** Education for Sustainable Development (ESD) World Conference 2027, Nairobi (**13–15 January 2027**)  
**Plan Updated:** **19 December 2026** (Realigned to `docs/PRODUCT_SPEC.md`)  
**Team Size:** 3 Developers  
**Status:** **Signed Baseline Plan — Implementation Not Yet Started**

> **Important Scope & Integrity Notice**  
> This plan is based on the Ministry of Education invitation letter and the team's Product Specification. Because the official conference concept note and exhibition guidelines are not attached, **eligibility requirements, submission rules, and exhibition rubrics must be verified before the 30 December 2026 EOI submission.** All system features and metrics below are **development targets**, not claims of completed or validated capabilities.

---

## 1. Team Lead's Recommended Approach for Shipping This Spec in 25 Days

Your Product Specification is strong, realistic, and academically rigorous — especially its **right-tool-for-the-job AI rules**, **RBAC**, **auditability**, and **no-silent-zeroes honesty standards**. With a **team of 3** hitting **Dec 30 (EOI)** and **Jan 13–15 (Nairobi)**, here is how we execute it cleanly **without over-engineering or cutting corners on integrity**:

### 1. Build a True Modular Monolith (`React + TS` + `FastAPI` + `PostgreSQL`)
- **Single FastAPI codebase** organized by module folders (`auth`, `education`, `waste`, `resources`, `carbon`, `challenges`, `analytics`, `reporting`). Zero microservices overhead.
- **Single React + TypeScript + Vite + Tailwind app** with clean RBAC route guards presenting tailored workspaces for **Student, Staff (Educator / Waste / Facilities), Admin, and Management**.
- **PostgreSQL** via SQLAlchemy 2.0 + Alembic migrations, plus a clean `storage.py` abstraction (local disk for MVP/offline demos, S3-compatible interface ready for production).
- **Docker Compose** (`postgres` + `backend` + `frontend`) so all 3 teammates and the conference booth laptop run **identical environments** with one command.

### 2. Enforce Domain Integrity Rules in Code From Day 1 (Not as an Afterthought)
- **RBAC + Audit Log Middleware:** Built in Sprint 0 before module features, so every protected route and institutional mutation is safe by default.
- **Waste (`M2`):** Separate `waste_classifications` (AI guess + confidence + `needs_human_review`) from `waste_collections` / `waste_recovery_records` (staff-entered + evidence file).
- **Resources (`M3`):** Mark every reading with `source_type` (`manual` / `iot` / `synthetic_demo`). Flag anomalies strictly as **`open_investigation`**. Return **`insufficient_history`** if data < minimum window.
- **Carbon (`M4`):** Pure Python **deterministic formula module** reading versioned rows from `emission_factors` table, returning explicit `assumptions`. Zero LLM arithmetic.
- **Challenges (`M5`):** Every submission starts as `self_reported`; points/certificates for verified activities only trigger when an authorized role calls `/verify`.
- **Dashboard (`M6`):** Every KPI returns `{ value | null, status, data_source, period, calculation_method }`. Frontend **never** coerces `null` to `0`.
- **Grounded Assistant (`M1`):** Retrieves snippets only from **approved DB lessons** and cites lesson titles; declines unsupported claims cleanly.

### 3. Dual-Readiness for EOI (Dec 30) & Nairobi Booth (Jan 13–15)
- **By Dec 28 (EOI Gate):** Core RBAC + Postgres + **working end-to-end thin slices** of all 6 modules running locally, real initial MobileNetV3 evaluation run, real screenshots clearly captioned *Development Prototype*.
- **By Jan 9 (Feature Freeze):** All 8 quality gates passing across the 6 modules, held-out CV & forecasting eval tables saved in `ml/eval/`, peer **SUS usability pilot** complete, cloud preview + **100% offline Docker laptop backup** tested.

---

## 2. Team of 3 — Non-Overlapping Ownership Lanes

| Member | Lane | Primary Scope |
|---|---|---|
| **Member 1** | **Frontend & UX Lead** (`frontend/`) | React + TypeScript + Vite setup, auth/RBAC route guards, shared `TraceabilityBadge` & `EmptyDataState` components, all role workspaces (Student, Educator/Waste/Facilities Staff, Admin, Management), Camera capture UI, Dashboard charts & export triggers, **Scientific Poster** |
| **Member 2** | **AI / ML, CV & Intelligence Lead** (`ml/`, `backend/app/services/`) | Waste image dataset prep + **MobileNetV3-Small** training & held-out `P/R/F1` + confusion matrix; labeled synthetic campus dataset + **XGBoost/statistical** forecast, anomaly detector & **SHAP**; deterministic carbon factor table & formula engine; recommendation logic; grounded AI assistant (no invented facts) |
| **Member 3** | **Backend, Data, Security & EOI Lead** (`backend/`, `docker-compose.yml`, `docs/`) | PostgreSQL + Alembic schema, JWT + 6-role RBAC, `audit_logs`, `storage.py`, all 6 module FastAPI routers + pytest suite, Docker Compose / offline booth setup, **Dec 30 EOI**, brochure/QR, 2-min demo video, SUS pilot & booth script |

---

## 3. Master Calendar (19 Dec 2026 → 15 Jan 2027)

### Phase A — Sprint to Expression of Interest (19 Dec – 30 Dec)

| Dates | Days | Sprint / Focus | Member 1 (React/TS) | Member 2 (ML / AI / Calc) | Member 3 (FastAPI / PG / EOI) | Exit Gate |
|---|---|---|---|---|---|---|
| **19–20 Dec** | 1–2 | **Sprint 0: Foundation & Guidelines Check** | Vite + React + TS + Tailwind shell, login & RBAC guard scaffold | Waste dataset prep, emission factor research (with citations!), synthetic meter script | `docker-compose.yml`, PostgreSQL + Alembic, JWT + 6-role RBAC, `audit_logs`, `storage.py`, verify conference guidelines | All 3 boot stack locally; `/api/health` green |
| **21–24 Dec** | 3–6 | **Sprint 1: Core Vertical Slices** | Student UI (`M1` learn/quiz, `M2` camera/upload, `M4` carbon, `M5` challenges) | Train MobileNetV3 v1; implement deterministic carbon formula & anomaly detector | Routers for `auth`, `education`, `waste` (incl. configurable rules), `carbon`, `challenges` (self-report vs verify) + seed data | Student flow works end-to-end against real Postgres |
| **25–27 Dec** | 7–9 | **Sprint 2: Staff, Admin, M3 & M6** | Staff UI (`waste_staff` recovery, `facilities_staff` readings/alerts) + Management Dashboard (`M6`) | Export held-out `P/R/F1` & `MAE/RMSE/R²` + SHAP JSON; grounded assistant service | `resources`, `analytics` (traceability envelope, no silent 0s), `reporting` export, pytest RBAC tests | All 6 modules connected & role-enforced |
| **28–29 Dec** | 10–11 | **EOI Review & Prototype Capture** | Capture real UI screenshots (labeled *Development Prototype*) | Verify all metrics/citations are strictly reproducible & honest | Finalize `EOI_DRAFT.md` with supervisor review & official guideline check | Supervisor approves EOI package |
| **30 Dec** | **12** | **GATE 1: SUBMIT EOI** | Standby for visual fixes | Verify technical accuracy | **Submit Expression of Interest** & archive confirmation | **EOI Submitted** |

### Phase B — Hardening, Quality Gates & Exhibition Prep (31 Dec – 15 Jan)

| Dates | Days | Focus | Key Deliverables | Exit Gate |
|---|---|---|---|---|
| **31 Dec – 4 Jan** | 13–17 | **Sprint 3: Polish, Accessibility & Field CV** | Test/refine waste classifier with real indoor Kenyan bottle/can/paper/e-waste photos; polish low-confidence `needs_human_review` UX; accessible responsive pass (`1280px` & `390px`); complete Admin CRUD screens | Usable across laptops, tablets & phones |
| **5–7 Jan** | 18–20 | **Sprint 4: 8 Quality Gates & Peer SUS Pilot** | Complete full pytest + RBAC negative tests (verify student **cannot** call admin/verify/reading APIs); validate missing-data UI (never `0`); run **SUS usability pilot** (5–10 peers); fix bugs | All 8 gates + AI eval JSONs verified |
| **8–9 Jan** | 21–22 | **FEATURE FREEZE & Dual Deploy** | **No new features after 9 Jan.** Verify cloud demo URL **and** offline Docker Compose setup on primary + backup laptops; generate QR codes | Feature-frozen release tagged `v1.0-esd2027` |
| **10–12 Jan** | 23–25 | **Sprint 5: Materials & Rehearsal** | Finalize all 7 exhibition materials below; pack physical waste props; run 3 timed rehearsals (3-min & 5-min scripts, including RBAC & honesty highlights) | Smooth live demo under 3 minutes |
| **13–15 Jan** | **26–28** | **GATE 2: NAIROBI EXHIBITION** | Live demos, optional anonymized delegate SUS & pre/post feedback, multidisciplinary networking | Successful showcase & documented feedback |

---

## 4. Required Exhibition Materials Tracker (7 Deliverables)

| # | Material | Owner | Target Date | Status |
|---|---|---|---|---|
| 1 | Functional web-based prototype (React+TS / FastAPI / PostgreSQL) | All | 9 Jan 2027 | Planned |
| 2 | Scientific project poster | M1 (layout) + M2 (metrics/plots) | 10 Jan 2027 | Planned |
| 3 | Live AI waste classification demonstration (+ physical props) | M2 + M1 | 5 Jan 2027 | Planned |
| 4 | Interactive sustainability dashboard (traceable KPIs, no silent 0s) | M1 + M3 | 5 Jan 2027 | Planned |
| 5 | Two-minute innovation demonstration video (1080p MP4) | M3 + M1 | 11 Jan 2027 | Planned |
| 6 | Project brochure with QR code | M3 | 10 Jan 2027 | Planned |
| 7 | Preliminary technical and evaluation report (PDF) | M2 + M3 | 11 Jan 2027 | Planned |

---

## 5. Key Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Official conference guidelines not yet verified | High | Verify on **Day 1–2 (Dec 20)** before locking final EOI formatting/claims. |
| Scope too big for 3 devs in 25 days | High | Keep **modular monolith**, clean RBAC tables, and pragmatic UI (shadcn/Tailwind). Defer real IoT hardware, Moodle LTI, and multi-tenant billing to Phase 2. |
| Venue Wi-Fi fails in Nairobi | High | Run entire Docker Compose stack (PostgreSQL + FastAPI + React + weights) **locally offline** on primary & backup laptops. |
| Poor booth lighting confuses waste CV | High | Support **both camera & upload**, flag low confidence as **`needs_human_review`**, and pack clean physical props. |
| LLM hallucination on facts or emissions | High | **Deterministic formulas** for carbon; **approved lesson context only** for assistant; explicit fallback/decline when source is missing. |
| Overstating unverified data or outcomes | High | Explicit `source_type` tags (`manual` / `synthetic_demo`), `self_reported` vs `verified`, `classified` vs `recovered`, and `null` envelopes (never silent `0`). |
