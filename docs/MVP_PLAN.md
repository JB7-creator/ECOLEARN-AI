# EcoLearn AI — Signed MVP Execution Plan & Approach

**Institution:** Mama Ngina University College (MNUC) — Department of Computing & Information Technology  
**Event:** Education for Sustainable Development (ESD) World Conference 2027, Nairobi (**13–15 January 2027**)  
**Plan Signed Date:** **19 December 2026**  
**Team Size:** 3 Developers  
**Status:** **Approved Baseline Plan — Development Not Yet Started**

> **Important Scope & Integrity Notice**  
> This proposal originates from the Ministry of Education invitation letter. The referenced conference concept note and exhibition guidelines were not attached; **eligibility criteria, submission limits, and exhibition rubrics must be verified against official documents before the 30 December 2026 EOI submission.** All system features and evaluation metrics described below are **target deliverables**, not claims of completed or validated capabilities.

---

## 1. Strategic Objective

Build and demonstrate a **functional, reliable, research-credible MVP** of **EcoLearn AI** within 25 days that directly bridges:
1. **Sustainability Education** (practical SDG literacy & Target 4.7 competencies),
2. **Applied Artificial Intelligence** (computer vision + predictive ML + Explainable AI),
3. **Institutional Decision Support** (actionable resource & SDG monitoring), and
4. **Community & Delegate Engagement** (interactive carbon check, waste demo, gamified challenges).

---

## 2. Recommended Engineering Approach (Why This Way Wins)

With **3 people**, **11 days to EOI (Dec 30)**, and **25 days to Nairobi (Jan 13–15)**, here is the Team Lead's signed approach:

### A. Contract-First, Vertical-Slice Delivery
- Freeze the **API contract**, **database tables**, and **JSON schemas** on **Day 1 (Dec 20)** so Frontend, ML, and Backend work **100% in parallel** with zero blocking.
- Build **thin end-to-end working slices early** (mock data first → real ML plugged in → polish) instead of leaving integration until January.

### B. Pragmatic Stack Selection (Matches Your Proposal)
- **Frontend:** **HTML5, CSS3, Bootstrap 5, Vanilla JS, Chart.js** packaged as a **Progressive Web Application (PWA)** — zero heavy build-tool debugging, responsive across laptops/tablets/phones.
- **Backend:** **Python FastAPI + Uvicorn** — faster, cleaner, async-ready, and provides automatic `/docs` interactive Swagger specs for the whole team.
- **Database:** **MySQL** via **SQLAlchemy ORM** with an automatic **SQLite dev fallback** — meets the MySQL architecture specification while allowing any teammate to run locally in seconds via a single `.env` flag.
- **AI / Computer Vision:** **PyTorch + MobileNetV3-Small** (transfer learning) — lightweight enough for fast **CPU inference** on a conference laptop without needing a GPU.
- **Resource Forecasting & XAI:** **Scikit-learn / XGBoost + SHAP** — rapid training, transparent feature attribution, and defensible academic evaluation metrics.
- **Deployment Strategy:** Dual-ready — **cloud hosted URL** (for QR code visitors) **+** **100% offline local laptop instance** (for bulletproof live demos if venue Wi-Fi fails).

### C. Radical Honesty with Data & Validation
- Until real university utility meter data is formally obtained and cleared, **Module 3 uses clearly labeled synthetic campus data** (modeling realistic semester peaks, weekdays vs. weekends, weather, and anomalies).
- All reported metrics (**Precision, Recall, F1, MAE, RMSE, R², SUS**) come strictly from **reproducible scripts and actual pilot test participants** — never placeholder numbers dressed up as real results.
- Conference delegates who scan the QR code can optionally complete an **anonymized pre/post knowledge check and SUS questionnaire**, seeding real pilot data for future publication (subject to institutional ethics approval if published!).

---

## 3. MVP Requirements — What the System MUST Do vs. Deferred

### MUST DO (Exhibition MVP — In Scope)

