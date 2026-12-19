# EcoLearn AI

> **An Artificial Intelligence-Powered Education and Decision Support Platform for Sustainable Development**  
> **Mama Ngina University College (MNUC)** | Department of Computing and Information Technology  
> **Target Event:** Education for Sustainable Development (ESD) World Conference 2027 — Nairobi, **13–15 January 2027**  
> **Expression of Interest (EOI) Deadline:** **30 December 2026**

> [!IMPORTANT]
> **Project Status & Verification Notice**  
> This repository currently contains the **signed Team Lead MVP plan, architecture, workflow, and EOI draft**. All system capabilities described here are **development targets**, not claims of an already implemented or validated system. Because the referenced official conference concept note and exhibition guidelines were not attached to the initial invitation letter, **specific eligibility requirements, formatting rules, and exhibition criteria must be verified before the 30 December 2026 submission.**

---

## Key Deadlines

| Milestone | Target Date | Status |
|---|---|---|
| **Day 0 — Plan & Repo Sign-Off** | 19 December 2026 | Signed Off |
| **Gate 1 — Expression of Interest (EOI) Submission** | **30 December 2026** | In Progress |
| **Feature Freeze & Pre-Exhibition QA** | 9 January 2027 | Planned |
| **Gate 2 — ESD World Conference Exhibition (Nairobi)** | **13–15 January 2027** | Planned |

---

## Recommended Core Approach

1. **MVP-First, Conference-Ready Scope:** Deliver one cohesive, verifiable, end-to-end web/PWA prototype covering **Sustainability Education (pre/post + adaptive pathway)**, **AI Waste Classification (camera + upload)**, **Resource Consumption Forecasting + SHAP XAI (synthetic campus dataset)**, **Carbon Footprint Estimation**, **Lightweight Gamification**, and an **Institutional SDG Dashboard**.
2. **Faithful, Pragmatic Tech Stack:** **HTML5 / CSS3 / Bootstrap 5 / Vanilla JS / Chart.js (PWA)** + **Python FastAPI** + **MySQL (SQLAlchemy ORM with SQLite dev toggle)** + **PyTorch (MobileNetV3-Small)** + **Scikit-learn / XGBoost + SHAP**.
3. **Offline-Safe Exhibition Resilience:** Identical local-laptop + cloud deployment so demos never fail on unpredictable venue Wi-Fi.
4. **Honest Academic Rigor:** Every ML model exports real evaluation artifacts (`Precision`, `Recall`, `F1`, `MAE`, `RMSE`, `R²`, `SHAP` plots) directly from reproducible scripts — zero fabricated metrics.
5. **Defer Heavy Hardware & Enterprise Integrations:** Live **ESP32 IoT sensors**, full **Moodle LTI**, and enterprise SSO stay clearly labeled on the **Phase 2 Roadmap**.

---

## Team of 3 — Ownership Lanes

| Role | Lane | Primary Ownership |
|---|---|---|
| **Member 1** | Frontend, UX & Visualization Lead | Bootstrap 5 PWA UI, Chart.js dashboards, Camera UI, Scientific Poster design |
| **Member 2** | AI / ML, Computer Vision & XAI Lead | MobileNetV3 waste classifier, XGBoost/Scikit-learn forecasting, SHAP explainability, evaluation metrics |
| **Member 3** | Backend, Database, Integration & EOI Lead | FastAPI APIs, MySQL/SQLAlchemy schema & seed data, deployment/offline launcher, EOI package, Brochure/Video |

*(Assign specific names in [`docs/TEAM_WORKFLOW.md`](docs/TEAM_WORKFLOW.md) during Day 1 kickoff.)*

---

## Repository Blueprint

```text
ECOLEARN-AI/
├── docs/
│   ├── MVP_PLAN.md          # Signed MVP execution plan, scope cutline, schedule & risk plan
│   ├── ARCHITECTURE.md      # System architecture, DB schema, API contracts & folder layout
│   ├── TEAM_WORKFLOW.md     # 3-person operating manual, Git rules, standups & DoD
│   └── EOI_DRAFT.md         # Clean Dec 30 EOI draft (pending guideline verification)
├── .env.example             # Safe configuration template (never commit .env)
├── .gitignore               # Ignores secrets, venvs, raw datasets & caches
└── README.md                # You are here
```

*(Application folders `backend/`, `ml/`, and `frontend/` will be scaffolded immediately in Sprint 0 once roles are confirmed.)*

---

## Documentation Index

- **[Signed MVP Execution Plan (`docs/MVP_PLAN.md`)](docs/MVP_PLAN.md)** — Scope cutline, why this approach wins, 25-day calendar, all 7 exhibition deliverables, research evaluation plan, and risk mitigation.
- **[System Architecture & API Contract (`docs/ARCHITECTURE.md`)](docs/ARCHITECTURE.md)** — Mermaid architecture diagram, data model, frozen REST endpoints, and target monorepo layout.
- **[Team Workflow & Git Guide (`docs/TEAM_WORKFLOW.md`)](docs/TEAM_WORKFLOW.md)** — Exact Member 1/2/3 task ownership, branching/PR rules, daily standup format, and Definition of Done.
- **[Expression of Interest Draft (`docs/EOI_DRAFT.md`)](docs/EOI_DRAFT.md)** — Cleaned concept abstract, restored Modules 3 & 4, corrected dates and metrics notation, SDG mapping, and pre-submission verification checklist.

---

## Quick Note on Research Integrity

Where institutional data is not yet available (e.g., live campus water/electricity meter feeds), the MVP will use **clearly labeled synthetic/simulated datasets** for pipeline demonstration and model validation prototyping — never misrepresenting simulated data as live institutional measurements.

---

## Target SDG Alignment

`SDG 4 (Target 4.7)` · `SDG 6` · `SDG 7` · `SDG 9` · `SDG 11` · `SDG 12` · `SDG 13`
