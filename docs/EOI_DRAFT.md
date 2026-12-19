# Expression of Interest (EOI) — Draft

> [!WARNING]
> **Pre-Submission Verification Required (Deadline: 30 December 2026)**  
> This draft is compiled from the Ministry of Education invitation letter and team concept note. The referenced **official conference concept note and exhibition guidelines were not attached**; verify exact eligibility requirements, word limits, formatting rules, institutional endorsement steps, and submission portal details **before submitting**.  
> All proposed capabilities and evaluation metrics are written as **development targets** — not claims of an already implemented or validated system.

---

## Header

- **Project Title:** EcoLearn AI: An Artificial Intelligence-Powered Education and Decision Support Platform for Sustainable Development
- **Event:** Education for Sustainable Development (ESD) World Conference 2027
- **Venue & Dates:** Nairobi, Kenya | **13–15 January 2027**
- **Expression of Interest Deadline:** **30 December 2026**
- **Institution:** Mama Ngina University College (MNUC)
- **Department:** Department of Computing and Information Technology
- **Development Status:** Early prototype / MVP development phase (targeting exhibition-ready functional prototype for January 2027)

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
1. To develop an interactive digital learning module for Education for Sustainable Development with pre/post assessment and personalized pathways.
2. To develop and evaluate machine learning models for predicting institutional water and energy consumption (using representative/synthetic demonstration datasets pending institutional meter access).
3. To implement and evaluate a computer vision prototype for intelligent waste identification and classification.
4. To build a carbon footprint estimator and personalized sustainability recommendation engine.
5. To design an interactive decision-support dashboard for monitoring and evaluating sustainability performance against selected SDGs.

---

## 3. Proposed System Modules *(Restored & Aligned)*

1. **Module 1 — Sustainability Education:** Interactive lessons covering climate change, renewable energy, biodiversity, food security, waste management, and sustainable consumption, incorporating quizzes, pre/post knowledge checks, and personalized learning pathways.
2. **Module 2 — AI Waste Classification:** Users capture or upload images of waste materials; a computer vision model (target: MobileNetV3-Small / EfficientNet) classifies the material and provides appropriate disposal or recycling instructions.
3. **Module 3 — Intelligent Resource Management:** Targets water and electricity consumption forecasting, anomaly detection, and interpretable driver analysis using Explainable AI (SHAP). For the initial MVP demonstration, clearly labeled simulated/institutional sample data will be used pending live sensor or utility data integration.
4. **Module 4 — Carbon Footprint Estimation & Personalized Recommendations:** Enables users to enter daily transport, energy, diet, and waste habits to estimate their carbon footprint and receive actionable, SDG-linked reduction strategies.
5. **Module 5 — Green Challenge & Gamification:** Awards points, digital badges, and activity recognition for completing sustainability learning modules, waste scans, carbon assessments, and conservation challenges.
6. **Module 6 — Institutional Sustainability Dashboard:** Enables university management to monitor resource indicators, waste activity, sustainability competencies, and progress toward selected SDGs with exportable summaries.

---

## 4. Alignment with Sustainable Development Goals (SDGs)

| SDG | Target Contribution |
|---|---|
| **SDG 4 — Quality Education** | Sustainability literacy, lifelong learning, and practical competencies (Target 4.7). |
| **SDG 6 — Clean Water & Sanitation** | Water consumption awareness, forecasting, and conservation support. |
| **SDG 7 — Affordable & Clean Energy** | Energy efficiency monitoring and responsible electricity use. |
| **SDG 9 — Industry, Innovation & Infrastructure** | Applied AI/ML innovation addressing real institutional sustainability needs. |
| **SDG 11 — Sustainable Cities & Communities** | Encouraging environmentally responsible campuses and local communities. |
| **SDG 12 — Responsible Consumption & Production** | Waste segregation, recycling guidance, and carbon footprint awareness. |
| **SDG 13 — Climate Action** | Climate education, emissions awareness, and mitigation practices. |

---

## 5. Planned Technology Stack (MVP Target)

- **Frontend:** HTML5, CSS3, Bootstrap 5, JavaScript, Chart.js (Progressive Web Application)
- **Backend:** Python FastAPI
- **Database:** MySQL (via SQLAlchemy ORM; SQLite supported for rapid local development/offline demo)
- **Machine Learning & XAI:** Scikit-learn, XGBoost, SHAP
- **Computer Vision:** PyTorch with MobileNetV3-Small (transfer learning)
- **Future Roadmap (Post-Conference):** ESP32 IoT sensor integration, Moodle LTI integration, live institutional utility feeds

---

## 6. Planned Research & Evaluation Framework

Proposed research title: *An Explainable Artificial Intelligence Framework for Sustainability Education and Intelligent Resource Management in Higher Education Institutions.*

| Evaluation Dimension | Target Metrics |
|---|---|
| Waste classification | Precision, Recall, F1-score, Confusion Matrix |
| Resource prediction | MAE, RMSE, R² |
| Sustainability education | Pre-test and post-test score comparison |
| System usability | System Usability Scale (SUS) |
| AI interpretability | SHAP-based feature attribution |
| Behavioural & environmental impact | *Planned for post-conference longitudinal study (subject to institutional ethics clearance)* |

---

## 7. Planned Exhibition Materials (13–15 January 2027)

1. Functional web-based prototype (PWA)
2. Scientific project poster
3. Live AI waste classification demonstration
4. Interactive sustainability dashboard
5. Two-minute innovation demonstration video
6. Project brochure with QR code linking to the platform
7. Preliminary technical and evaluation report

---

## 8. Pre-Submission Checklist (Complete Before 30 Dec 2026)

- [ ] Obtain and verify official ESD World Conference 2027 **concept note** and **exhibition guidelines**.
- [ ] Confirm abstract word count limit, team member eligibility, and required university sign-off/endorsement letter.
- [ ] Fill in full names, student/staff IDs, contact emails, and department supervisor details.
- [ ] Review wording to confirm no planned capability is phrased as already validated/deployed.
- [ ] Attach genuine prototype v0.1 screenshot(s) once Sprint 2 is complete (clearly captioned *Development Prototype*).
- [ ] Convert finalized EOI to required submission format (PDF/Word/portal form) and save confirmation receipt.
