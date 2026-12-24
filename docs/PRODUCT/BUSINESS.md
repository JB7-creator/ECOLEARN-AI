# EcoLearn AI — Business, Scale & Societal Impact Plan

**Compiled:** 2026-12-24 from a sourced research brief (full URLs in §9). Facts are quoted **with ranges** where sources conflict — never quote a single figure bare. Analysis sections are ours.

---

## 1. Market snapshot (sourced facts)

| Market | Figure | Note |
|---|---|---|
| Africa edtech | **$7.3bn (2025) → $19.3bn (2034), ~11.3% CAGR** | IMARC; Kenya = **#3 market (~15.6% share, ~$0.57bn)** after ZA/NG |
| Kenya edtech (definitional spread) | **$219M – $1.2bn** depending on definition (6Wresearch vs broad) | show the range; pick one definition and stick to it in the deck |
| Smart campus energy mgmt (global) | **$3.6bn (2025) → $11.4bn (2034), 13.7% CAGR** | software ≈ 42.5% of revenue |
| University energy mgmt (global) | **$1.45bn → $2.78bn (2034)** | sustainability-reporting compliance named as driver |
| Kenya universities TAM | **74 universities, ~707k students (CUE 2025)**; Treasury shows 547k FY24/25 under funding-model shift | use CUE 707k for 2025, flag the range |

**Who already pays for exactly this:** World Bank **KDEAP $390M (2023–2028)** incl. a Digital Pedagogy Framework piloted in **15 named Kenyan universities** + an AI Competency Framework for HEIs; MoE **NESP 2023–2027 KRA 10** (greening + sustainable waste management *in institutions*); 2026 MoE guidelines mainstreaming ESD in **universities**; Safaricom Foundation "Citizens of the Future" (500 schools, 56k teachers, KES 13bn/5yr); Eco-Schools Kenya (1,000+ schools, no software); EPR Regulations 2024 forcing producers to report volumes.

## 2. Competitive gap (7 verified competitors — none combines our scope)

| Player | Lane | Their gap vs us |
|---|---|---|
| Earth School (UNEP/TED-Ed) | free video curriculum | content only; no Swahili ops data, no measurement, no tutor |
| Eco-Schools Kenya (KOEE) | 1,000+ schools action programme | paper-based; no software/metering/AI; universities not focus |
| Eneza Education | SMS/USSD exam prep, 12M learners | zero sustainability/institutional angle |
| Lucid BuildingOS | US campus energy dashboards + dorm competitions (CCN: 125 colleges, $290k saved/3wk) | hardware-heavy, US-priced; no curriculum/AI/Swahili/waste |
| Deedster / JouleBug | corporate gamified engagement | **self-reported actions** — our verified-vs-self-reported split is the direct kill-shot |
| Wecyclers | rewards-for-recycling, 26 franchises (NG) | logistics, no learning/measurement — but proves African franchise replication |
| TakaTaka Solutions | Kenya's largest waste firm | services, no student-facing platform |

**Positioning sentence:** *"Every competitor owns one slice. EcoLearn AI is the only platform where the curriculum, the campus operations, and the verified data meet — with AI that is accountable."*

## 3. Business model ranking (for a 3-person team, 2027–28)

1. **Per-institution SaaS licence to universities** (start with Mama Ngina UC as free flagship pilot). Buyers: DVC (Admin/Finance) or Registrar; champions: Estates + Dean of Students + ICT. The 2026 university ESD guidelines give the VC a documented reason to buy. Price discovery is empirical (§8 experiments) — anchor range only.
2. **Donor/NGO-funded pilots** (Mastercard Foundation, GIZ, AfDB, ILO green-jobs agenda, UNESCO Nairobi, KOEE partnership). Position EcoLearn AI as the **measurement instrument** inside someone else's proposal ("verified green-skills transcript" for the 67% of students unaware of green jobs — AfDB). Slow cycles: runway, not month-1 revenue.
3. **CSR bundles** (Safaricom first: "verified regreening & e-waste outcomes" add-on to Citizens of the Future; banks/insurers with ESG reporting duties; EPR producer schemes needing collection-volume stories).
Deprioritise: consumer freemium (no rail for a 3-person team), county procurement (12–24 months; later — counties receive EPR volume reports and lack tooling), direct NEMA sales (obligations sit with producers).

## 4. First-customer list (name them in outreach)

Mama Ngina UC (flagship pilot) → then the 15 KDEAP digital-pedagogy pilot universities (already have World Bank money + digital mandate): **UoN, Kenyatta, Moi, Egerton, Maseno, MMUST, Meru, Pwani, Garissa, OUK, CUEA, Kenya Highlands, Daystar, KeMU, ANU**.

## 5. Franchise / scale mechanics ("franchising" done honestly)

- **Architecture: multi-tenant SaaS, one codebase, per-institution isolation.** On-prem only if a client demands residency. (World Bank KDEAP itself consolidated LMS requests — funders prefer consolidated platforms.)
- Three franchise shapes with precedents:
  1. **Campus ambassadors** — student chapters run challenges + first-line verification (CCN ran on student leaders across 125 campuses; our verified-points design prevents ambassador fraud).
  2. **Reseller/ICT-integrator partnerships** — precedent: JouleBug's formal reseller programme.
  3. **County/regional licensing** — "county ESD package" via the MoE county ESD structures that the 2017 ESD Policy already mandates; precedent: Wecyclers' 26-franchise replication.
