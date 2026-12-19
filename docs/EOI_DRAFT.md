# Expression of Interest (EOI) — Draft (v2.1)

> [!WARNING]
> **Pre-Submission Verification Required (Deadline: 30 December 2026)**  
> This draft reflects the Ministry of Education invitation letter, team concept note, and Product Specification (`docs/PRODUCT_SPEC.md`). The referenced **official conference concept note and exhibition guidelines were not attached**; verify eligibility requirements, word limits, formatting rules, institutional endorsement steps, and submission portal details **before submitting**.  
> All proposed capabilities and evaluation metrics are stated strictly as **development targets**, not claims of an already implemented or validated system.

---

## Header

- **Project Title:** EcoLearn AI: An Artificial Intelligence-Powered Education and Decision Support Platform for Sustainable Development
- **Event:** Education for Sustainable Development (ESD) World Conference 2027
- **Venue & Dates:** Nairobi, Kenya | **13–15 January 2027**
- **Expression of Interest Deadline:** **30 December 2026**
- **Institution:** Mama Ngina University College (MNUC)
- **Department:** Department of Computing and Information Technology
- **Development Status:** Active MVP design & planned prototype development (targeting exhibition-ready prototype by January 2027)

---

## Abstract

EcoLearn AI is a proposed artificial intelligence-powered platform designed to advance Education for Sustainable Development through interactive learning, intelligent waste classification, carbon footprint estimation, resource consumption prediction, and personalized sustainability recommendations. The platform integrates machine learning, computer vision, data analytics, and gamification to facilitate environmental literacy and encourage responsible behavioural practices among students, educators, and communities.

The innovation adopts a whole-institution approach to sustainability by connecting educational activities with institutional environmental performance. An interactive decision-support dashboard enables stakeholders to monitor sustainability indicators, identify resource utilization inefficiencies, and develop evidence-based interventions.

The project directly contributes to Sustainable Development Goal 4, particularly Target 4.7, while supporting clean water and sanitation, affordable and clean energy, responsible consumption and production, sustainable communities, and climate action. EcoLearn AI is envisioned as a scalable, adaptable, and cost-effective solution for educational institutions, particularly within resource-constrained environments.

**Keywords:** Artificial Intelligence, Education for Sustainable Development, Machine Learning, Environmental Sustainability, Smart Campus, Sustainable Development Goals.

---

## 1. Problem Statement

Despite increased awareness of sustainable development, many educational institutions face persistent challenges including:
- Limited practical integration of sustainability into teaching and learning.
- Inefficient utilization of water and electricity.
- Poor waste segregation, management, and recycling practices.
- Limited data-driven environmental decision-making and performance monitoring.
- Low sustained student participation in environmental conservation activities.
- Lack of personalized sustainability education pathways.

---

## 2. Project Objectives

### General Objective
To design and develop a prototype AI-powered education and decision-support platform that promotes sustainable practices, environmental literacy, and efficient resource utilization within educational institutions and surrounding communities.

### Specific Objectives
1. To develop an interactive digital learning platform for Education for Sustainable Development with assessments, grounded learning assistance, and personalized pathways.
2. To develop and evaluate statistical/machine learning models for detecting unusual institutional water and electricity patterns for investigation and forecasting demand when sufficient historical data exists (using clearly labeled sample/synthetic data pending live utility meter feeds).
3. To implement and evaluate a computer vision prototype for intelligent waste identification and classification, linked to configurable local disposal guidance and evidence-backed recovery tracking.
4. To build a transparent, deterministic formula-based carbon footprint estimator and personalized sustainability recommendation engine.
5. To design a role-based, traceable institutional sustainability dashboard for monitoring performance against selected SDGs.

---

## 3. Proposed System Modules & Architecture

EcoLearn AI is designed as a **three-tier modular monolith** connecting **six integrated modules** with **server-side role-based access control** across `student`, `educator`, `waste_staff`, `facilities_staff`, `admin`, and `management`:

