import { Activity, BookOpen, ShieldAlert, Trophy } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import {
  EmptyDataState,
  StatusPill,
  SyntheticDataBanner,
  TraceabilityLine,
} from "../components/ui";

const ESD_THEMES = [
  "Climate change and mitigation",
  "Biodiversity and ecosystems",
  "Renewable energy (Kenya grid)",
  "Sustainable food security",
  "Water conservation",
  "Waste management and circularity",
  "Responsible consumption",
];

export function EducationModule() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B624A] pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            Sustainability education and assistant
          </h2>
          <p className="mt-1 text-sm text-[#B7CBC0]">
            Approved cited lessons, server-graded quizzes, and Postgres-grounded explanations.
          </p>
        </div>
        <StatusPill tone="forest" label="Answer keys stripped server-side" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="overflow-hidden rounded-[8px] border border-[#2B624A] bg-[#143628] lg:col-span-7">
          <div className="flex items-center gap-2 border-b border-[#2B624A] px-4 py-3 text-sm font-semibold text-white">
            <BookOpen className="h-4 w-4 text-[#E87A33]" />
            <span>Seeded curriculum themes</span>
          </div>
          <ul className="divide-y divide-[#2B624A]/75">
            {ESD_THEMES.map((theme) => (
              <li
                key={theme}
                className="flex items-center justify-between px-4 py-3 text-sm text-white"
              >
                <span>{theme}</span>
                <span className="text-xs text-[#B7CBC0]">Approved baseline</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-4 lg:col-span-5">
          <div className="rounded-[8px] border border-[#E5884A] bg-[#B84E10] p-5 text-white">
            <p className="font-display text-base font-bold text-white">
              Grounded learning assistant
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[#FFF0E5]">
              Retrieves approved lessons via PostgreSQL full-text search first, then routes through
              Gemini, OpenRouter, Groq, or extractive fallback. Unverified lesson citations are
              stripped automatically.
            </p>
            <div className="mt-4">
              <StatusPill tone="coffee" label="Awaiting live backend & LLM keys" />
            </div>
          </div>
          <EmptyDataState
            title="No quiz attempts recorded"
            description="Sign in with a live backend connection to complete assessments and generate personalized learning pathways for scores below 70%."
          />
        </section>
      </div>
    </div>
  );
}

export function ResourcesModule() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B624A] pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            Water and electricity monitoring
          </h2>
          <p className="mt-1 text-sm text-[#B7CBC0]">
            Manual meter entry with IoT-ready schema and tiered statistical intelligence.
          </p>
        </div>
        <StatusPill tone="coffee" label="Nixtla statsforecast integrated" />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
          <p className="text-xs font-medium text-[#B7CBC0]">Less than 14 days</p>
          <p className="mt-1 font-display text-lg font-bold text-white">Insufficient history</p>
          <p className="mt-1 text-xs text-[#B7CBC0]">No synthetic curve or false alert generated.</p>
        </div>
        <div className="rounded-[8px] border border-[#E5884A] bg-[#B84E10] p-5 text-white">
          <p className="text-xs font-medium text-[#FFE3D1]">14 to 59 days</p>
          <p className="mt-1 font-display text-lg font-bold text-white">AutoETS / SeasonalNaive</p>
          <p className="mt-1 text-xs text-[#FFF0E5]">
            95% prediction intervals flag spikes for investigation.
          </p>
        </div>
        <div className="rounded-[8px] border border-[#6B4531] bg-[#3B2418] p-5">
          <p className="text-xs font-medium text-[#F6B384]">60 days or more</p>
          <p className="mt-1 font-display text-lg font-bold text-white">XGBoost + SHAP</p>
          <p className="mt-1 text-xs text-[#EADBD0]">
            Benchmarked strictly against SeasonalNaive baseline.
          </p>
        </div>
      </div>

      <EmptyDataState
        title="No meter readings logged yet"
        description="Facilities staff log cumulative or interval readings in Africa/Nairobi buckets. Anomalies open an investigation alert and are never treated as automatic proof of a leak."
      />
    </div>
  );
}

export function ChallengesModule() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B624A] pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            Green challenges and verification
          </h2>
          <p className="mt-1 text-sm text-[#B7CBC0]">
            Zero points are granted on submission. Self-verification is blocked for every role.
          </p>
        </div>
        <StatusPill tone="forest" label="SELECT FOR UPDATE ledger lock" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <EmptyDataState
            title="No verified leaderboard entries yet"
            description="Self-reported submissions remain separate from verified points. Points appear here only after an authorized domain verifier approves another user's entry."
          />
        </div>
        <aside className="rounded-[8px] border border-[#6B4531] bg-[#3B2418] p-5 lg:col-span-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Trophy className="h-4 w-4 text-[#E87A33]" />
            <span>Verification rules</span>
          </div>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-[#EADBD0]">
            <li>Student, staff, and admin self-approval all return HTTP 403.</li>
            <li>Verifier role must match the challenge domain (for example waste staff for recycling drives).</li>
            <li>Unique ledger constraint blocks duplicate point awards during concurrent clicks.</li>
          </ul>
        </aside>
      </div>
    </div>
  );
}

