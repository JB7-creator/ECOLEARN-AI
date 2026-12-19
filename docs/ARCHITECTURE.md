# EcoLearn AI — System Architecture & Frozen API Contract

> **Notice:** This document defines the **target architecture and API contract** for the EcoLearn AI MVP. Components will be built progressively across Sprints 0–3.

---

## 1. High-Level Architecture

```mermaid
flowchart TB
    subgraph Client["Client Layer — Progressive Web App (Bootstrap 5 + Chart.js)"]
        UI1["Education & Adaptive Pathway"]
        UI2["AI Waste Scanner (Camera/Upload)"]
        UI3["Carbon Footprint & Challenges"]
        UI4["Institutional SDG & XAI Dashboard"]
    end

    subgraph API["Application Layer — Python FastAPI"]
        R_EDU["/api/education/*"]
        R_WASTE["/api/waste/*"]
        R_RES["/api/resources/*"]
        R_CARB["/api/carbon/*"]
        R_GAME["/api/gamification/*"]
        R_DASH["/api/dashboard/*"]
    end

    subgraph AI["AI / Analytics Services (Preloaded at Startup)"]
        CV["PyTorch MobileNetV3-Small\n(Waste Classifier)"]
        FC["XGBoost / Scikit-learn\n(Water & Energy Forecast)"]
        XAI["SHAP Explainer\n(Feature Attribution)"]
        REC["Carbon & Pathway Engine\n(Rule + Score Logic)"]
    end

    subgraph Data["Persistence Layer (SQLAlchemy ORM)"]
        DB["MySQL (Target / Production)\nSQLite (Fast Local Dev)"]
        FS["Model Weights & Eval JSON\n(ml/waste, ml/resources, ml/eval)"]
    end

    subgraph Future["Phase 2 Extensions (Post-Conference Roadmap)"]
        IOT["ESP32 Environmental Sensors"]
        LMS["Moodle LTI Integration"]
    end

    Client <-->|"REST JSON / Multipart Image"| API
    R_EDU --> REC
    R_CARB --> REC
    R_WASTE --> CV
    R_RES --> FC
    FC --> XAI
    API <--> DB
    AI --- FS
    IOT -.->|"Future Ingest API"| R_RES
    LMS -.->|"Future LTI Sync"| R_EDU
```

---

## 2. Target Monorepo Layout

```text
ECOLEARN-AI/
├── backend/
│   ├── main.py                 # FastAPI app, CORS, startup model preload, static mount
│   ├── config.py               # .env settings (DATABASE_URL, DEMO_MODE, etc.)
│   ├── database.py             # SQLAlchemy engine (MySQL or SQLite)
│   ├── models.py               # ORM tables
│   ├── schemas.py              # Pydantic request/response schemas
│   ├── seed.py                 # Lessons, badges, sample/synthetic campus data
│   ├── routers/
│   │   ├── education.py
│   │   ├── waste.py
│   │   ├── resources.py
│   │   ├── carbon.py
│   │   ├── gamification.py
│   │   └── dashboard.py
│   └── services/
│       └── ai_service.py       # Wraps ML models + safe fallback handling
├── ml/
│   ├── waste/                  # Dataset prep, train_mobilenet.py, model weights, labels.json
│   ├── resources/              # generate_synthetic_data.py, train_forecast.py, shap_export.py
│   └── eval/                   # Reproducible Precision/Recall/F1, MAE/RMSE/R², plots
├── frontend/
│   ├── index.html              # Landing + demo view switcher (Student / Delegate / Manager)
│   ├── learn.html              # Module 1: Lessons, pre/post test & pathway
│   ├── waste.html              # Module 2: Live webcam + upload classifier
│   ├── carbon.html             # Module 4: Carbon calculator & tips
│   ├── challenges.html         # Module 5: Badges, challenges & leaderboard
│   ├── dashboard.html          # Modules 3 & 6: Forecast, SHAP XAI & SDG dashboard
│   ├── manifest.json           # PWA manifest
│   ├── sw.js                   # Service worker (offline shell caching)
│   └── assets/                 # css/, js/api.js, js/charts.js, img/
├── docs/
│   ├── MVP_PLAN.md
│   ├── ARCHITECTURE.md
│   ├── TEAM_WORKFLOW.md
│   └── EOI_DRAFT.md
├── .env.example
├── .gitignore
├── requirements.txt            # Added in Sprint 0
└── README.md
```

---

## 3. Core Database Schema (SQLAlchemy — MySQL & SQLite Compatible)

