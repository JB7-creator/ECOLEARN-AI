# EcoLearn AI — Pitch & Judges Strategy (ESD World Conference 2027)

**Event:** UNESCO ESD World Conference, Nairobi, 13–15 Jan 2027 · "Learning in action. Shaping our future" · adopts the **Nairobi Consensus** · first ESD world conference in the Global South.
**Sources:** `docs/PRODUCT/BUSINESS.md` (full research brief with URLs); demo flow lives in `docs/ai-layer/DEMO_SCRIPT.md`.

---

## 1. The one-line pitch

> **"We measure what we teach."** One bilingual platform where sustainability *learning* (human-approved lessons, EN/Kiswahili) meets campus *operations* (metered water, electricity, waste) — with verified data and AI that never invents a number.

## 2. Why this wins: mapped to the documented judging criteria

UNESCO-Japan Prize criteria (best public proxy for ESD juries): **Transformation, Integration, Innovation + evidence of results, replicability**. The Greening Education Partnership's Green School standard = **whole-institution approach** (teaching + facilities + governance + community).

| Judging criterion | EcoLearn AI evidence to show |
|---|---|
| Transformation | Students earn points **only from staff-verified** actions; educator owns content via AI-drafted, human-approved Lesson Studio |
| Integration (economy–society–environment) | 6 modules in one platform: learning ↔ metering ↔ waste ↔ carbon ↔ challenges ↔ dashboard (spec §1: not a disconnected app) |
| Innovation | Governance-grade AI: grounded answers with citations, per-language human approval, deterministic carbon (LLM can't invent emissions), DB-backed usage limits, honest declines |
| Evidence of results | Traceable KPIs (source + period + method), synthetic data *labeled*, real anomaly case with AI investigation checklist, pilot data pack (P0 below) |
| Replicability | 2-week onboarding sheet: smartphone + meters + seed → any campus; multi-tenant by design |

Whole-institution mapping: teaching (M1) + facilities/operations (M2/M3) + governance (M6 dashboard, audit trails, role RBAC) + community (M5 challenges). Four of five ESD priority action areas are literally features.

## 3. The three core claims (say in this order — the "securely win" spine)

1. **"We measure what we teach."** Sixty percent of the Green School standard is software-shaped; we built that software in English and Kiswahili at a Kenyan university college.
2. **"Verified, not self-reported."** Every point earned is verified by staff, every KPI exposes its source and period, missing data is labeled missing — never invented. (Direct answer to Deedster/JouleBug-class competitors' self-reporting weakness.)
3. **"Our AI never invents numbers."** Grounded in approved sources with a human approval trail; deterministic emission factors; usage-capped. *"Sustainability education that fakes data teaches the wrong lesson."*

## 4. 3-minute demo — changes to `DEMO_SCRIPT.md`

Keep the existing script structure (it's strong). Insert/adjust:

- **0:00 frame** → add one sentence: *"…and it runs on live campus data — the anomaly you'll see is real."*
- **Student section**: keep EN→SW flip, drag-drop, tutor hint, off-topic decline. Add the **coach evidence moment**: "scored 40% three days ago — a quick retake strengthens recall" (already in script; make sure the seeded <70% attempt is fresh that morning).
- **Management section**: show ONE insight end-to-end: KPI → evidence (period + method) → suggested owner → **Accept** → then facilities' anomaly → **Explain with AI** with the *"indication for investigation — not a confirmed fault"* header. This is Journey F + the disclaimer = integrity in 30 seconds.
- **Close (2:50)** → replace generic close with claim #3 (AI never invents numbers) + the Kenya impact line (see BUSINESS.md §7).
- **Rehearse the fallback path** (keys removed) exactly as the script's checklist says — judges respect graceful degradation more than magic.

## 5. Artifacts checklist (booth + materials tracker)

| # | Artifact | Status target |
|---|---|---|
| 1 | Live web prototype (Railway+Vercel; offline docker-compose backup) | 9 Jan freeze |
| 2 | Scientific poster (metrics: usage caps, anomaly detection, eval JSONs) | 10 Jan |
| 3 | Live AI waste classification + physical props | needs model (P0 #5 in FEATURE_STATUS) |
| 4 | Interactive dashboard w/ traceable KPIs, synthetic banner | ✅ live |
| 5 | 2-minute video (screen + voice, 1080p) | 11 Jan |
| 6 | Brochure + QR (links to live demo + this repo's docs) | 10 Jan |
| 7 | Technical & evaluation report (PDF) — include SUS pilot result | 11 Jan |

**Evidence pack (the single most powerful leave-behind):** printed audit trail (student question → cited approved source → educator/admin approval record); one real campus anomaly case in shillings (EPRA tariff × kWh); documented emission-factor table; 20 sample Swahili Q&A pairs with citations; replicability sheet.

## 6. Red flags judges will punish (avoid all)

- Claiming "AI" where it's rules — say *rule-based recommendation engine* (spec §4 already does).
- Inventing impact numbers — always "pilot at one college, n=our campus".
- Implying legal compliance — say **"compliance-ready"**, never "compliant" (NEMA EPR duties sit with producers, not universities).
- Ignoring Kenya Data Protection Act 2019 — one slide line on data posture.
- Chasing the UNESCO-Japan Prize — requires ≥4 years operation; you're after **visibility + Nairobi Consensus momentum + pilot pipeline**, not that prize this cycle.

## 7. After the booth: convert visibility into pipeline

Book 30-min meetings **before 13 Jan** with estates/DVC offices of 3 of the 15 World Bank KDEAP-pilot universities (list in BUSINESS.md §4). Goal: one paid or MoU pilot by Q2 2027. Price-discovery question: *"What annual budget line exists for sustainability reporting?"*
