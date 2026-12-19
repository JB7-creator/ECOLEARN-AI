# EcoLearn AI — Team of 3 Workflow & Engineering Quality Gates (v2.1)

**Repository:** `https://github.com/JB7-creator/ECOLEARN-AI`  
**Branch Protection Goal:** Keep `main` **always buildable, RBAC-safe, CI-green, and demo-ready**.

---

## 1. Team Assignments (Fill In Names & GitHub Handles on Day 1)

| Lane | Member / Handle | Primary Ownership | Core Deliverables |
|---|---|---|---|
| **Member 1 — Frontend & UX Lead** | _TBD_ | `frontend/` | React + TS + Vite app consuming `schema.d.ts`, separate role views (`student`, `educator`, `waste_staff`, `facilities_staff`, `admin`, `management`), Camera + `<input capture="environment">` UI, Dashboard charts + `contains_synthetic_data` banner, empty states (never silent `0`), **Scientific Poster layout** |
| **Member 2 — AI / ML, CV & Carbon Lead** | _TBD_ | `ml/`, `backend/app/services/`, `backend/app/modules/carbon/` | Waste CV dataset + CPU `MobileNetV3-Small` training/calibration (`labels.json`, `preprocess_config.json`, `P/R/F1`, ECE), synthetic campus dataset + tiered anomaly/forecast (`.json`/`.ubj`, temporal split) + SHAP, **`carbon/` module + deterministic `formulas.py` + cited emission factors + tests**, recommendations, grounded `tsvector` assistant |
| **Member 3 — Backend Core, Data, Security & EOI Lead** | _TBD_ | `backend/app/core/`, remaining `backend/app/modules/`, `backend/alembic/`, `docker-compose.yml`, `docs/` | PostgreSQL + Alembic (**single migration owner**), JWT + DB-checked 6-role RBAC, immutable same-tx `audit_logs`, private `storage.py`, `auth`/`education`/`waste`/`resources`/`challenges`/`analytics`/`reporting`, negative RBAC `pytest` matrix, Docker Compose offline kit, **Dec 30 EOI**, brochure/QR, 2-min video, SUS pilot & booth script |

---

## 2. Parallel Collaboration Rules (Prevent Conflicts & Broken Migrations)

1. **Single Alembic Migration Owner:** Only **Member 3** creates/edits files under `backend/alembic/versions/` to prevent multi-head migration conflicts. Other lanes submit schema requests inside PR descriptions.
2. **Contract-First Shared Files:** `backend/app/core/config.py`, `backend/requirements.txt`, and `docs/ARCHITECTURE.md` changes require a quick mention to both teammates and PR review.
3. **OpenAPI Drift Prevention:** After changing any FastAPI Pydantic DTO or route, regenerate `openapi.json` and `frontend/src/api/schema.d.ts` (`npx openapi-typescript`). CI fails if they drift.
4. **Heavy ML Isolation:** Keep `torch` **CPU-only** in `requirements.txt` (`--index-url https://download.pytorch.org/whl/cpu`); never commit `*.pt`, `*.pth`, `*.pkl`, `*.ubj`, or raw datasets (`ml/data/raw/`). Commit lightweight `labels.json`, `preprocess_config.json`, and `ml/eval/*.json`.
5. **Git & Branching:** Short-lived branches (`feat/fe-*`, `feat/ml-*`, `feat/be-*`, `docs/*`, `fix/*`, `test/*`). Never push broken code to `main`. Never commit `.env`, `*.pem`, `*.key`, `secrets/`, or `storage/`.

---

## 3. Standard Check Commands (Windows Note: Use `python`, Not `python3`)

*(Will become active once Sprint 0 scaffolds `backend/` & `frontend/`.)*
```bash
# Backend checks (run against PostgreSQL via Docker Compose or local PG)
python -m pytest backend/tests/
python -m alembic -c backend/alembic.ini upgrade head

# Frontend checks
cd frontend && npx tsc --noEmit && npm run build

# Full local stack (offline-safe parity)
docker compose up --build
```

---

## 4. Daily Sync Rhythm (10 Minutes Max)

1. **Shipped since yesterday** (commit / PR link)
2. **Next 24 hours** (exact module/file)
3. **Blockers** (anything stuck > 60 minutes gets immediate pairing)

---

## 5. Mandatory 8 Engineering Quality Gates (Definition of Done)