| Module | Must-Have Target Capability | Primary SDG Link |
|---|---|---|
| **Module 1: Sustainability Education** | Interactive lessons (Climate Change, Renewable Energy, Biodiversity, Food Security, Waste Management, Sustainable Consumption); **pre-test & post-test**; rule/score-based **personalized learning pathway**; quizzes with instant feedback. | SDG 4 (4.7), 13 |
| **Module 2: AI Waste Classification** | Live **webcam capture + image upload**; **MobileNetV3-Small** classifier for **6 core classes** (`plastic`, `paper/cardboard`, `glass`, `metal`, `organic`, `other/e-waste`); confidence score + top-3 predictions; clear disposal/recycling guidance. | SDG 12, 11 |
| **Module 3: Intelligent Resource Management (MVP-Lite)** | Historical + **14-day water & electricity forecast** using **XGBoost / Scikit-learn** on clearly labeled campus/synthetic data; basic **anomaly alerts**; **SHAP feature attribution chart** explaining key demand drivers. | SDG 6, 7, 9 |
| **Module 4: Carbon Footprint & Recommendations** | Interactive estimator (transport, electricity, diet, waste habits) outputting monthly **kg CO₂e**, category breakdown chart, and **personalized reduction recommendations**. | SDG 12, 13 |
| **Module 5: Green Challenge & Gamification (Lite)** | Points awarded for completing lessons, quizzes, waste scans, and carbon checks; **eco-badges**; exhibition challenge log & lightweight **leaderboard**. | SDG 4, 11, 12 |
| **Module 6: Institutional Sustainability Dashboard** | Executive **Chart.js** dashboard uniting resource forecasts, waste classification counts, student pre/post learning gain, carbon savings, and **SDG 4, 6, 7, 9, 11, 12, 13 indicators** + **printable summary report** (CSV/PDF print view). | SDG 4, 6, 7, 9, 11, 12, 13 |

### DEFERRED (Post-Conference Phase 2 Roadmap — NOT Built Before Jan 15)
- Physical **ESP32 + environmental IoT sensor deployment** *(show API-ready ingestion endpoint design in roadmap only)*.
- Production **Moodle LTI** plugin integration.
- Enterprise university **SSO / RBAC / multi-campus tenancy** *(MVP uses a simple demo view toggle: `Student / Delegate / Institutional Manager`)*.
- Large-scale longitudinal behavioral impact study *(requires formal ethics clearance & multi-month data collection)*.

---

## 4. Team of 3 — Vertical Ownership Split

1. **Member 1 — Frontend, UX & Visualization Lead:** `frontend/`, PWA shell, Bootstrap 5 UI, Camera capture UI, Chart.js dashboards, printable report, Scientific Poster layout.
2. **Member 2 — AI / ML, Computer Vision & XAI Lead:** `ml/`, waste dataset curation & MobileNetV3 training/eval, synthetic campus dataset & XGBoost/SHAP training/eval, recommendation logic, Technical Evaluation Report metrics.
3. **Member 3 — Backend, Database, DevOps & EOI Lead:** `backend/`, FastAPI REST APIs, SQLAlchemy/MySQL schema & seed data, `ai_service.py` integration, cloud + offline local demo setup, **EOI submission**, brochure/QR, 2-minute demo video, booth scripts.

*(See [`TEAM_WORKFLOW.md`](TEAM_WORKFLOW.md) for daily standup rules, branching strategy, and Definition of Done.)*

---

## 5. Master Schedule (19 Dec 2026 → 15 Jan 2027)

### Phase A — Sprint to Expression of Interest (Dec 19 – Dec 30)

| Dates | Days | Milestone / Focus | Key Deliverables | Exit Gate |
|---|---|---|---|---|
| **19–20 Dec** | 1–2 | **Sprint 0: Kickoff & Verify** | Assign roles; verify official conference concept note/guidelines; scaffold repo (`backend/`, `frontend/`, `ml/`); lock API contract; source waste dataset | All 3 run `/api/health` locally; guidelines verified |
| **21–24 Dec** | 3–6 | **Sprint 1: Core Vertical Slice** | M1: `learn.html`, `carbon.html`, `waste.html` UI<br>M2: MobileNetV3 v1 + XGBoost v1 notebooks/scripts<br>M3: FastAPI routers + SQLAlchemy schema + `seed.py` | End-to-end mock flow works locally |
| **25–27 Dec** | 7–9 | **Sprint 2: Real AI & Dashboard** | M1: `dashboard.html` (Chart.js + SHAP) + `challenges.html`<br>M2: Export `.pt`/`.pkl` weights + eval JSONs<br>M3: Wire real models into `ai_service.py` with graceful fallbacks | Live CV, forecast, SHAP & carbon run together |
| **28–29 Dec** | 10–11 | **EOI Review & Screenshots** | Capture real prototype screenshots (clearly labeled as prototype v0.1); finalize `EOI_DRAFT.md` with supervisor review | Supervisor signs off on EOI |
| **30 Dec** | **12** | **GATE 1: SUBMIT EOI** | Submit Expression of Interest before deadline & archive confirmation receipt | **EOI Submitted** |

### Phase B — Hardening & Exhibition Readiness (Dec 31 – Jan 15)