1. **Module 1 — Sustainability Education:** Structured lessons, quizzes, pre/post assessments, personalized pathways, and a grounded AI learning assistant anchored exclusively to approved learning content.
2. **Module 2 — AI Waste Classification & Management:** Image capture/upload classification communicating calibrated confidence and human-review flags, configurable local disposal rules, and distinct tracking of **classified recyclable items** versus **evidence-backed collection/recovery**.
3. **Module 3 — Intelligent Water & Electricity Management:** Manual meter readings (cumulative/interval-aware, IoT-ready schema), historical trends, anomaly alerts treated as **indicators for investigation**, and consumption forecasting **only when sufficient history exists**.
4. **Module 4 — Carbon Footprint Calculator:** Deterministic calculations using documented, versioned formulas and cited emissions factors with transparent assumptions and reduction recommendations (**LLMs never compute or invent emission values**).
5. **Module 5 — Green Challenge & Gamification:** Environmental campaigns, rule-based points, badges, certificates, and strict separation between **self-reported** and **authorized staff-verified** participation (zero self-verification).
6. **Module 6 — Institutional Sustainability Dashboard:** Centralized, filterable view integrating all modules with traceable data sources, measurement periods, calculation methods, explicit missing-data handling (never silently displaying missing records as zero), synthetic-data flags, and exportable reports.

### Planned Technical Stack
- **Presentation Layer:** React + TypeScript
- **Application & Intelligence Layer:** Python + FastAPI (modular monolith), PyTorch (**`MobileNetV3-Small`** primary; `EfficientNet` optional benchmark alternative), Scikit-learn / XGBoost (with SHAP interpretability), deterministic formula engine, grounded retrieval/LLM assistance
- **Data Layer:** PostgreSQL + Private File/Object Storage (with immutable audit logging for institutional actions)
- **Future Extensions (Post-Conference):** Smart meters / ESP32 IoT sensors, Moodle LMS integration

---

## 4. Alignment with Sustainable Development Goals (SDGs)

| SDG | Target Contribution |
|---|---|
| **SDG 4 — Quality Education** | Sustainability literacy, lifelong learning, and practical competencies (Target 4.7). |
| **SDG 6 — Clean Water & Sanitation** | Water consumption tracking, anomaly investigation, and conservation support. |
| **SDG 7 — Affordable & Clean Energy** | Energy efficiency monitoring and responsible electricity consumption. |
| **SDG 9 — Industry, Innovation & Infrastructure** | Applied, explainable AI innovation addressing institutional sustainability challenges. |
| **SDG 11 — Sustainable Cities & Communities** | Encouraging environmentally responsible campuses and surrounding communities. |
| **SDG 12 — Responsible Consumption & Production** | Waste segregation, evidence-based recovery tracking, and transparent carbon estimation. |
| **SDG 13 — Climate Action** | Climate education, emissions awareness, and mitigation practices. |

---

## 5. Planned Research & Evaluation Framework

Proposed research title: *An Explainable Artificial Intelligence Framework for Sustainability Education and Intelligent Resource Management in Higher Education Institutions.*

| Evaluation Dimension | Target Metrics / Method |
|---|---|
| Waste classification | Precision, Recall, F1-score, Confusion Matrix, confidence calibration (held-out dataset) |
| Resource anomaly detection & prediction | Anomaly Precision/Recall/F1; temporal-split MAE, RMSE, R² (when sufficient history exists) |
| AI interpretability *(method)* | SHAP-based feature attribution (tabular forecasting) & transparent formula assumptions |
| Sustainability education | Pre-test and post-test score comparison *(verify ethics/consent requirements before any pilot data collection)* |
| System usability | System Usability Scale (SUS) *(verify ethics/consent requirements before peer/delegate pilot)* |
| Behavioural & environmental impact | *Planned post-conference longitudinal evaluation (subject to formal ethics clearance)* |

---

## 6. Planned Exhibition Materials (13–15 January 2027)

1. Functional web-based prototype
2. Scientific project poster
3. Live AI waste classification demonstration
4. Interactive sustainability dashboard
5. Two-minute innovation demonstration video
6. Project brochure with QR code linking to the platform
7. Preliminary technical and evaluation report

---

## 7. Pre-Submission Checklist (Complete Before 30 Dec 2026)

| Check | Owner | Target Date | Status |
|---|---|---|---|
| Obtain & verify official ESD World Conference 2027 concept note and exhibition guidelines | Member 3 | 20 Dec 2026 | Pending |
| Confirm abstract word limit, team eligibility, ethics/consent rules & institutional endorsement steps | Member 3 | 22 Dec 2026 | Pending |
| Insert full team names, affiliations, contact emails & faculty supervisor details | Member 3 | 27 Dec 2026 | Pending |
| Audit every claim to confirm target capabilities are not phrased as completed/validated | All | 28 Dec 2026 | Pending |
| Attach genuine development prototype screenshots (captioned *Development Prototype*) | Member 1 + Member 3 | 28 Dec 2026 | Pending |
| Convert to required submission format, submit & archive receipt | Member 3 | 30 Dec 2026 | Pending |
