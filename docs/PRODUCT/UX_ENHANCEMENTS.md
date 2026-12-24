# EcoLearn AI — UX & Gamification Strategy (code-grounded audit)

**Compiled:** 2026-12-24 · **Basis:** read-only audit of `feature/ai-layer`; every claim traces to a cited file. Conference context: ESD World Conference Nairobi 13–15 Jan 2027 (EOI 30 Dec).

## 0. Top 5 by leverage (do these first)

1. **Challenges nav for educator + facilities_staff** — `frontend/src/App.tsx:72–79`: both roles are seeded verifiers and the backend queue allows them, but neither has a nav item, so the flagship verified-points loop **cannot be demoed end-to-end**. *1h, P0, critical.*
2. **Repeat-award guard** — each resubmission of the same challenge gets a new `source_id`, so N verified resubmissions = N× points; the `uq_ledger_award` constraint doesn't catch it. Award at most once per (user, challenge) unless resubmitting a rejected one (`prior_submission_id` chain exists). *4h, P0 — protects the honesty claim under scrutiny.*
3. **Evidence photo upload on challenge submissions** — every seeded challenge demands photo evidence, but the form is a textarea only; storage path + `capture="environment"` pattern already exist in the waste module (`WasteModule.tsx:626–648`). *8h, P0 — makes "evidence required" real.*
4. **Badge case + `GET /api/me/badges` + ledger itemization** — Badge/UserBadge models + auto-award exist; **zero UI anywhere**. *10h, P0–P1 — highest wow-per-hour; converts 21 lessons into visible payoff.*
5. **Staff notifications + bell in staff shell** — NotificationBell is mounted only in `StudentShell.tsx:166`; only 2 notification producers exist (challenge verified/rejected). Verifiers never learn submissions arrived. *6h, P1.*

## 1. Persona audit (condensed — what each role can't do today)

| Role | Blocks & fixes (P0/P1) |
|---|---|
| **Student** | Rejected submissions show no reason in "My submissions" (add `verification_note`, points — 3h, P0); no evidence upload (P0 above); quiz passes earn nothing (see §3 decision flag); Progress page unreachable from bottom nav (`STUDENT_NAV.slice(0,5)` — 1h, P2) |
| **Educator** | No Challenges nav (P0 above); no signal when submissions wait (P1); no challenge→lesson link ("prepare with lesson X" — 6h, P1) |
| **Waste staff** | Same evidence gap (they must *see* photos to verify); no queue filters by domain/age (3h, P1); no "verify & link recovery record" shortcut (6h, P1 — integrity narrative) |
| **Facilities staff** | No Challenges nav (P0); anomaly→challenge bridge ("assign as challenge" from an investigation, still human-verified — 6h, P1); numeric keypad + last-reading delta preview on meter entry (4h, P1) |
| **Management** | Live KPI cards will show honest "No data" on demo day (ledger empty) → **P0 ops task: rehearse a real verified pipeline in staging before the conference** (4h, no code); "verification integrity" summary page (self_reported vs verified counts, avg latency — 6h, P1, exhibits the differentiator) |
| **Admin** | Challenge form lacks deadline field (6h, P1); verifier-role dropdown is single-select though backend takes a list (2h, P2); no challenge templates (3h, P2) |

**REMOVE/HIDE:** nothing needs deletion — no broken routes; every empty state is an intentional honest one. For the demo: keep the synthetic-records toggle default-off and don't flip it on stage.

**DO NOT BUILD:** daily login streaks (rewards a self-marked button; punishes intermittent connectivity), M-Pesa point redemption before verification credibility is established, open-ended chat tutor, AI-generated badge art.

## 2. Gamification build spec (Module 5 — spec promises currently at 0–50%)

**Invariant:** points enter `point_ledger` only through a verified event; AI never awards; completion is idempotent everywhere.

| Mechanic | Design | Effort |
|---|---|---|
| **Point rules** | Challenge verified → `points_reward` (✅ built). Quiz pass ≥70% (server-graded, answers never sent to client) → 10 pts `source_type="assessment_pass"` once per assessment — **decision flag: deterministic grading is stronger evidence than a photo; label ledger entries `verified_by_system` vs `verified_by_staff`. Needs product sign-off** (8h). Lesson completion → 0 pts (self-marked, gameable — feeds badges instead). Waste scans → 0 pts (advisory by design). | 4h (guard) + 8h (quiz) |
| **Badges** | 7 topic badges ("all 3 lessons of topic + quiz pass", system-verifiable): Waste Detective, Water Guardian, Energy Saver, Climate Literate, Biodiversity Ally, Food-Wise, Conscious Consumer. Extend 3 seeded threshold badges (first_verified/eco_champion/campus_steward) + **Field Verified** (3 *distinct* verified challenges) + **Recovery Witness** (verification references a recovery record). Ship EN+SW titles from day one. | 8–10h |
| **Momentum (replaces streaks)** | Trailing-28-day count of *verified* events — "3 verified actions this month", never a resetting flame. Protects honesty + doesn't punish offline users. | 4h |
| **Leaderboards** | P0 "Your standing" band for everyone ("45 verified pts · top 30% this semester"); P1 department leaderboard as progress-toward-collective-target (needs `department_id` on User — small migration); P1 semester window; P2 opt-in display names. | 5h + 12h + 2h |
| **Certificates** | Model exists (`verification_code`) but is a dead table — finish: PDF generation on topic-badge completion, stored via existing StorageRouter, listed in Progress. Physical artifact to hand conference visitors. | 12–16h |

## 3. Kenyan context (mobile, data, connectivity, language)

- Mobile-first is half-done well (bottom nav, ≥40px targets, `capture="environment"`); test target mid-range Android Chrome (no PWA/manifest yet).
- **Data costs:** client-side compress evidence photos to ≤200KB JPEG before upload; lazy-load the progress page like CarbonModule already is (3h, P2).
- **Connectivity:** no offline story today; the clearly-labelled preview mode doubles as conference-wifi insurance (demo stays honest with API down). PWA lesson cache is P2 (16–24h) — lesson blocks are structured JSON, ideal for cache-first.
- **Language:** content is genuinely bilingual (per-lesson switch, honest fallback pill, per-language approval); **UI chrome is English-only**. Highest-leverage P1: dictionary module for the ~40 highest-frequency student strings (bottom nav, challenge statuses, verification rules card, notification titles) — 8–12h, no framework.
- **M-Pesa:** keep out of MVP; note in EOI as roadmap. Ledger immutability + `awarded_by` provenance is the right substrate for future redemption.
- Propagate `toLocaleString("en-KE", ...)` (already in challenges list) to the progress timeline (1h, P2).

## 4. Implementation sequencing

| Window | Items |
|---|---|
| **Before EOI (30 Dec)** | #1 challenges nav (1h) + #2 repeat-award guard (4h) — small, testable, honesty-critical |
| **Before feature freeze (9 Jan)** | #3 evidence upload, #4 rejection visibility, badge case + topic badges, staff bell, "Your standing", demo verified-pipeline rehearsal |
| **Post-conference backlog** | certificates PDF, department leaderboard, momentum card, bilingual UI chrome, PWA cache, deadlines, queue filters |