| Table | Key Columns | Purpose |
|---|---|---|
| `users` | `id`, `display_name`, `role` (`student`/`delegate`/`manager`), `points`, `created_at` | Lightweight profile for demo & leaderboard (no SSO bloat in MVP) |
| `lessons` | `id`, `slug`, `topic`, `title`, `content_md`, `sdg_tags`, `quiz_json` | Curated ESD learning modules |
| `assessments` | `id`, `user_id`, `assessment_type` (`pre`/`post`/`quiz`), `lesson_id`, `score`, `max_score`, `created_at` | Tracks learning gain (pre vs. post) |
| `waste_logs` | `id`, `user_id`, `predicted_class`, `confidence`, `recyclable`, `is_demo_sample`, `created_at` | Aggregated waste classification activity |
| `resource_readings` | `id`, `reading_date`, `water_liters`, `energy_kwh`, `occupancy_index`, `temp_c`, `is_synthetic` | Water & electricity series (`is_synthetic` explicitly tracked!) |
| `carbon_logs` | `id`, `user_id`, `transport_kg`, `energy_kg`, `diet_kg`, `waste_kg`, `total_kg`, `created_at` | Delegate/student footprint estimates |
| `badges` | `id`, `code`, `title`, `description`, `criteria_key` | Eco-badge catalog |
| `user_badges` | `id`, `user_id`, `badge_id`, `awarded_at` | Earned badges |

---

## 4. Frozen REST API Contract (v1)

> **Rule:** Changes to request/response shapes require quick agreement across Member 1, 2, and 3 and an update to this table in the same PR.

### `GET /api/health`
Returns runtime status so all teammates verify setup in seconds:
```json
{
  "status": "ok",
  "database": "sqlite",
  "models": { "waste_cv": "loaded", "resource_forecast": "loaded" },
  "data_notice": "resource_readings uses labeled synthetic data for MVP demo"
}
```

### `GET /api/education/lessons`
Query: `?user_id=<int>` (optional)  
Response: List of lessons with topic, SDG tags, quiz questions (without exposing correct answers until graded if preferred), and completion state.

### `POST /api/education/assess`
Request: `{ "user_id": 1, "assessment_type": "pre" | "post" | "quiz", "lesson_id": null, "answers": { "q1": 2 } }`  
Response: `{ "score": 4, "max_score": 6, "percentage": 66.7, "recommended_lesson_ids": [2, 5], "points_earned": 20, "new_badges": [] }`

### `POST /api/waste/classify`
Request: `multipart/form-data` with field `file` (JPEG/PNG/WEBP, max 5 MB) + optional `user_id`.  
Response:
```json
{
  "label": "plastic",
  "confidence": 0.91,
  "top3": [
    { "label": "plastic", "confidence": 0.91 },
    { "label": "glass", "confidence": 0.06 },
    { "label": "metal", "confidence": 0.03 }
  ],
  "recyclable": true,
  "disposal_instructions": "Rinse, crush lightly, and place in the blue plastics recycling bin.",
  "sdgs": ["SDG 12", "SDG 11"],
  "source": "mobilenetv3",
  "points_earned": 10
}
```

### `GET /api/resources/forecast`
Query: `?resource=energy|water&days=14`  
Response:
```json
{
  "resource": "energy",
  "data_source": "synthetic_campus_demo",
  "dates": ["2027-01-01", "..."],
  "actual": [1240, 1180],
  "predicted": [1210, 1205],
  "anomalies": [{ "date": "2027-01-03", "value": 1620, "expected": 1220, "note": "Spike > 20% above forecast" }],
  "metrics": { "mae": null, "rmse": null, "r2": null },
  "shap_features": [{ "feature": "occupancy_index", "importance": 0.42 }]
}
```
*(Metric values remain `null` until populated directly by Member 2's reproducible evaluation script!)*

### `POST /api/carbon/estimate`
Request: `{ "user_id": 1, "transport_km_day": 12, "transport_mode": "matatu", "electricity_kwh_month": 90, "diet": "mixed", "waste_recycled_pct": 40 }`  
Response: `{ "total_kg_co2e_month": 112.4, "breakdown": { "transport": 41.2, "energy": 32.0, "diet": 29.8, "waste": 9.4 }, "rating": "moderate", "tips": ["..."], "sdgs": ["SDG 13", "SDG 12"], "points_earned": 15 }`

### `GET /api/gamification/profile`
Query: `?user_id=<int>`  
Response: `{ "display_name": "...", "points": 85, "level": "Eco Explorer", "badges": [], "leaderboard": [] }`

### `GET /api/dashboard/summary`
Response: Aggregated KPIs for the Institutional Sustainability Dashboard (`data_source_flags`, resource totals, waste scans by class, average pre/post delta, total delegate CO₂e logged, and SDG 4/6/7/9/11/12/13 indicator cards).