| Dates | Days | Focus | Key Deliverables | Exit Gate |
|---|---|---|---|---|
| **31 Dec – 4 Jan** | 13–17 | **Sprint 3: Polish & Field Tuning** | Test/tune waste classifier with real indoor photos (Kenyan bottles, cans, paper); add camera tips & sample-photo fallback button; polish PWA offline caching; printable report view | Smooth demo on laptop + mobile browsers |
| **5–7 Jan** | 18–20 | **Sprint 4: Evaluation & Pilot QA** | Finalize Precision/Recall/F1, confusion matrix & MAE/RMSE/R² tables; run usability pilot with 5–10 peers using **SUS questionnaire**; fix UI/API bugs | Preliminary Evaluation Report populated with real outputs |
| **8–9 Jan** | 21–22 | **FEATURE FREEZE & Deploy** | **No new features after 9 Jan.** Deploy cloud link + verify offline `start_demo.bat` on primary **and** backup laptops; print QR codes | Pre-demo QA checklist 100% green |
| **10–12 Jan** | 23–25 | **Sprint 5: Materials & Rehearsal** | Finalize A0/A1 poster, brochure + QR, 2-min demo video; pack physical waste props (clean plastic bottle, can, paper, glass); run 3 timed rehearsals (3-min & 5-min scripts) | Team delivers full demo cleanly under 3 minutes |
| **13–15 Jan** | **26–28** | **GATE 2: NAIROBI EXHIBITION** | Live booth demos, optional anonymized delegate feedback collection, stakeholder networking | Successful exhibition & documented learnings |

---

## 6. Required Exhibition Materials Tracker (7 Deliverables)

| # | Deliverable | Owner | Target Date | Status |
|---|---|---|---|---|
| 1 | Functional web-based prototype (PWA) | All (M1/M2/M3) | 9 Jan 2027 | Planned |
| 2 | Scientific project poster | M1 (layout) + M2 (charts/metrics) | 10 Jan 2027 | Planned |
| 3 | Live AI waste classification demo (+ physical props) | M2 (model) + M1 (camera UI) | 5 Jan 2027 | Planned |
| 4 | Interactive sustainability dashboard | M1 (UI/Chart.js) + M3 (APIs) | 5 Jan 2027 | Planned |
| 5 | Two-minute innovation demo video (1080p MP4) | M3 (script/edit) + M1 (capture) | 11 Jan 2027 | Planned |
| 6 | Project brochure with QR code | M3 | 10 Jan 2027 | Planned |
| 7 | Preliminary technical & evaluation report (PDF) | M2 (ML/XAI eval) + M3 (report) | 11 Jan 2027 | Planned |

---

## 7. Research & Evaluation Plan (Academic Rigor)

| Dimension | Planned Evaluation Metrics | Source |
|---|---|---|
| Waste classification | Precision, Recall, F1-score, Confusion Matrix | Held-out test split (real & dataset images) |
| Resource prediction | MAE, RMSE, R² | Held-out time-series split (**labeled synthetic data until real meters available**) |
| AI interpretability | SHAP feature attribution plots | XGBoost / Scikit-learn explainer |
| Sustainability education | Pre-test vs. post-test delta | Peer pilot & optional delegate sessions |
| System usability | System Usability Scale (SUS) | Pilot users & conference delegates |
| Behavioural / impact | *Future longitudinal phase* | Tracked post-conference with ethics clearance |

*(Optional multidisciplinary review touchpoints: invite 20-min reviews from MNUC **Education**, **Environmental Science**, and **Mathematics & Statistics** faculty before Dec 28 and Jan 8.)*

---

## 8. Key Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Unverified official conference criteria | High | **Action #1 on Dec 20:** Obtain official concept note & exhibition guidelines before finalizing EOI. |
| Venue Wi-Fi instability in Nairobi | High | Run complete app + SQLite + models **locally** on primary and backup laptops; cloud URL is secondary for QR visitors. |
| Harsh exhibition lighting hurts CV accuracy | High | Support **both live camera & file upload**, include pre-tested physical props, and add a clearly labeled "Try Sample Image" button. |
| Slow PyTorch inference on CPU | Medium | Use **MobileNetV3-Small**; load model weights **once at FastAPI startup**. |
| Scope creep before Dec 30 | High | Freeze scope to Section 3; log extra ideas under `Phase 2 / Future Work`. |
| Hardware failure on demo day | Medium | Backup laptop + offline 2-min HD screen recording ready at the booth. |
| Missing MySQL setup friction during dev | Low | SQLAlchemy ORM supports **SQLite for instant dev** and **MySQL via `.env` switch**. |