- **Rule: prove 3 paying/committed institutions before any reseller conversation.**

## 6. Unit economics (arithmetic inference from sourced prices — labeled estimate)

- 10,000-student campus on multi-tenant infra ≈ **low tens of USD/month hosting** (single Postgres + app + model host).
- AI tutor: ~10 grounded Q&A/day ≈ 450k tokens/month/student → budget-tier LLM ($0.05–0.40/1M; cached curriculum prompts cheaper) ≈ **$0.05–0.14/student/month uncapped**; with our DB-backed caps + caching → **cents**.
- Waste classification: self-hosted MobileNetV3 ≈ **~$0 marginal**.
- **Conclusion: the AI bill is never the blocker; the sales cycle is.** Keep usage caps anyway — they double as a governance feature judges love.

## 7. Societal impact (Kenya first, then the Global South)

**Kenya hooks (sourced):** 56,000 t e-waste (2025), only ~5% formally collected; food waste ~99 kg/capita/yr (UNEPM, medium confidence — up to 40% of food lost before the table); 54% of households travel to collect water (KDHS 2022); electricity KES 12–28/kWh all-in (EPRA 2025/26); National Green Skills Strategy 2026–2031; FSD Africa projects 3.3M green jobs 2025–2030; **67% of university students unaware of green-job opportunities (AfDB)**.

**The narrative (strongest single version):**
> "Kenya generated ~56,000 tonnes of e-waste last year and formally recycles about 5% of it; up to 40% of its food is lost before the table; over half of households still travel to collect water; and 67% of its university students have never heard of the green jobs meant to employ them. EcoLearn AI attacks all four with one mechanism: it makes sustainability **measurable and honest where young people already are — on campus** — in English and Kiswahili, with every data point verified and every AI answer accountable. Students leave with a verified record of real environmental competence; institutions cut metered utility waste; Kenya gets the trustworthy, local, auditable data its green-skills strategy says it lacks."

**World framing:** direct implementation of SDG 4.7 + SDG 12/13 at institution level; the Greening Education Partnership's Green School standard made operational; replicable across the Global South because it assumes manual meters, cheap Android phones, intermittent connectivity, and bilingual delivery — the actual conditions, not the lab conditions.

## 8. Risks & cheapest experiments

| Unknown | Cheapest experiment |
|---|---|
| No public price band for African campus SaaS | 3 calls to DVC/estates offices: "What annual budget line exists for sustainability reporting?" (2 weeks) |
| University procurement slowness | Run the Mama Ngina pilot as a **documented case study** (before/after meter data) — the asset every funder demands |
| Conflicting macro numbers | Always quote range + source name |
| Franchise pressure before PMF | 3 committed institutions first |
| Swahili AI grounding quality | Publish 20 sample Swahili Q&A pairs with citations in the booth handout (per-language approval converts the weakness into the governance story) |

## 9. Key sources

Market: imarcgroup.com/africa-edtech-market · innovation-africa.org/2027/market-intelligence · 6wresearch.com (Kenya edtech reports) · kenresearch.com (Kenya e-learning) · growthmarketreports.com (smart campus) · intelmarketresearch.com (university energy) · cue.or.ke (University Statistics 2025) · treasury.go.ke (Education Sector Report 2025).
Funders/policy: worldbank.org KDEAP (2023, 2026) · cms.icta.go.ke (KDEAP HEI ToR) · education.go.ke (ESD Policy 2017; NESP 2023–27) · leadesd.org (2026 university ESD guidelines) · safaricom.co.ke / safaricomfoundation.org (Citizens of the Future; Sustainable Business Report 2026).
Conference/judging: unesco.org (2027 conference; ESD Roadmap unesdoc pf0000374802; Japan Prize criteria; Green Schools) · greeningeducation.org.
Compliance: nema.go.ke (EPR notices/FAQ 2026; E-Waste RIS + Guidelines 2025) · kenyalaw.org LN 176/2024.
Impact: ewastemonitor.info (Kenya 2026) · epra.go.ke (tariff statistics) · knbs.or.ke (Housing Survey 2023/24; KDHS 2022; KMDHS 2025-26) · wasreb.go.ke (Impact 18) · wedocs.unep.org (Food Waste Index 2021/2024) · ilo.org (Green Skills Strategy 2026–31) · giz.de (Kenya 2025) · afdb.org (green skills, Dec 2025).
Competitors: ed.ted.com/earth-school · koee.org · enezaeducation.com · ase.org (CCN) · deedster.com · joulebug.com/reseller-partnership · wecyclers.com · takatakasolutions.com.
Unit economics: developers.openai.com/api/docs/pricing · model-prices.com.

## 10. Open questions for the team (answer before 30 Dec EoI)

1. Does Mama Ngina UC have per-building utility meters readable manually? (Determines whether January's demo runs on real meter data.)
2. Commit the EoI to the named 5-university KDEAP expansion list — stronger, but a promise?
3. Institution-first only for 2027? (Researcher recommendation: yes — student app free *within* licences.)
