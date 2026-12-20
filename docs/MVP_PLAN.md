# EcoLearn AI — MVP Execution Plan & Approach (v2.1)

**Institution:** Mama Ngina University College (MNUC) — Department of Computing & Information Technology  
**Event:** Education for Sustainable Development (ESD) World Conference 2027, Nairobi (**13–15 January 2027**)  
**Plan Updated:** **19 December 2026** (Hardened after Pre-Sprint 0 Architecture & Ops Audit)  
**Team Size:** 3 Developers  
**Status:** **Implementation in progress — backend foundation and module tests, frontend shell, initial migration/seed, and ML training pipeline are present. Local backend unit tests and frontend production build pass; live PostgreSQL integration, module UI/API wiring, trained waste-model evaluation, and deployment remain open.**

> **Important Scope & Integrity Notice**  
> This plan is based on the Ministry of Education invitation letter and the team's Product Specification. Because the official conference concept note and exhibition guidelines are not attached, **eligibility requirements, submission rules, and exhibition rubrics must be verified before the 30 December 2026 EOI submission.** All system features and metrics below are **development targets**, not claims of completed or validated capabilities.

---

## 1. Team Lead's Approach (Shipping Cleanly in 25 Days Without Rework)

1. **Contract-Freeze First (Before Parallel Coding):**
   - **PR #1:** `docker-compose.yml` (PostgreSQL w/ healthcheck, CPU-only Python 3.12 FastAPI, React/Vite), `core/` primitives (`config.py` fail-fast secrets, DB-checked JWT + 6-role RBAC, immutable same-tx `audit_logs`, private `storage.py`).
   - **PR #2:** Single Alembic migration (hardened schema: cumulative/interval `meters` + `resource_readings`, M1 child tables, decoupled waste item vs bulk weight tables, append-only `emission_factors`, `FOR UPDATE` + `UNIQUE` point ledger) + idempotent `seed.py` + Postgres `pytest` fixture.
   - **PR #3:** Stubbed FastAPI routers with real Pydantic v2 DTOs → export `openapi.json` → auto-generate `frontend/src/api/schema.d.ts` + GitHub Actions CI (`pytest` + `tsc --noEmit` + `vite build`).
2. **Enforce Honesty & Security Rules in Code (Not Afterthoughts):**
   - Universal **no-self-verify** (`submission.user_id != current_user.id`) + domain `allowed_verifier_roles`.
   - Separate `/api/education/cohort-progress` (`educator`) from `/api/analytics/dashboard` (`management`/`admin`).
   - Strict owner scoping on personal reads (`WHERE user_id = current_user.id`).
   - Private file serving (never mount `storage/` publicly) + upload cap/EXIF strip + CSV formula escaping.
   - Honest tiered forecasting (`<14d` `insufficient_history`; `14–59d` statistical anomaly only; `≥60d` temporal XGBoost `.json`/`.ubj` + SHAP).
   - Dashboard KPI envelope includes `contains_synthetic_data` and never coerces `null` to `0`.
3. **Offline-Safe Exhibition Resilience:**
   - **CPU-only PyTorch wheels**, `weights=None` at inference, `labels.json` + `preprocess_config.json` committed, sync `def` CV route, **both** `getUserMedia()` webcam **and** `<input type="file" capture="environment">` (works on HTTP LAN mobile!), zero external CDN fonts/assets.

---

## 2. Rebalanced Team of 3 Ownership (No Single Point of Failure)

| Member | Lane | Primary Ownership |
|---|---|---|
| **Member 1** | **Frontend & UX Lead** (`frontend/`) | React + TypeScript + Vite app consuming `schema.d.ts`, role-aware views (`student`, `educator`, `waste_staff`, `facilities_staff`, `admin`, `management`), `TraceabilityBadge` + `EmptyDataState`, Camera/Capture UI, Dashboard charts + synthetic banner, **Scientific Poster layout** |
| **Member 2** | **AI / ML, CV & Carbon Module Lead** (`ml/`, `backend/app/services/`, `backend/app/modules/carbon/`) | MobileNetV3-Small waste classifier (`labels.json`, `preprocess_config.json`, calibration, margin check, held-out `P/R/F1` + ECE), tiered anomaly/forecast (`.json`/`.ubj` + temporal split + SHAP), **`carbon/` FastAPI module + deterministic `formulas.py` + cited factors + tests**, recommendations, grounded `tsvector` assistant |
| **Member 3** | **Backend Core, Data, Security & EOI Lead** (`backend/app/core/`, remaining `backend/app/modules/`, `docker-compose.yml`, `docs/`) | PostgreSQL + Alembic (**single migration owner**), JWT + 6-role RBAC, immutable `audit_logs`, private `storage.py`, `auth`/`education`/`waste`/`resources`/`challenges`/`analytics`/`reporting`, negative RBAC `pytest` matrix, Docker Compose / offline booth kit, **Dec 30 EOI**, brochure/QR, 2-min demo video, SUS pilot & booth script |

---

## 3. Master Calendar (19 Dec 2026 → 15 Jan 2027) — Holiday-Aware

### Phase A — Sprint to Expression of Interest (19 Dec – 30 Dec)