export function DashboardModule({
  includeSynthetic,
  onToggleSynthetic,
}: {
  includeSynthetic: boolean;
  onToggleSynthetic: () => void;
}) {
  const { user } = useAuth();
  const canView = user?.role === "management" || user?.role === "admin";

  if (!canView) {
    return (
      <div className="rounded-[8px] border border-[#E5884A] bg-[#B84E10] p-6 text-white">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-[#FFE3D1]" />
          <h2 className="font-display text-xl font-bold">
            Restricted executive view (HTTP 403)
          </h2>
        </div>
        <p className="mt-2 max-w-xl text-sm text-[#FFF0E5]">
          The institutional dashboard is restricted to Management and Administrator roles.
          Educators access cohort learning metrics via{" "}
          <code className="rounded bg-black/25 px-1.5 py-0.5 text-xs text-white">
            /api/education/cohort-progress
          </code>
          .
        </p>
      </div>
    );
  }

  const kpis = [
    {
      title: "Verified waste recovery",
      value: null as number | null,
      unit: "kg",
      source: "waste_recovery_records",
      period: "all_time (Africa/Nairobi)",
      method: "SUM(weight_kg) where evidence and verified_by are present",
      accent: "border-[#2B624A] bg-[#143628]",
    },
    {
      title: "Waste items classified",
      value: null as number | null,
      unit: "items",
      source: "waste_classifications",
      period: "all_time (Africa/Nairobi)",
      method: "Advisory AI scan count (distinct from verified recovery)",
      accent: "border-[#E5884A] bg-gradient-to-br from-[#B84E10] to-[#9E3F0B]",
    },
    {
      title: "Institutional carbon estimate",
      value: null as number | null,
      unit: "kg CO2e",
      source: "carbon_calculations",
      period: "all_time (Africa/Nairobi)",
      method: "SUM(total_kg_co2e) for scope = institutional",
      accent: "border-[#2B624A] bg-[#143628]",
    },
    {
      title: "Verified challenge points",
      value: null as number | null,
      unit: "pts",
      source: "point_ledger",
      period: "all_time (Africa/Nairobi)",
      method: "SUM(points) strictly from staff-verified submissions",
      accent: "border-[#6B4531] bg-[#3B2418]",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B624A] pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            Institutional sustainability overview
          </h2>
          <p className="mt-1 text-sm text-[#B7CBC0]">
            Every indicator carries source traceability. Missing values never display silently as zero.
          </p>
        </div>

        <label className="flex cursor-pointer items-center gap-2 rounded-[6px] border border-[#6B4531] bg-[#3B2418] px-3 py-2 text-xs font-medium text-[#EADBD0]">
          <input
            type="checkbox"
            checked={includeSynthetic}
            onChange={onToggleSynthetic}
            className="accent-[#E87A33]"
          />
          <span>Include simulated demo data</span>
        </label>
      </div>

      <SyntheticDataBanner active={includeSynthetic} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <article
            key={kpi.title}
            className={`flex flex-col rounded-[8px] border p-5 ${kpi.accent}`}
          >
            <div className="flex-1">
              <p className="text-xs font-medium text-white/85">{kpi.title}</p>
              <p className="mt-2 font-display text-2xl font-bold text-white tabular-nums">
                {kpi.value === null ? "No data" : `${kpi.value} ${kpi.unit}`}
              </p>
              {kpi.value === null ? (
                <p className="mt-1 text-xs font-medium text-[#FFCAA5]">Awaiting verified records</p>
              ) : null}
            </div>
            <TraceabilityLine source={kpi.source} period={kpi.period} method={kpi.method} />
          </article>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <EmptyDataState
            title="Trend chart awaiting verified time-series data"
            description="Once facilities staff enter at least 14 daily meter buckets via /api/resources/readings, water and electricity consumption curves with AutoETS 95% confidence bands render here."
          />
        </div>
        <aside className="rounded-[8px] border border-[#6B4531] bg-[#3B2418] p-5 lg:col-span-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Activity className="h-4 w-4 text-[#E87A33]" />
            <span>Integrity summary</span>
          </div>
          <dl className="mt-4 space-y-3 text-xs">
            <div className="flex justify-between gap-2 border-b border-[#6B4531] pb-2">
              <dt className="text-[#EADBD0]">Report export</dt>
              <dd className="font-semibold text-white">Formula-safe CSV</dd>
            </div>
            <div className="flex justify-between gap-2 border-b border-[#6B4531] pb-2">
              <dt className="text-[#EADBD0]">Audit logs</dt>
              <dd className="font-semibold text-white">Append-only trigger</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#EADBD0]">Storage tiers</dt>
              <dd className="font-semibold text-white">Cloudinary + R2</dd>
            </div>
          </dl>
        </aside>
      </div>
    </div>
  );
}
