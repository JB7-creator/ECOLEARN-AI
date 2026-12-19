# EcoLearn AI

> **An Artificial Intelligence-Powered Education and Decision Support Platform for Sustainable Development**  
> **Mama Ngina University College (MNUC)** | Department of Computing and Information Technology  
> **Target Event:** Education for Sustainable Development (ESD) World Conference 2027 — Nairobi, **13–15 January 2027**  
> **Expression of Interest (EOI) Deadline:** **30 December 2026**

> [!IMPORTANT]
> **Project Status & Verification Notice**  
> This repository currently holds the **signed Team Lead MVP plan, product specification, architecture, workflow, and EOI draft** (v2 — realigned to the Proposed System Requirements & Product Specification). All system capabilities are **development targets**, not claims of an already implemented or validated system. Because the referenced official conference concept note and exhibition guidelines were not attached to the initial invitation letter, **specific eligibility requirements, formatting rules, and exhibition criteria must be verified before the 30 December 2026 submission.**

---

## Core Architecture (Three-Tier Modular Monolith)

| Tier | Technology | Purpose |
|---|---|---|
| **Presentation Layer** | **React + TypeScript (Vite + Tailwind / Recharts)** | Role-aware web/mobile-friendly UI for Students, Educators, Waste Staff, Facilities Staff, Admins & Management |
| **Application & Intelligence Layer** | **Python + FastAPI** *(modular monolith)* | Separated modules: `education`, `waste`, `resources`, `carbon`, `challenges`, `analytics`, shared `ai_services`, `auth` (RBAC), `recommendations`, `reporting` |
| **Data Layer** | **PostgreSQL + File/Object Storage** | Centralized relational DB (SQLAlchemy + Alembic) + pluggable storage abstraction (local disk / S3-compatible) for waste images & exported reports |

---

## Non-Negotiable Product Principles

1. **One Connected Platform:** All six modules share auth, data, recommendations, and reporting — not six disconnected apps.
2. **Right Tool for the Job:** Computer vision for waste images, statistical/ML for forecasting & anomalies, **deterministic documented formulas** for carbon emissions, and **grounded LLM** only for explanations/assistance/narrative summaries.
3. **Strict RBAC (6 Roles):** `student`, `educator`, `waste_staff`, `facilities_staff`, `admin`, `management` — enforced server-side. Students cannot edit readings, access admin controls, or self-verify challenges.
4. **Honest Measurement & Traceability:**
   - Waste: **classified as recyclable** ≠ **actually recycled/recovered** without evidence.
   - Resources: **anomaly** = **indicator for investigation**, not automatic proof of a leak/fault.
   - Challenges: **self-reported** ≠ **verified** participation.
   - Dashboard: every KPI carries a **data source, period, and method**; missing data **never** displays silently as `0`.

---

## Key Deadlines

| Milestone | Target Date | Status |
|---|---|---|
| **Day 0 — Plan, Spec & Repo Sign-Off** | 19 December 2026 | Signed Off |
| **Gate 1 — Expression of Interest (EOI) Submission** | **30 December 2026** | In Progress |
| **Feature Freeze & Quality Gate Audit** | 9 January 2027 | Planned |
| **Gate 2 — ESD World Conference Exhibition (Nairobi)** | **13–15 January 2027** | Planned |

---

## Team of 3 — Ownership Lanes

| Role | Lane | Primary Ownership |
|---|---|---|
| **Member 1** | Frontend & UX Lead (`frontend/`) | React + TypeScript app, RBAC-aware Student/Staff/Admin/Management views, Camera UI, Dashboard charts, Poster design |
| **Member 2** | AI / ML, CV & Analytics Lead (`ml/` + `backend/modules/ai_services/`) | MobileNetV3 waste classifier + held-out eval, forecasting & anomaly detection + SHAP, deterministic carbon & recommendation rules, grounded AI assistant |
| **Member 3** | Backend, Data, Security & EOI Lead (`backend/` + `docs/`) | FastAPI modular monolith, PostgreSQL schema/migrations, RBAC/Auth, audit logs, object storage, Docker Compose / offline demo kit, EOI & exhibition materials |

---

## Documentation Index

- **[Proposed System Requirements & Product Spec (`docs/PRODUCT_SPEC.md`)](docs/PRODUCT_SPEC.md)** — Canonical requirements: 6 roles, 6 modules, AI principles, 12 NFRs, and 8 engineering quality gates.
- **[Signed MVP Execution Plan (`docs/MVP_PLAN.md`)](docs/MVP_PLAN.md)** — How our 3-person team delivers this architecture in 25 days (scope prioritization, schedule, exhibition deliverables, risks).
- **[System Architecture & API Contract (`docs/ARCHITECTURE.md`)](docs/ARCHITECTURE.md)** — Three-tier modular monolith Mermaid diagram, PostgreSQL schema, storage abstraction, and v2 REST API contracts.
- **[Team Workflow & Quality Gates (`docs/TEAM_WORKFLOW.md`)](docs/TEAM_WORKFLOW.md)** — Ownership, Git branching/PR workflow, daily standups, and the 8-point acceptance checklist.
- **[Expression of Interest Draft (`docs/EOI_DRAFT.md`)](docs/EOI_DRAFT.md)** — Cleaned Dec 30 EOI draft aligned to the spec (pending official guideline verification).

---

## Target SDG Alignment

`SDG 4 (Target 4.7)` · `SDG 6` · `SDG 7` · `SDG 9` · `SDG 11` · `SDG 12` · `SDG 13`
