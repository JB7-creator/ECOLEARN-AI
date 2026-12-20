# EcoLearn AI — Step-by-Step Build, Reuse & Logic Verification Playbook

> **Purpose:** Don't reinvent the wheel, don't jump ahead blindly, and verify every single piece of logic before moving to the next step.  
> **For:** Team of 3 (and coding agents) building against `docs/PRODUCT_SPEC.md` and `docs/ARCHITECTURE.md`.

---

## 1. Reuse First (Save 70% of Build Time)

Instead of building boilerplate or training from scratch, reuse these verified open-source building blocks (verify each license and primary source before production/publication):

| Need | Reuse This (Proven & Free) | What We Build Custom |
|---|---|---|
| **App Skeleton & Auth Pattern** | Patterns from [`fastapi/full-stack-fastapi-template`](https://github.com/fastapi/full-stack-fastapi-template) (React + TS + Vite + Tailwind + shadcn/ui + FastAPI + Alembic + PostgreSQL + Pytest + OpenAPI TS client + CI) | Our 6-role RBAC, immutable same-tx `audit_logs`, private `storage.py`, and domain modules |
| **Waste Classifier Model & Data** | [`garythung/trashnet`](https://github.com/garythung/trashnet) (~2,500 images: `cardboard`, `glass`, `metal`, `paper`, `plastic`, `trash`) + `torchvision.models.mobilenet_v3_small` transfer learning; optional [`pedropro/TACO`](https://github.com/pedropro/TACO) samples for cluttered real-world scenes | Fine-tune on TrashNet + local Kenyan bottle/can/paper photos, temperature scaling + top-2 margin check, MNUC configurable disposal rules & separate recovery tracking |
| **Kenya Carbon Emission Factors** | Official **Kenya EPRA** electricity grid factor (verify primary EPRA report PDF before locking! Recent summaries report ~`0.048–0.055 kg CO₂/kWh` location-based due to Kenya's renewable mix, vs. much higher CDM marginal baselines like ~`0.629 kg CO₂e/kWh`); supplement transport/waste factors from **UK DESNZ/DEFRA** or **IPCC** with exact year & source citation | Versioned `emission_factors` table, pure-Python deterministic `formulas.py`, `assumptions_json` snapshot & transparent UI display |
| **UI Components & Charts** | `Tailwind CSS` + `shadcn/ui` + `Recharts` + `lucide-react` | `TraceabilityBadge`, `EmptyDataState` (never silent `0`), `SyntheticDataBanner`, camera/capture upload widget |
| **Grounded Learning Assistant** | **PostgreSQL built-in `tsvector` + `GIN` full-text search** over approved lessons (zero extra vector DB needed!) | Strict `is_approved = true` filter + verified `lesson_id` citation check + deterministic extractive fallback |
| **OpenAPI Type Safety** | `openapi-typescript` (auto-generates `frontend/src/api/schema.d.ts` from FastAPI's `/openapi.json`) | Zero manual duplicate TypeScript DTOs! |

> **Important Source Rule:** Before locking any emission factor into `seed.py` or citing it in the Dec 30 EOI / research paper, **Member 2 must download and cite the primary official PDF/table** (year, unit, geography, scope, and URL).

---

## 2. Where We Start Right Now (While PostgreSQL Installs)

You do **NOT** have to wait for PostgreSQL to finish installing to make progress today. Do these 3 safe things immediately:
1. **Assign roles** in `docs/TEAM_WORKFLOW.md` (names + GitHub handles for Member 1, 2, 3).
2. **Member 2 (parallel right now):** Download TrashNet + look up primary EPRA/DEFRA factor PDFs + draft `ml/waste/train_mobilenet.py` and `ml/resources/generate_synthetic_data.py`.
3. **Scaffold Step 1 & Step 2 code** (`backend/` modular monolith + `frontend/` React+TS shell + `ml/` folders) so the instant PostgreSQL finishes installing, we run **one command** (`alembic upgrade head && python seed.py`) and verify live!

---

## 3. Slow-by-Slow Build Plan: Every Module's Exact Logic & Verification Check

> **Golden Rule:** Never start Step `N+1` until Step `N` passes its **Verify Check** cleanly.

### Step 1 — Core Foundation (`auth`, `rbac`, `audit`, `storage`, `org`)
- **Logic Built:**
  - `config.py`: loads `.env`; **fails fast** if `APP_ENV != "development"` and default `CHANGE_ME` secrets or `DEMO_MODE=true` are set.
  - `security.py`: hashes passwords (`argon2`/`bcrypt`), issues short-lived JWT (`60m`), and `get_current_user()` **re-reads `users.role` and `users.is_active` from PostgreSQL on every request**.
  - `audit.py`: `log_audit(db, actor, action, entity_type, entity_id, before, after)` writes inside the **same DB transaction**, redacts secrets (`password_hash`, `token`), and Postgres trigger/grants block `UPDATE`/`DELETE`.
  - `storage.py`: saves files under random UUID keys inside `LOCAL_STORAGE_PATH` (never publicly mounted!). Validates magic bytes (`JPEG`/`PNG`/`WEBP`), size cap (`5 MB`), strips EXIF/GPS after `ImageOps.exif_transpose()`.
  - `seed.py`: idempotent seed of 1 MNUC institution, sample buildings/departments, 6 roles, and dev bootstrap admin from `.env`.
- **Verify Before Moving On:**
  - `GET /api/health` returns `200` with real DB status.
  - Self-register always assigns `role="student"` (even if payload sends `"admin"`).
  - Deactivating a user blocks their still-unexpired JWT immediately (`401`).
  - Running `seed.py` twice creates **zero duplicate rows**.

### Step 2 — Frontend Shell & OpenAPI Contract Freeze
- **Logic Built:**
  - Generate `openapi.json` from FastAPI → run `npx openapi-typescript` → commit `frontend/src/api/schema.d.ts`.
  - Build React + TS login screen, role-based router/sidebar showing all 6 modules, `EmptyDataState` ("No data yet" — never `0`), `TraceabilityBadge` (source + period + method), and `SyntheticDataBanner`.
- **Verify Before Moving On:**
  - `npx tsc --noEmit && npm run build` passes with zero errors.
  - Logging in as `student` hides Admin/Facilities/Waste/Management routes — **and** calling those APIs directly still returns `403`.

### Step 3 — Module 4: Carbon Footprint Calculator *(Quickest End-to-End Win!)*
- **Why Build M4 First?** Pure deterministic math — **zero ML training wait**, immediately proves React → FastAPI → PostgreSQL → UI works end-to-end!
- **Exact Logic (`backend/app/modules/carbon/formulas.py`):**
  - `transport_kg = transport_km_day * days_in_period * factor(mode)`
  - `electricity_kg = electricity_kwh_month * factor(grid_region="KE")`
  - `waste_kg = waste_kg_month * (1 - recycled_fraction) * factor(landfill_vs_diverted)`
  - `diet_kg = days_in_period * factor(diet_type)`
  - `total_kg_co2e = sum(...)` rounded cleanly; **every calculation stores snapshot `factor_value_used`, `factor_version`, `source_citation`, `formula_version`, and `assumptions_json`**.
  - Recommendations generated deterministically from the **largest contributor category** (e.g., transport > 50% → public transit/carpool/active travel tips).
  - Scope check: `individual` (any authenticated user, owner-scoped) vs `institutional` (`facilities_staff`, `management`, `admin` only).
- **Verify Before Moving On:**
  - `pytest` unit tests match hand-calculated expected `kg CO₂e` to 4 decimal places.
  - Adding a new version of an emission factor does **not** alter previously saved `carbon_calculations`.
  - Student A cannot view Student B's carbon history (`403`/empty).

### Step 4 — Module 1: Sustainability Education & Grounded Assistant
- **Exact Logic:**
  - Curated topics/lessons with `is_approved=true` and `source_ref` citations (seed initial approved set covering climate change, biodiversity, renewable energy, food security, water conservation, waste management, responsible consumption).
  - Student GET payloads **strip `is_correct`** from quiz options.
  - `POST /assessments/{id}/submit`: grades server-side, stores `assessment_attempts` (`pre` / `post` / `quiz`), updates `user_lesson_progress`, generates rule-based `pathway_items` targeting weak topics (score < 70%).
  - `POST /education/assistant`: runs PostgreSQL `tsvector` search strictly on `lessons WHERE is_approved = true`. Returns grounded snippet + verified `lesson_id` citations (or clearly declines *"I don't have an approved EcoLearn lesson covering that yet"*).
  - `GET /education/cohort-progress`: restricted to `educator` & `admin`.
- **Verify Before Moving On:**
  - Inspect network payload for student quiz — zero `is_correct` field leaked!
  - Pre-test + post-test delta computes accurately.
  - Off-topic assistant query returns polite decline (no invented facts).
  - `educator` can view cohort progress but gets `403` on `/api/analytics/dashboard`.

### Step 5 — Module 2: AI Waste Classification & Staff Recovery
- **Exact Logic:**
  - Training (`ml/waste/train_mobilenet.py`): transfer-learn `MobileNetV3-Small` on TrashNet (+ clean Kenyan indoor photos if collected). Export `.pt` (gitignored), `labels.json`, `preprocess_config.json`, held-out **Precision, Recall, F1, Confusion Matrix**, and temperature-scaled **ECE** to `ml/eval/waste_eval.json`.
  - Inference (`backend/app/services/waste_cv.py`): load once in FastAPI `lifespan` with `weights=None`. Run in **sync `def` endpoint**. Apply `ImageOps.exif_transpose()`, resize/normalize per `preprocess_config.json`, compute calibrated confidence & `top2_margin = top1 - top2`. Flag `needs_human_review = true` if `confidence < 0.65` OR `top2_margin < 0.15`.
  - Missing model file → `/api/health` shows `unavailable`, `/api/waste/classify` returns **`503`** (never fake guesses!).
  - Configurable `waste_disposal_rules` keyed by `category_key` matching `labels.json`.
  - Frontend: **both** `getUserMedia()` webcam **and** `<input type="file" accept="image/*" capture="environment">` (works on HTTP LAN mobile!).
  - Staff tracking: separate `waste_collections` and `waste_recovery_records` (`weight_kg > 0` + DB `CHECK`: cannot be marked verified without `evidence_storage_key`!).
- **Verify Before Moving On:**
  - Held-out `waste_eval.json` exists and reports real metrics.
  - Blurry/blank/non-waste photo triggers `needs_human_review = true`.
  - Removing model file returns `503` cleanly without crashing FastAPI.
  - `student` gets `403` calling `/waste/collections` or `/waste/recovery`.
  - Recovery record without evidence fails DB/API check (`400`/`422`).
  - Upload rejects non-image disguised as `.jpg` (magic-byte check!) and >5 MB files.

### Step 6 — Module 3: Water & Electricity Management
- **Exact Logic:**
  - `meters` table defines `unit` (`m3`/`L`/`kWh`), `reading_kind` (`cumulative` | `interval_delta`), `building_id`.
  - `POST /api/resources/readings` (`facilities_staff`, `admin` only): stores `recorded_at` in UTC, enforces `UNIQUE(meter_id, recorded_at)`. If `cumulative`, rejects value `< previous_value` unless `is_meter_reset=true`; computes `delta_value` deterministically.
  - Bad reading correction: non-destructive `POST /readings/{id}/void` + replacement reading + same-tx `audit_logs`.
  - **Tiered intelligence (`forecasting.py`):**
    - `< 14` daily buckets (`Africa/Nairobi`): return `status="insufficient_history"`
    - `14–59` daily buckets: rolling **IQR / MAD / z-score** anomaly check (status = `open_investigation`, **never** "confirmed leak")
    - `≥ 60` daily buckets: **temporal train/test split** XGBoost (native `.json`/`.ubj` — never `.pkl`!) + **SHAP** feature attribution; save `MAE`, `RMSE`, `R²`, and anomaly P/R/F1 to `ml/eval/resource_eval.json`
  - Every seeded demo reading sets `source_type="synthetic_demo"`.
- **Verify Before Moving On:**
  - Decreasing cumulative reading without `is_meter_reset=true` is rejected (`422`).
  - Injected spike creates an `open_investigation` alert; facilities staff transitions it to `confirmed_issue` / `false_positive` / `resolved`.
  - Meter with only 5 days of readings returns `insufficient_history` (no crash, no fake forecast line!).
  - `student` gets `403` on all meter write/investigate endpoints.

### Step 7 — Module 5: Green Challenge & Gamification
- **Exact Logic:**
  - Admin creates `challenges` with `points_reward` and `allowed_verifier_roles` (e.g., `["waste_staff"]` for recycling campaign, `["educator"]` for quiz campaign).
  - Student submits → `verification_status="self_reported"`, **0 points awarded**.
  - Verification (`POST /submissions/{id}/verify`) runs inside one transaction:
    1. Reject if `submission.user_id == current_user.id` (**ALL roles — zero self-verify!**)
    2. Reject if caller role not in `allowed_verifier_roles` (unless audit-logged `admin` override)
    3. Lock row with **`SELECT ... FOR UPDATE`**
    4. Write `point_ledger` with `UNIQUE(source_type, source_id, user_id)` (prevents double-award race!)
    5. Award eligible `user_badges` + write `audit_logs`
- **Verify Before Moving On:**
  - Student self-verify → `403`. Staff self-verify → `403`. Wrong-domain staff verify → `403`.
  - Calling verify **twice** on the same submission awards points **only once** (`409` or idempotent reject).
  - Leaderboard counts **verified** points strictly separately from `self_reported` submissions.

### Step 8 — Module 6: Institutional Dashboard & Reporting
- **Exact Logic:**
  - `GET /api/analytics/dashboard?start=...&end=...&building_id=...&include_synthetic=false` (`management`, `admin` ONLY — **NOT `educator`**).
  - Every KPI uses the mandatory envelope: `{ key, value | null, unit, status, data_source, period, calculation_method, contains_synthetic_data }`.
  - **Missing data = `null` + informative empty state** (`"no_verified_data"`, `"insufficient_history"`). **Never coerce `null` to `0`!**
  - If `include_synthetic=true` (or `DEMO_MODE=true` includes synthetic readings), `contains_synthetic_data=true` renders an unmistakable amber banner in the UI.
  - `POST /api/reports/export` creates CSV (escaping cells starting with `= + - @ \t \r` to prevent formula injection!), stores privately in `storage.py`, downloads via authenticated `GET /api/reports/{id}/download` with `nosniff` + `attachment`.
- **Verify Before Moving On:**
  - Fresh empty DB shows **"No verified data yet"** cards — zero fake `0 kg` / `0 kWh` numbers!
  - `educator` & `student` receive `403`.
  - CSV cell containing `=CMD|' /C calc'!A0` exports safely prefixed with `'`.

### Step 9 — Full End-to-End Verification & Feature Freeze (Jan 5–9)
- Run **Journeys A–F** end-to-end against clean PostgreSQL.
- Check all **8 Engineering Quality Gates** + **AI Evaluation Gate** JSONs.
- Run responsive check at `1280px` & `390px` (incl. mobile `capture="environment"` camera).
- Test **airplane-mode offline run** (zero internet, zero external CDNs, CPU inference speed acceptable).
- Tag `v1.0-esd2027` on **9 Jan 2027**.

---

## 4. Master Verification Matrix (How We Know Nothing Is Broken)

| Layer | Check Tool | What It Catches |
|---|---|---|
| **DB Constraints** | PostgreSQL + Alembic | Bad cumulative drops, missing recovery evidence, duplicate points, edited audit logs |
| **Business Logic** | `pytest` unit tests | Wrong carbon math, bad grading, wrong `Africa/Nairobi` bucketing, CSV injection |
| **Security & RBAC** | `pytest` negative matrix | Any `student` / wrong-role / self-verify / IDOR leak (must return `403`) |
| **API Contract** | `openapi.json` → `schema.d.ts` drift CI | Frontend & backend falling out of sync |
| **Frontend Quality** | `tsc --noEmit` + `vite build` | Type errors, broken imports, bad null-to-zero coercions |
| **AI & Analytics** | `ml/eval/*.json` scripts | Fake accuracy claims, uncalibrated CV, leaking random splits on time series |
| **Exhibition Safety** | Airplane-mode rehearsal | Hidden CDN fonts, `weights="DEFAULT"` crashes, Wi-Fi failures |
