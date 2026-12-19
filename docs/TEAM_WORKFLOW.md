# EcoLearn AI — Team of 3 Workflow & Operating Manual

**Repository:** `https://github.com/JB7-creator/ECOLEARN-AI`  
**Branch Protection Goal:** Keep `main` **always runnable and demo-safe**.

---

## 1. Team Assignments (Fill In Names on Day 1)

| Lane | Assigned Member | Folder Ownership | Core Responsibilities |
|---|---|---|---|
| **Member 1 — Frontend, UX & Visualization Lead** | _TBD_ | `frontend/` | Bootstrap 5 PWA shell, role switcher, Education/Quiz UI, live Camera/Upload Waste UI, Carbon UI, Badges/Leaderboard UI, Institutional Chart.js + SHAP Dashboard, printable report, Scientific Poster layout |
| **Member 2 — AI / ML, Computer Vision & XAI Lead** | _TBD_ | `ml/` | Waste dataset prep & MobileNetV3-Small training/eval (`Precision/Recall/F1`, confusion matrix), labeled synthetic campus dataset, XGBoost/Scikit-learn forecast + `MAE/RMSE/R²`, SHAP feature importance export, disposal & recommendation rules |
| **Member 3 — Backend, Database, DevOps & EOI Lead** | _TBD_ | `backend/`, `docs/` | FastAPI routers, SQLAlchemy/MySQL schema + SQLite dev toggle, `seed.py`, `ai_service.py` integration, cloud deployment + offline `start_demo.bat`, **EOI submission (Dec 30)**, Brochure/QR, 2-min demo video, SUS survey & booth script |

---

## 2. Git & Branching Rules (Zero Merge Chaos)

1. **Never push unfinished or broken work directly to `main`.**
2. Create short-lived branches per task using clear prefixes:
   - `feat/fe-<task>` (e.g., `feat/fe-waste-camera`)
   - `feat/ml-<task>` (e.g., `feat/ml-mobilenet-v1`)
   - `feat/be-<task>` (e.g., `feat/be-carbon-router`)
   - `docs/<task>` (e.g., `docs/eoi-final`)
   - `fix/<task>` (e.g., `fix/cors-mobile-camera`)
3. **Pull before starting work:** `git checkout main && git pull origin main`
4. **Small Pull Requests (every 1–2 days):** At least 1 teammate glances at the PR before merging to `main` (checks it doesn't break `/api/health` or another person's folder).
5. **Commit hygiene:**
   - **NEVER commit** `.env`, API keys, passwords, raw image datasets, or multi-hundred-MB scratch checkpoints unless tracked cleanly.
   - Commit **reproducible code + compact evaluation JSONs** (`ml/eval/*.json`) so everyone can verify metrics.
6. **Contract changes:** If an endpoint payload changes, update `docs/ARCHITECTURE.md` **in the same PR** and tag both affected teammates.

---

## 3. Daily Sync Rhythm (10 Minutes Max)

Every day (in person, Google Meet, or WhatsApp voice/text):
1. **Done since yesterday:** 1–2 bullet points linked to commits/PRs.
2. **Next 24 hours:** The exact Deliverable/File I'm touching.
3. **Blockers:** Flag anything stuck for **> 60 minutes** immediately so we pair and unblock.

---

## 4. Definition of Done (DoD)

A feature is only marked **Done** when:
- [ ] Works end-to-end against `main` with no console/server errors.
- [ ] Uses real backend responses (or clearly labeled fallback/synthetic flags — never silent fake claims).
- [ ] Verified on both **desktop (`1280px+`)** and **mobile (`390px`)** widths (for UI tasks).
- [ ] Includes setup/test notes if a new dependency or `.env` key was added.
- [ ] Any ML metric reported comes straight from a committed evaluation script output.

---

## 5. Key Governance Dates

- **20 Dec 2026:** Verify official ESD World Conference 2027 concept note & exhibition guidelines.
- **28 Dec 2026:** Internal + Supervisor EOI review (screenshot prototype v0.1).
- **30 Dec 2026:** **Submit Expression of Interest (EOI).**
- **09 Jan 2027:** **STRICT FEATURE FREEZE.** After Jan 9, only bug fixes, offline packaging, printed materials, and rehearsal.
- **13–15 Jan 2027:** Exhibition & live demos in Nairobi.

---

## 6. Quick Setup Commands (Once Scaffolded in Sprint 0)

```bash
# Clone the repo
git clone https://github.com/JB7-creator/ECOLEARN-AI.git
cd ECOLEARN-AI

# Create feature branch
git checkout -b feat/fe-initial-shell

# Copy environment template (never commit .env!)
cp .env.example .env
```
