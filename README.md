# EcoLearn AI

> **An Artificial Intelligence-Powered Education and Decision Support Platform for Sustainable Development**  
> **Repository:** `https://github.com/JB7-creator/ECOLEARN-AI`  
> **Mama Ngina University College (MNUC)** | Department of Computing and Information Technology  
> **Target Event:** Education for Sustainable Development (ESD) World Conference 2027 — Nairobi, **13–15 January 2027**  
> **Expression of Interest (EOI) Deadline:** **30 December 2026**

> [!IMPORTANT]
> **Project Status & Verification Notice**  
> The repository now includes a working application foundation: FastAPI backend modules and tests, a React/Vite frontend, database migration/seed code, and a waste-classification training pipeline. Local verification: backend unit suite **33/33 passed** and frontend production build passed. **Live PostgreSQL integration, frontend-to-module API integration, trained/evaluated waste-model weights, and deployment are not yet verified or complete**; this is an MVP in active development, not a production-ready system. Because the official conference concept note and exhibition guidelines were not attached to the initial invitation letter, **eligibility, formatting, and exhibition criteria still need verification before the 30 December 2026 EOI submission.**

---

## Core Architecture (Three-Tier Modular Monolith)

| Tier | Technology | Purpose |
|---|---|---|
| **Presentation Layer** | **React + TypeScript (Vite + Tailwind + Recharts)** | Role-aware web/mobile-friendly UI for `student`, `educator`, `waste_staff`, `facilities_staff`, `admin`, and `management` |
| **Application & Intelligence Layer** | **Python + FastAPI** *(modular monolith)* | Modules in `backend/app/modules/` (`auth`, `education`, `waste`, `resources`, `carbon`, `challenges`, `analytics`, `reporting`) + shared intelligence in `backend/app/services/` (`waste_cv.py`, `forecasting.py`, `recommendations.py`, `grounded_ai.py`) |
| **Data Layer** | **PostgreSQL + File/Object Storage** | Centralized relational DB (SQLAlchemy 2.0 + Alembic, `psycopg` v3) + private storage abstraction (local disk / S3-compatible) for waste images, evidence & reports |

---

## Non-Negotiable Product Principles

1. **One Connected Platform:** All six modules share auth, data, recommendations, and reporting — not six disconnected apps.
2. **Right Tool for the Job:** Computer vision for waste images, statistical/ML for anomalies & forecasting (tiered by data history), **deterministic documented formulas** for carbon emissions, and **grounded retrieval/LLM** only for explanations and narrative summaries.
3. **Strict RBAC (6 Roles) & Zero Self-Approval:** `student`, `educator`, `waste_staff`, `facilities_staff`, `admin`, `management` — enforced **server-side** with PostgreSQL role/active checks on every request. **No role** may verify its own challenge submission.
4. **Honest Measurement & Traceability:**
   - Waste: **classified as recyclable** ≠ **actually recycled/recovered** without evidence.
   - Resources: **anomaly** = **indicator for investigation**, not automatic proof of a leak/fault.
   - Challenges: **self-reported** ≠ **verified** participation.
   - Dashboard: every KPI carries a **data source, period, calculation method, and `contains_synthetic_data` flag**; missing data **never** displays silently as `0`.

---

## Prerequisites & Local Dev Notes (Windows / Linux / macOS)

- **Python `3.11` or `3.12`** (on Windows use `python` — `python3` may resolve to the Microsoft Store stub). Install **CPU-only PyTorch wheels** (`--index-url https://download.pytorch.org/whl/cpu`) to avoid multi-GB CUDA bloat.
- **Node.js `20+` & `npm`** for the React + TypeScript frontend.
- **Docker Desktop** *(recommended)* or local **PostgreSQL 16+** (required for `CITEXT`, `FOR UPDATE`, `tsvector`, and `CHECK` constraint parity).
- **Mobile Camera Note:** Mobile browsers block `navigator.mediaDevices.getUserMedia()` on non-HTTPS LAN IPs — the waste scanner must always include `<input type="file" accept="image/*" capture="environment">` alongside webcam capture.

