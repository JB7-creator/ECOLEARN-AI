# EcoLearn AI — Feature Status & Roadmap (Ground Truth)

**Updated:** 2026-12-24 · **Branch:** `feature/ai-layer` · **Authoritative source:** `docs/PRODUCT_SPEC.md` (§3 modules, §9 journeys A–F), `docs/MVP_PLAN.md` (ESD World Conference 2027, Nairobi, 13–15 Jan; EOI due 30 Dec 2026).

Purpose: one honest page stating what exists, what is verified, and what remains — per module and per role. Status markers: ✅ **live/verified** (test or live E2E evidence) · 🟡 **built, needs verification or polish** · ❌ **missing**.

---

## 1. Platform snapshot (verified today)

| Layer | State | Evidence |
|---|---|---|
| Backend tests | ✅ 265/265 pass on committed tree | isolated worktree run, 2026-12-24 |
| Frontend build + typecheck | ✅ green | isolated worktree run, 2026-12-24 |
| Live Supabase (PostgreSQL 16) | ✅ migrated to head `0004`; 21 lessons / 42 translations / 22 assessments / 64 questions / 5 challenges seeded; RLS on all 6 AI tables | read-only live checks |
| AI layer live | ✅ grounded tutor w/ citations, Swahili retrieval+tutor, off-topic decline, coach, usage limits (Nairobi reset) | live E2E smoke vs real Gemini |
| Demo data (labeled) | ✅ 4 meters, 364 readings (100% `synthetic_demo`), 5 detector-found anomalies (open), 252 collections, 216 recoveries, per-demo-user attempts/submissions | live read-only count check |
| 5 demo accounts (all roles) | ✅ provisioned + rotated | `scripts/create_test_users.py` output |
| Deploy | 🟡 Railway fixed (`railway.toml`→`backend/Dockerfile`), **awaiting PR merge**; Vercel auto | `railway.toml`, `.dockerignore` |
| **Round-2 live spec-journey tests** | ✅ journeys A–F verified live (2026-12-24) — see `docs/ai-layer/VERIFICATION.md` | carbon deterministic (factors+version+citation), reading→series loop, ledger honesty, 6 denials, admin validation, studio per-language approval |
| **Studio AI drafting (demo flagship)** | ✅ FIXED + live-verified (prompt contract + 5500 tokens + 75s timeout; Railway needs `AI_REQUEST_TIMEOUT_SECONDS=75`, `AI_FAILOVER_BUDGET_SECONDS=180`) | was 503/422; now 201→submit→approve EN/hold SW |
| **Verified-points farming guard** | ✅ FIXED (409 on second award per user+challenge; test extended) | was farmable via resubmission |

---

## 2. Module status vs spec §3

### M1 — Sustainability Education ✅ (strongest module)
| Spec requirement | Status | Notes / what remains |
|---|---|---|
| Topics→lessons→pathways, bilingual EN/SW | ✅ | 7 topics × 3 lessons; 42 translations (41 approved; showcase `(e-waste-responsibly, sw)` deliberately unapproved for demo) |
| Quizzes/assessments with recorded progress | ✅ | 22 assessments, 64 questions; attempts recorded (14 live incl. demo) |
| Performance-based recommendations | ✅ | Study coach cites evidence (score/date); spaced-review case seeded |
| Grounded AI learning assistant | ✅ | Tutor: citations, hint-first, Swahili simple-language, honest off-topic decline |
| Interactive lesson blocks (sort/calculate) | 🟡 | Block renderer shipped (slice 4); **needs one browser pass** to confirm drag-drop UX |
| **Remains:** badges/certificates (M5 tie-in); LMS integration (optional, spec §8) | ❌ | |

### M2 — AI Waste Classification & Management 🟡
| Spec requirement | Status | Notes / what remains |
|---|---|---|
| CV classification w/ confidence + uncertainty | 🟡 | **Model intentionally untrained** (`ml/waste/mobilenetv3_waste.pt` absent); endpoints fail soft & honestly. Remains: train + held-out **P/R/F1 + ECE** (spec AI gate), temperature scaling, margin check → `needs_human_review` |
| Locally appropriate disposal instructions | ✅ | 7 configurable disposal rules seeded |
| Classified vs actually-recovered distinction | ✅ | Verified evidence chain: collections + 216 recovery records; `point_ledger` untouched by self-reports |
| Staff record collection/handling/evidence | ✅ | waste_staff flows + verification queue |
| **Remains:** model training run; image gallery for demo props | ❌ | |

### M3 — Water & Electricity Management ✅
| Spec requirement | Status | Notes / what remains |
|---|---|---|
| Manual readings (cumulative + interval meters) | ✅ | 4 meters, 364 readings; IoT-ready schema |
| Trends/comparisons | ✅ | Dashboard KPIs non-zero from demo data; weekday/weekend + trend patterns seeded |
| Anomaly detection (indication, not proof) | ✅ | Real production MAD detector found 5 anomalies; AI explainer carries the fixed disclaimer |
| Forecasting "when sufficient history" | ✅ | Honest tiering: `<14d` insufficient_history → statistical → XGBoost tier (per MVP plan) |
| **Remains:** SHAP attribution at ≥60d tier (eval artifact for report) | 🟡 | |

