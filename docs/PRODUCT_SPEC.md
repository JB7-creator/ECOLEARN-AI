# EcoLearn AI — Proposed System Requirements & Product Specification

**Product:** EcoLearn AI  
**Institution:** Mama Ngina University College (MNUC)  
**Department:** Computing and Information Technology  
**Category:** AI-powered sustainability education and institutional decision-support platform  
**Baseline Status:** Specification baseline — capabilities listed below are **development targets**, not claims of completed or validated features.

---

## 1. System Purpose

EcoLearn AI must be an integrated digital platform connecting three pillars across all six modules:
1. **Education:** Help people understand sustainability and develop environmental knowledge.
2. **Action:** Help users and institutional personnel participate in practical sustainability activities and make better environmental decisions.
3. **Measurement:** Help institutions monitor resource consumption, environmental activities, and sustainability performance.

It must **not** be a disconnected e-learning app, standalone waste classifier, or isolated analytics dashboard. All six modules must operate as one connected platform with role-appropriate functionality.

---

## 2. Target Users & Role-Based Access Control (RBAC)

| Role Key | User Group | Core Allowed Capabilities |
|---|---|---|
| `student` | Students | Learn, complete assessments, identify waste, calculate personal footprint, join challenges (self-report only). |
| `educator` | Lecturers & educators | Access learning content, monitor student learning progress, support sustainability education. |
| `waste_staff` | Cleaning & waste-management staff | Record waste collection/handling activities, report waste issues, update verified recovery evidence. |
| `facilities_staff` | Facilities personnel | Record water & electricity meter readings, investigate anomalies, monitor conservation actions. |
| `admin` | Administrators | Manage users, roles, learning content, disposal rules, emission factors, challenges, settings, and institutional records. |
| `management` | Institutional management | View sustainability performance, trends, alerts, SDG indicators, and institutional reports. |

**Mandatory Access Rule:** Students must **never** access administrative functions, modify institutional meter readings, or approve/verify their own activities. All protected actions are enforced **server-side** in FastAPI.

---

## 3. Functional Requirements — The Six Modules

### Module 1: Sustainability Education
- Topics: climate change, biodiversity, renewable energy, food security, water conservation, waste management, responsible consumption.
- Structured into topics, lessons, and learning pathways.
- Quizzes, assessments, and knowledge checks with recorded progress/results.
- Performance-based content recommendations and personalized pathways.
- Grounded AI learning assistant explaining sustainability concepts.
- **Quality Rule:** AI-generated educational content must be grounded in approved learning materials or reliable sources; never present unsupported environmental claims as facts.