---

## Key Deadlines

| Milestone | Target Date | Status |
|---|---|---|
| **Day 0 — Baseline Docs & Architecture Audit** | 19 December 2026 | Ready for Team Assignment |
| **Gate 1 — Expression of Interest (EOI) Submission** | **30 December 2026** | In Progress |
| **Feature Freeze & Quality Gate Audit** | 9 January 2027 | Planned |
| **Gate 2 — ESD World Conference Exhibition (Nairobi)** | **13–15 January 2027** | Planned |

---

## Team of 3 — Rebalanced Ownership Lanes

| Role | Lane | Primary Ownership |
|---|---|---|
| **Member 1** | Frontend & UX Lead (`frontend/`) | React + TypeScript app, role-aware views (`student`, `educator`, `waste_staff`, `facilities_staff`, `admin`, `management`), Camera/Capture UI, Dashboard charts, Scientific Poster design |
| **Member 2** | AI / ML, CV & Carbon Logic Lead (`ml/`, `backend/app/services/`, `backend/app/modules/carbon/`) | MobileNetV3-Small waste classifier + calibration & held-out eval, tiered anomaly/forecasting (`.json`/`.ubj`) + SHAP, deterministic `carbon/formulas.py` + cited emission factors, recommendations, grounded `tsvector` assistant |
| **Member 3** | Backend Core, Data, Security & EOI Lead (`backend/app/core/`, remaining `backend/app/modules/`, `docs/`) | PostgreSQL + Alembic (single migration owner), JWT + 6-role RBAC, immutable `audit_logs`, private `storage.py`, `auth`/`education`/`waste`/`resources`/`challenges`/`analytics`/`reporting`, Docker Compose + offline demo kit, EOI & exhibition materials |

*(Assign specific names and GitHub handles in [`docs/TEAM_WORKFLOW.md`](docs/TEAM_WORKFLOW.md) during Sprint 0 kickoff.)*

---

## Documentation Index

- **[Proposed System Requirements & Product Spec (`docs/PRODUCT_SPEC.md`)](docs/PRODUCT_SPEC.md)** — Canonical requirements: 6 roles, 6 modules, Journeys A–F, AI principles, 12 NFRs, and 8 engineering quality gates.
- **[Signed MVP Execution Plan (`docs/MVP_PLAN.md`)](docs/MVP_PLAN.md)** — 25-day roadmap, Dec 26 cut-line, rebalanced lanes, 7 exhibition deliverables, and risk mitigations.
- **[System Architecture & API Contract (`docs/ARCHITECTURE.md`)](docs/ARCHITECTURE.md)** — Three-tier modular monolith Mermaid diagram, hardened PostgreSQL schema, RBAC rules, security/upload hardening, error & KPI envelopes, and v2.1 REST contracts.
- **[Team Workflow & Quality Gates (`docs/TEAM_WORKFLOW.md`)](docs/TEAM_WORKFLOW.md)** — Ownership, Git/Alembic rules, CI commands, full AI eval gate, Journeys A–F QA sign-off, and 8-point Definition of Done.
- **[Expression of Interest Draft (`docs/EOI_DRAFT.md`)](docs/EOI_DRAFT.md)** — Cleaned Dec 30 EOI draft (pending official guideline verification).
- **[Step-by-Step Build & Verification Playbook (`docs/BUILD_PLAYBOOK.md`)](docs/BUILD_PLAYBOOK.md)** — Reusable open-source building blocks, Kenya EPRA factor reference, exact logic & verification checks for every module (Steps 1–9).

---

## Target SDG Alignment

`SDG 4 (Target 4.7)` · `SDG 6` · `SDG 7` · `SDG 9` · `SDG 11` · `SDG 12` · `SDG 13`