### M4 — Carbon Footprint Calculator 🟡
| Spec requirement | Status | Notes / what remains |
|---|---|---|
| Transport + electricity inputs → kg CO₂e | 🟡 | Module + deterministic `formulas.py` exist (MVP plan PR scope); **live API verification in test Round 2** |
| Versioned emission factors, assumptions shown | 🟡 | Append-only `emission_factors` in schema; verify exposure in API response |
| History + comparisons + reduction advice | 🟡 | Verify live; advice must cite factors, never LLM-invented numbers |

### M5 — Green Challenges & Gamification 🟡
| Spec requirement | Status | Notes / what remains |
|---|---|---|
| Challenges/campaigns, admin management | ✅ | 5 curriculum-grounded challenges seeded; evidence-based verification |
| Participation tracking, self_reported vs verified | ✅ | Universal no-self-verify; points **only** on verified (ledger empty pre-verification — correct) |
| Transparent rule-based points | 🟡 | `point_ledger` table exists (0 rows); rules need surfacing in UI |
| Badges, certificates, leaderboards | ❌ | **Biggest UX gap for judges** — design in progress (UX strategy workstream) |

### M6 — Institutional Sustainability Dashboard ✅
| Spec requirement | Status | Notes / what remains |
|---|---|---|
| Integrated KPIs (water/electricity/waste/learning) | ✅ | Non-zero from demo data; `contains_synthetic_data` envelope while `DEMO_MODE=true` |
| Traceable source/period/method; no silent zeroes | ✅ | Envelope-level labeling; missing ≠ 0 (live-verified) |
| AI insights: what changed + how to solve | ✅ | Refresh → proposals → accept/dismiss (real Gemini, grounded in DB facts) |
| Reports/export for admin+management | 🟡 | CSV export (formula-escaped) per cut-line; PDF deferred |
| Filters (dates/buildings/departments) | 🟡 | Verify breadth in browser pass |

---

## 3. Role journeys vs spec §9 (tested live)

| Journey | Role | Status | Evidence / gap |
|---|---|---|---|
| A — learn→assess→result→recommendation | student | ✅ | live smoke; Round 2 re-checks recommendation evidence |
| B — waste image→classification→instructions | student | 🟡 | honest fail-soft verified conceptually; Round 2 tests disposal-rules path |
| C — staff records reading→trend→alert | facilities_staff | 🟡 | data live; Round 2 does the POST-reading loop |
| D — activity→formula CO₂e→assumptions | any | 🟡 | Round 2 verifies determinism + factor exposure |
| E — join→self_report→verify→points | student→waste_staff | ✅ | verification + no-self-verify live; Round 2 checks ledger post-verify |
| F — management dashboard→traceable KPIs | management | ✅ | live: KPIs non-zero, synthetic labeled, insights decisioned |

Cross-role RBAC denials: ✅ enforced server-side (negative pytest matrix + live 403 checks).

---

## 4. What remains — priority order (to 15 Jan 2027)

**P0 — before EOI (30 Dec) & demo:**
1. Merge PR #7 → Railway healthy → Vercel live (user; env vars done).
2. Round-2 live test of journeys B/C/D + point-ledger honesty + per-language approval (agent).
3. Browser (Playwright) pass on student lesson blocks + dashboard + auth page at 1280px/390px.
4. Fix anything Round 2 finds; re-run gates; push.

**P1 — before exhibition (9 Jan feature freeze):**
5. Train MobileNetV3 waste model (user's machine, `ml/` stays local) + eval JSONs (P/R/F1/ECE) → unblocks Journey B demo with physical props.
6. Gamification surfaces: verified-points ledger in UI, badges (curriculum-grounded), class leaderboard (group-kind, no shaming), certificate generator (print CSS).
7. Admin "People & access" UI (backend exists + audited; UI missing — ROLE_ASSIGNMENT_MVP_PLAN).
8. SUS usability pilot (5–10 peers, consent rules) → number for the report.

**P2 — quality/report:**
9. PDF report export; SHAP artifact; poster + 2-min video + brochure + QR (7 exhibition materials tracker in MVP_PLAN §4).

---

## 5. Honest limitations (say these BEFORE judges find them)

- Waste CV model untrained → every classification surface fails soft & honestly (by design, rehearsed in demo script fallback).
- Demo institution data is labeled synthetic (`synthetic_demo` + banner) — traceability is the feature, not a bug.
- Lesson Studio AI drafts require educator edit + admin per-language approval before publish — nothing auto-publishes.
- Single-institution tenancy today; multi-institution onboarding not implemented (documented in ROLE_ASSIGNMENT_MVP_PLAN).