| Dates | Days | Focus | Key Deliverables | Exit Gate |
|---|---|---|---|---|
| **19–20 Dec** | 1–2 | **Sprint 0: Verify & Contract Freeze** | Assign names/handles; verify official conference concept note & guidelines; PR #1–#3 (`docker-compose.yml`, Alembic, RBAC, DTOs, `openapi.json` → `schema.d.ts`, CI); check `shap` wheel build on CPU | CI green; all 3 run `/api/health` locally |
| **21–24 Dec** | 3–6 | **Sprint 1: Core Vertical Slices** | **M1:** Student UI (`M1`, `M2` w/ `capture="environment"`, `M4`, `M5`)<br>**M2:** `carbon/` module + deterministic formulas + MobileNetV3 v1<br>**M3:** `auth`, `education`, `waste` (rules + ops), `challenges` (no self-verify) + seed | Journeys A, B, D work end-to-end on Postgres |
| **25–26 Dec** | 7–8 | **Holiday Buffer + Dec 26 Cut-Line** | Reduced pace planned (Dec 25–26). Evaluate progress against Cut-Line below before Sprint 2! | Red items cleanly deferred (no panic coding) |
| **27–28 Dec** | 9–10 | **Sprint 2: Staff, M3, M6 & EOI Capture** | **M1:** `educator`, `waste_staff`, `facilities_staff`, `management` dashboards<br>**M2:** Held-out `P/R/F1`, anomaly eval, `tsvector` assistant<br>**M3:** `resources` (cumulative/interval), `analytics`, CSV `reporting`, RBAC tests + **prototype screenshots** | All 6 modules connected; supervisor EOI review |
| **29 Dec** | 11 | **EOI Finalization** | Address supervisor edits; verify no planned capability is overstated; finalize submission format | EOI sign-off complete |
| **30 Dec** | **12** | **GATE 1: SUBMIT EOI** | Submit Expression of Interest & archive receipt | **EOI Submitted** |

### Explicit Dec 26 Cut-Line (If Behind Schedule — Defer Gracefully, Never Fake)
- **PDF report export** → Ship **CSV export** (formula-injection escaped) + browser print stylesheet.
- **Printable certificates** → Ship **digital badges & verified point ledger**.
- **Live XGBoost forecast** → Ship **statistical anomaly detection (`14–59d` tier)** + honest `insufficient_history` UI while continuing temporal XGBoost eval in Sprint 3.
- **External LLM API** → Ship **PostgreSQL `tsvector` extractive grounded assistant** citing approved `lesson_id`s.

### Phase B — Hardening, Quality Gates & Exhibition Prep (31 Dec – 15 Jan)

| Dates | Days | Focus | Key Deliverables | Exit Gate |
|---|---|---|---|---|
| **31 Dec – 4 Jan** | 13–17 | **Sprint 3: Polish, Accessibility & Field CV** | Test/refine waste classifier with real indoor Kenyan bottle/can/paper/e-waste photos; polish low-confidence `needs_human_review` UX; accessible responsive pass (`1280px` & `390px`); complete Admin CRUD | Usable on desktop, tablet & phone |
| **5–7 Jan** | 18–20 | **Sprint 4: 8 Quality Gates & Peer SUS Pilot** | Full negative RBAC `pytest` matrix on Postgres; validate missing-data UI (never `0`); run **SUS usability pilot** (5–10 peers — verify ethics/consent rules first!); fix bugs | All 8 gates + AI eval JSONs verified |
| **8–9 Jan** | 21–22 | **FEATURE FREEZE & Dual Deploy** | **No new features after 9 Jan.** Verify cloud preview **and** offline Docker Compose setup on primary + backup laptops (zero external CDNs); generate QR codes | Release tagged `v1.0-esd2027` |
| **10–12 Jan** | 23–25 | **Sprint 5: Materials & Rehearsal** | Finalize all 7 exhibition materials; pack physical waste props; run 3 timed rehearsals (3-min & 5-min scripts) | Smooth live demo under 3 minutes |
| **13–15 Jan** | **26–28** | **GATE 2: NAIROBI EXHIBITION** | Live booth demos, optional anonymized delegate feedback, multidisciplinary networking | Successful showcase & learnings |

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
| Official conference guidelines not yet verified | High | Verify on **Dec 20** before finalizing EOI formatting/claims. |
| Docker / PostgreSQL not yet installed on local dev PC | High | Install **Docker Desktop** (or Postgres 16+) before Sprint 0 coding so CI & local parity match from Day 1. |
| Dec 25–26 holiday compression | High | Rebalanced Member 2/3 ownership + explicit **Dec 26 Cut-Line**. |
| Venue Wi-Fi fails in Nairobi | High | Run entire Docker Compose stack offline locally with CPU-only PyTorch, `weights=None`, and zero external CDNs. |
| Mobile camera blocked on HTTP LAN IP | High | Always provide `<input type="file" accept="image/*" capture="environment">` alongside `getUserMedia()`. |
| Uncalibrated CV false positives in booth lighting | High | Temperature scaling + top-2 margin check → `needs_human_review`, plus clean physical props. |
| Overstating unverified data or outcomes | High | `source_type` tags (`manual` / `synthetic_demo`), `contains_synthetic_data` banner, `self_reported` vs `verified`, `classified` vs `recovered`, `null` envelopes (never silent `0`). |
