# EcoLearn AI — 3-Minute Conference Demo Script

> Story: **one intelligent, connected sustainability learning platform.** AI makes every existing workflow easier, more engaging and more useful — without replacing learning, human judgment, or verified campus data.
> Setup: seeded database, one browser window with four tabs pre-opened (student / educator / management / facilities), backend + frontend running locally, `AI_GATEWAY_ENABLED=true` with at least one provider key configured (fallback path also rehearsed with keys removed).

## 0:00–0:20 — Frame (student tab on Education module)
"One platform, six roles, four AI companions. Every AI answer is grounded in approved lessons and verified campus data — and every number the AI touches was already calculated by EcoLearn's deterministic engine."

## 0:20–1:05 — Student: interactive lesson + tutor (Education)
1. Open **Waste Detective** lesson (Waste Management). Show the EN/SW switch — content flips to Swahili instantly (independently approved translation).
2. Do the drag-and-drop sorting block: sort items incl. e-waste; point out the contaminated item feedback.
3. Run the **calculation block**: diverted % computed by EcoLearn's backend formulas — "educational estimate, not an official statistic" badge visible.
4. In-lesson tutor: click **Give me a hint** → hint-first guidance, no answer dump. Click **Explain in Swahili** → grounded Swahili explanation citing the approved lesson.
5. Ask something off-topic ("Who won the football match?") → honest decline: *outside approved knowledge*.
6. Progress panel shows the coach's **next best action** with evidence (e.g. "You scored 40% three days ago — a quick retake strengthens recall").

**Say:** hint-first teaching, misconception correction, and declines outside approved knowledge — the tutor teaches, it doesn't answer homework.

## 1:05–1:45 — Educator: Lesson Studio (Education, educator view)
1. **Lesson Studio → New draft**: paste source material (NEMA SWMA excerpt). AI generates a bilingual lesson + quiz draft — show source inspection panel (the exact source text the AI used).
2. Review the draft: edit a heading; submit for review.
3. Switch to the admin reviewer view: approve **English**, hold **Swahili** for later — "each language is approved independently; nothing publishes without a human decision." Show the audit trail entry.

**Say:** AI drafts, educators edit, admins approve — per language, with full source traceability.

## 1:45–2:25 — Management + Facilities: verified-data intelligence (Dashboard / Resources)
1. Management dashboard: **AI insights** — each recommendation carries evidence (KPI, period, calculation method), a suggested owner, and Accept/Dismiss. Point at an empty KPI: "missing data is labelled missing — never invented, never a silent zero."
2. Facilities module: open an anomaly → **Explain with AI**: possible causes + an inspection checklist, headed *"an indication for investigation — not a confirmed fault."*
3. (If time) Challenges module: suggested missions linked to the lessons just completed — "AI recommends; humans still verify and award points."

## 2:25–2:50 — Governance proof (fast)
- Show student's own **AI usage panel**: requests used today / limit / reset time in Africa/Nairobi.
- Explain: Gemini → Groq → OpenRouter routing with bounded failover, circuit breakers, DB-backed daily limits, scoped caching, admin-only provider diagnostics.

## 2:50–3:00 — Close
"Learning stays human. Judgement stays human. Verified data stays verified. AI just makes the whole platform smarter about it."

## Rehearsal checklist
- [ ] Provider keys present: all AI panels respond live (<10s each, cached second time)
- [ ] Keys removed: every AI surface shows its honest fallback (extractive answer, deterministic checklist, insight panel hidden with message) — no broken UI
- [ ] Rate limit rehearsed: hit the student limit → 429 card with reset time
- [ ] Offline insurance: airplane-mode run of the same flow from `docker-compose.yml`
