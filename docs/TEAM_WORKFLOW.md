# EcoLearn AI — Team of 3 Workflow & Engineering Quality Gates (v2)

**Repository:** `https://github.com/JB7-creator/ECOLEARN-AI`  
**Branch Protection Goal:** Keep `main` **always buildable, RBAC-safe, and demo-ready**.

---

## 1. Team Assignments (Fill In Names on Day 1)

| Lane | Assigned Member | Primary Ownership | Core Deliverables |
|---|---|---|---|
| **Member 1 — Frontend & UX Lead** | _TBD_ | `frontend/` | React + TypeScript + Vite app, role-aware Student/Staff/Admin/Management interfaces, Camera/Upload Waste UI, Dashboard charts with traceability & empty states, responsive/accessible polish, **Scientific Poster layout** |
| **Member 2 — AI / ML, CV & Intelligence Lead** | _TBD_ | `ml/`, `backend/app/services/` | Waste CV dataset + MobileNetV3-Small training & held-out `P/R/F1`, synthetic campus dataset + forecasting/anomaly detection + SHAP, deterministic carbon formula + cited emission factors, recommendations & grounded AI assistant |
| **Member 3 — Backend, Data, Security & EOI Lead** | _TBD_ | `backend/`, `docker-compose.yml`, `docs/` | FastAPI modular monolith, PostgreSQL + Alembic schema, JWT + 6-role RBAC, `audit_logs`, `storage.py`, pytest suite, Docker Compose offline demo kit, **Dec 30 EOI**, brochure/QR, 2-min demo video, SUS pilot & booth script |

---

## 2. Git & Branching Rules

1. **Never push untested or broken code directly to `main`.**
2. Short-lived feature branches with clear prefixes:
   - `feat/fe-<task>` (React + TS)
   - `feat/ml-<task>` (CV / Forecasting / XAI / Calc engine)
   - `feat/be-<task>` (FastAPI / PostgreSQL / RBAC / Storage)
   - `docs/<task>` / `fix/<task>` / `test/<task>`
3. Always pull latest `main` before branching.
4. Keep PRs small (merge every **1–2 days**); at least 1 teammate reviews against the **8 Quality Gates** below.
5. **Never commit** `.env`, secrets, JWT keys, raw image datasets, or uploaded runtime files (`storage/`).
6. Any API contract change updates `docs/ARCHITECTURE.md` **in the same PR**.

---

## 3. Daily Sync Rhythm (10 Minutes Max)

1. **Shipped since yesterday** (commit / PR link)
2. **Next 24 hours** (exact module/file)
3. **Blockers** (anything stuck > 60 minutes gets immediate pairing)

---

## 4. Mandatory 8 Engineering Quality Gates (Definition of Done)

A feature is **not accepted** simply because a screen renders. Check all 8 before merging to `main`:

1. [ ] **Expected behaviour implemented** per `docs/PRODUCT_SPEC.md`
2. [ ] **Inputs validated** (both frontend UX and backend Pydantic/schema checks)
3. [ ] **Failure scenarios handled** (API errors, missing files, low CV confidence, insufficient history, missing data)
4. [ ] **Permissions (RBAC) enforced server-side** (verify unauthorized roles get `403`, e.g., student cannot access admin, edit readings, or verify own submission)
5. [ ] **Relevant tests pass** (`pytest` for backend/RBAC/carbon formulas; frontend build/typecheck passes)
6. [ ] **API & PostgreSQL interactions work cleanly** (including audit log entry for institutional mutations)
7. [ ] **Interface is usable & accessible** (responsive at `1280px` & `390px`; clear empty states — never silent `0`)
8. [ ] **Documentation reflects implementation** (API contract, env vars, setup instructions)

### Additional AI Feature Gate
- [ ] **Held-out evaluation documented & committed** in `ml/eval/` (e.g., **Precision, Recall, F1-score, Confusion Matrix** for waste classification; **MAE, RMSE, R²** for forecasting).
- [ ] **Groundedness / honesty verified** (no LLM-invented emission factors; uncertainty & data-source labels visible in UI).

---

## 5. End-to-End Acceptance Journeys (Pre-Freeze QA Sign-Off)

Before tagging `v1.0-esd2027` on **9 Jan 2027**, the team must execute and pass all six connected journeys against a clean PostgreSQL database (**React UI → FastAPI → PostgreSQL → UI**):

- [ ] **Journey A (Learning):** `student` opens approved lesson → submits assessment → sees score & recommendation persisted.
- [ ] **Journey B (Waste):** User captures/uploads image → sees class, confidence, disposal rule → record visible in activity history (`classified ≠ recovered`).
- [ ] **Journey C (Resources):** `facilities_staff` logs water/electricity reading → trend updates → anomaly opens investigation alert (student blocked with `403`).
- [ ] **Journey D (Carbon):** User enters activity → sees formula-based `kg CO₂e`, factor version & assumptions, recommendations, and saved history.
- [ ] **Journey E (Participation):** `student` joins challenge & submits (`self_reported`, 0 verified points) → authorized staff verifies → points ledger & badge awarded.
- [ ] **Journey F (Decision-Making):** `management` opens dashboard → sees traceable KPIs across modules with missing data labeled clearly (never silent `0`) & exports report.

---

## 6. Key Governance Dates

- **20 Dec 2026:** Verify official ESD World Conference 2027 concept note & exhibition guidelines.
- **28 Dec 2026:** Internal + Supervisor EOI review.
- **30 Dec 2026:** **Submit Expression of Interest (EOI).**
- **09 Jan 2027:** **Strict Feature Freeze** — tag `v1.0-esd2027`. Bug fixes, offline packaging, print/video materials & rehearsals only after this date.
- **13–15 Jan 2027:** Exhibition & live demos in Nairobi.