### Module 2: AI Waste Classification and Management
- Upload or capture an image of a waste item; process via computer vision model.
- Return likely waste category **with confidence score** (and communicate uncertainty).
- Provide locally appropriate disposal/recycling instructions.
- Flag items requiring **special handling or human review**.
- Store classification records for institutional analysis.
- Allow authorized `waste_staff` to record collection, handling, and evidence-backed recovery activities.
- **Critical Rules:**
  - Distinguish **classified as recyclable** vs **actually recycled/recovered** — never claim recovery without supporting evidence.
  - Disposal rules must be **configurable** (institution's actual bins, categories, collectors, recycling facilities).

### Module 3: Intelligent Water and Electricity Management
- **Water:** Record water-meter readings by building/department/measurement point; historical consumption & period comparisons; unusual usage detection; potential leak/abnormality alerts; forecasting *when sufficient historical data exists*; conservation investigation recommendations.
- **Electricity:** Record electricity-meter readings by building/department; usage trends & comparisons; anomaly detection; inefficiency alerts; demand forecasting *when sufficient historical data exists*; conservation recommendations.
- **Critical Rules:**
  - An anomaly is an **indication for investigation**, not automatic proof of a leak, fault, or waste.
  - Support **manual readings initially**, with interfaces ready for future smart meters / IoT sensors.

### Module 4: Carbon Footprint Calculator
- Accept transportation inputs and electricity-consumption inputs (where available).
- Calculate estimated emissions using **documented, versioned formulas and emissions factors**.
- Present results in understandable units (`kg CO₂e`), displaying **all assumptions used**.
- Provide actionable reduction recommendations; store history and support comparisons.
- Support institutional-level calculations using available resource records.
- **Critical Rule:** An LLM must **never** independently invent emission values.

### Module 5: Green Challenge and Gamification
- Environmental challenges/campaigns (recycling, tree planting, sustainability learning, waste reduction, campaigns).
- Participation tracking, transparent rule-based points, badges, certificates, achievements, individual/group progress, and leaderboards.
- Admin creation/management of challenges; authorized verification of participation.
- **Critical Rule:** Strictly distinguish **self-reported** activities from **verified** participation.

### Module 6: Institutional Sustainability Dashboard
- Centralized executive view integrating water/electricity trends, waste classification vs. verified recovery, learning progress, carbon estimates, green challenge participation, resource alerts/recommendations, institutional reports, and selected SDG indicators.
- Filterable by dates, buildings, departments, and activity categories.
- Report generation and export for authorized roles (`admin`, `management`).
- **Critical Rule:** Every metric must expose a **traceable data source, measurement period, and calculation method**. Missing data must **never** be silently displayed as `0`.

---

## 4. Shared AI & Intelligence Principles ("Right Tool for the Job")

| Capability | Approved Technology / Approach |
|---|---|
| Image recognition (waste) | Computer Vision (`PyTorch` / `MobileNetV3-Small` or `EfficientNet`) communicating confidence & uncertainty |
| Forecasting & anomaly detection | Statistical & ML methods (`Scikit-learn`, `XGBoost`, + `SHAP` attribution) when sufficient data exists |
| Carbon calculations | **Deterministic, documented formulas & emissions factors** (never LLM guesses) |
| Personalized learning | Rule/score-based recommendation engine tied to assessment performance |
| AI learning assistance & narrative summaries | **Grounded LLM** restricted to approved knowledge sources / computed DB facts (never inventing numbers) |

---

## 5. System Architecture Mandate

Three-tier **modular monolith** (not unnecessary distributed microservices):
- **Presentation Layer:** **React + TypeScript** (Student interface, Staff interface, Admin/Management dashboard)
- **Application & Intelligence Layer:** **Python + FastAPI** (Education, Waste, Resources, Carbon, Challenges, Analytics, AI Services, Auth/RBAC, Recommendations, Reporting)
- **Data Layer:** **PostgreSQL + File/Object Storage** (Users, Records, Readings, Images, Assessments, Reports, Audit Logs)

---

## 6. Non-Functional Requirements (12 Quality Attributes)

1. **Reliability** — Graceful failure handling and consistent core operation.
2. **Security** — Protected accounts, server-side RBAC, secrets hygiene, institutional data protection.
3. **Privacy** — Data minimization and strict record access controls.
4. **Performance** — Agreed API, UI, and model inference response targets.
5. **Usability** — Accessible to non-technical campus users without unnecessary friction.
6. **Scalability** — Add users, buildings, institutions, and records without redesign.
7. **Maintainability** — Modular, readable, documented, testable code.
8. **Interoperability** — Controlled interfaces for future smart meters, IoT, and LMS integrations.
9. **Accuracy** — Calculations and AI outputs evaluated against reference data.
10. **Explainability** — Communicate assumptions, confidence, uncertainty, and limitations.
11. **Accessibility** — Responsive design and accessible interaction patterns.
12. **Auditability** — Immutable audit logs for critical admin actions and institutional record changes.

---

## 7. Engineering Quality Gates (Acceptance Criteria)

A feature is **not** accepted merely because a screen renders. Every feature must satisfy all 8 gates:
1. Expected behaviour implemented
2. Inputs validated (frontend & backend)
3. Failure scenarios handled gracefully
4. Permissions (RBAC) enforced server-side
5. Relevant tests pass
6. API and database interactions work correctly
7. Interface is usable and responsive
8. Documentation reflects the actual implementation

**Additional AI Gate:** Every AI feature requires documented evaluation results on held-out data (e.g., **Precision, Recall, F1-score** for waste classification; **MAE, RMSE, R²** for forecasting).

---

## 8. Data & Integration Inputs (Partial — Append Further Sections as Provided)

- User and institutional records (buildings, departments, roles)
- Approved sustainability learning content & assessment banks
- Waste images and classification records
- Configurable local waste-disposal rules (bins, categories, collectors, recycling facilities)
- Water-meter readings (manual first; IoT-ready schema)
- Electricity-meter readings (manual first; IoT-ready schema)
- Documented, versioned emissions factors & calculation assumptions
