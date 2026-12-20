# EcoLearn AI — Deep Assessment of Reference GitHub Repositories

**Date:** 19 December 2026
**Purpose:** Evidence-based evaluation of the 5 candidate GitHub repositories proposed during research — separating verified, permissively licensed engineering assets from unavailable or un-licensed repos.

---

## Summary Decision Table

| Repository | Status & License | Verdict | Exact Role in EcoLearn AI |
|---|---|---|---|
| **[`Nixtla/statsforecast`](https://github.com/Nixtla/statsforecast)** | Active · **Apache 2.0** (Python + C++ `coreforecast`) | **ADOPT (Core M3)** | Statistical time-series baseline & prediction intervals (`SeasonalNaive`, `AutoETS`, `MSTL`) for `14–59d` anomaly detection and mandatory benchmark against `XGBoost` at `>=60d`. |
| **[`fastapi/full-stack-fastapi-template`](https://github.com/fastapi/full-stack-fastapi-template)** | Active · **MIT License** | **ADOPT PATTERNS** | Reuse Alembic migration workflow, Docker/Traefik HTTPS proxy pattern, GitHub Actions Pytest/Playwright CI, and OpenAPI TS client generation. Keep our stricter SQLAlchemy 2.0 modular monolith & DB-checked 6-role RBAC. |
| **[`pedropro/TACO`](https://github.com/pedropro/TACO)** | Verified · **CC BY 4.0** (requires attribution) | **ADOPT DATASET (Mapped)** | Use ~1,500 real-world cluttered litter images as **robustness / out-of-distribution test & fine-tuning augmentation** after remapping its 60 fine classes (28 super-categories) to EcoLearn's 6–8 campus categories. |
| **`OpenWaste` (Concordia University org)** | Real academic capstone org (`Open-Waste`, `waste-detection`, `openwaste-dataset`) · **No explicit root OSS license found** | **STUDY UX ONLY (Do NOT copy code/weights)** | Borrow conceptual ideas for campus waste sorting UX and local bin-mapping workflows; do not redistribute code or model weights without written permission. |
| **`cai-victor/campus-waste-sorting-assistant`** | **Not found publicly** (private, deleted, renamed, or invalid URL) | **SKIP** | Do not depend on unavailable or unverified repositories. |

---

## Detailed Findings & Engineering Integration

### 1. `Nixtla/statsforecast` (High-Value Upgrade to Module 3)
- **Why it beats a hand-rolled z-score:** Real campus water & electricity consumption has strong **day-of-week** (weekends vs. lecture days) and **intra-day** cycles. A flat rolling z-score flags normal Monday mornings as "leaks."
- **How we integrate it (`backend/app/modules/resources/forecasting.py`):**
  - `< 14` daily buckets (`Africa/Nairobi`): return `status="insufficient_history"` (no fake chart).
  - `14–59` daily buckets: run **`SeasonalNaive`** + **`AutoETS`** (weekly `season_length=7`) with **`level=[95]`** prediction intervals. Readings outside the 95% band open an `open_investigation` alert — with a transparent statistical interval explanation. *(Graceful IQR/MAD fallback when `statsforecast` package is absent in slim test environments.)*
  - `>= 60` daily buckets: run **`MSTL` + `AutoETS`** statistical baseline **alongside** temporal-split **`XGBoost` (`.json`/`.ubj`) + `SHAP`**. Only promote `XGBoost` predictions when its held-out `MAE`/`RMSE` actually beats `SeasonalNaive`!
- **License & Ops:** Apache 2.0, CPU-only C++ speed, zero GPU needed.

### 2. `pedropro/TACO` (CC BY 4.0 — Real-World Litter Robustness)
- **Strengths:** COCO-format polygon annotations in messy real-world settings (roads, grass, shadows, outdoor bins) — fixes the studio-background bias of TrashNet.
- **Limitations to mitigate explicitly:**
  - Only ~1,500 core images across 60+ fine classes → severe class imbalance.
  - Crowdsourced additions can have inconsistent labels; small/occluded litter degrades accuracy.
- **How we use it:**
  - **Never** train a raw 60-class classifier on TACO.
  - Apply a documented class-mapping table collapsing TACO super-categories into EcoLearn's campus `category_key`s (`plastic`, `paper`, `cardboard`, `metal`, `glass`, `general_waste`), use it **first** as an **out-of-distribution robustness test set** (reported separately in `ml/eval/waste_eval.json`), and cite Proença & Simões under **CC BY 4.0**.

### 3. `fastapi/full-stack-fastapi-template` (MIT — Ops & Contract Standard)
- **Adopt:** `backend/alembic/` migration convention, Docker multi-stage build + healthchecks, Traefik auto-HTTPS option for self-hosted VPS, GitHub Actions CI (`pytest`, `tsc --noEmit`, `vite build`, OpenAPI drift check), and generated TypeScript API client.
- **Deliberately keep custom:** SQLAlchemy 2.0 (instead of mixing SQLModel DTOs with raw DB triggers), provider-agnostic JWKS/Supabase Auth + **DB-checked 6-role RBAC**, same-tx immutable `audit_logs`, universal `no_self_verify`, and Dual-Tier `StorageRouter` (Cloudinary `authenticated` + Cloudflare R2).

### 4. `OpenWaste` (Concordia University)
- **Reality check:** Capstone organization (`Open-Waste`, `waste-detection`, `openwaste-dataset`) associated with Zero Waste Concordia. Broad Concordia Open Data uses CC BY 4.0, **but individual capstone repos do not consistently include an explicit root MIT/Apache license.**
- **Rule:** Treat strictly as architectural/UX inspiration (bin-mapping, student-facing sorting cards) — **zero code or weight copying**.

### 5. `cai-victor/campus-waste-sorting-assistant`
- **Reality check:** Not publicly indexed or accessible on GitHub (looks like a private/deleted/hallucinated link). Removed from all planning dependencies.