A feature is **not accepted** simply because a screen renders. Check all 8 before merging to `main`:

1. [ ] **Expected behaviour implemented** per `docs/PRODUCT_SPEC.md`
2. [ ] **Inputs validated** (frontend UX + backend Pydantic/size/MIME checks)
3. [ ] **Failure scenarios handled** (API errors, `503` when CV unavailable, low CV confidence, `insufficient_history`, missing data)
4. [ ] **Permissions (RBAC) enforced server-side** (negative `pytest` confirms `403` — no self-verification for ANY role, no cross-domain verify, owner scoping on personal reads)
5. [ ] **Relevant tests & CI pass** (`pytest` on PostgreSQL, `tsc --noEmit`, `vite build`, OpenAPI sync)
6. [ ] **API & PostgreSQL interactions work cleanly** (same-transaction `audit_logs`, `FOR UPDATE` + `UNIQUE` ledger lock where applicable)
7. [ ] **Interface is usable & accessible** (responsive at `1280px` & `390px`; clear empty states — never silent `0`; prominent synthetic-data banner when applicable)
8. [ ] **Documentation reflects implementation** (API contract, env vars, setup instructions)

### Additional AI & Analytics Evaluation Gate
- [ ] **Waste CV:** Held-out **Precision, Recall, F1-score, Confusion Matrix**, confidence calibration/ECE, and top-2 margin threshold committed in `ml/eval/`.
- [ ] **Resource Anomalies & Forecasting:** Held-out **anomaly detection metrics** (precision/recall/F1 on labeled spikes for `14–59d` tier) and temporal-split **MAE, RMSE, R²** (for `≥60d` XGBoost tier) committed in `ml/eval/`.
- [ ] **Carbon Calculator:** Deterministic unit tests verifying every formula against cited `emission_factors` versions (zero LLM math).
- [ ] **Grounded AI Assistant:** Retrieval/citation faithfulness check confirming 100% of cited `lesson_id`s exist in approved lessons (or declines cleanly when ungrounded).

---

## 6. End-to-End Acceptance Journeys (Pre-Freeze QA Sign-Off)

Before tagging `v1.0-esd2027` on **9 Jan 2027**, execute and pass all six journeys against clean **PostgreSQL** (with named verifier):

- [ ] **Journey A (Learning + Educator View):** `student` opens approved lesson → submits assessment → sees score & recommendation persisted; `educator` views cohort progress via `/api/education/cohort-progress` (blocked from full `/api/analytics/dashboard` with `403`).
- [ ] **Journey B (Waste Classification + Staff Recovery):** User captures/uploads image → sees class, confidence, human-review flag (if uncertain), disposal rule → item appears in owner-scoped history; `waste_staff` separately logs collection & **evidence-backed** recovery (`classified ≠ recovered`).
- [ ] **Journey C (Resources):** `facilities_staff` logs cumulative/interval water or electricity reading → trend updates (`Africa/Nairobi` buckets) → anomaly opens `open_investigation` alert (`student` blocked with `403`; bad reading corrected via void/replace + audit log).
- [ ] **Journey D (Carbon):** User enters activity → sees formula-based `kg CO₂e`, factor version, assumptions, recommendations, and saved owner-scoped history.
- [ ] **Journey E (Participation + No Self-Verify):** `student` submits challenge (`self_reported`, 0 points) → verifier attempts self-verify (`403`) → authorized domain verifier approves → single `point_ledger` entry + badge awarded (double-submit guarded).
- [ ] **Journey F (Decision-Making):** `management` opens `/api/analytics/dashboard` → sees traceable KPIs across modules with missing data labeled clearly (never silent `0`), `contains_synthetic_data` flagged prominently, and exports formula-safe CSV report.

---

## 7. Key Governance Dates

- **20 Dec 2026:** Verify official ESD World Conference 2027 concept note & exhibition guidelines.
- **26 Dec 2026:** Cut-Line checkpoint (defer non-core stretch items cleanly if behind).
- **28 Dec 2026:** Internal + Supervisor EOI review.
- **30 Dec 2026:** **Submit Expression of Interest (EOI).**
- **09 Jan 2027:** **Strict Feature Freeze** — tag `v1.0-esd2027`.
- **13–15 Jan 2027:** Exhibition & live demos in Nairobi.
