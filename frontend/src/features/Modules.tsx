import { Activity, BookOpen, RefreshCw, ShieldAlert, Trophy } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ApiError, fetchDashboard, type DashboardResponse, type KpiEnvelope } from "../api/client";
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

/** Display titles for backend KPI keys. Unknown keys fall back to a readable
 *  form of the key itself — we render whatever the backend returns, no more. */
const KPI_TITLES: Record<string, string> = {
  verified_waste_recovery_kg: "Verified waste recovery",
  waste_items_classified: "Waste items classified",
  active_meter_readings: "Active meter readings",
  open_resource_investigations: "Open resource investigations",
  institutional_carbon_kg_co2e: "Institutional carbon estimate",
  assessment_average_score_pct: "Assessment average score",
  verified_challenge_points: "Verified challenge points",
};

/** Human labels for backend KPI statuses (null values are never shown as zero). */
const KPI_STATUS_LABELS: Record<string, string> = {
  no_verified_data: "No verified records yet",
  no_data: "No data recorded",
  insufficient_history: "Insufficient history",
};

const KPI_ACCENTS = [
  "border-[#2B624A] bg-[#143628]",
  "border-[#E5884A] bg-gradient-to-br from-[#B84E10] to-[#9E3F0B]",
  "border-[#6B4531] bg-[#3B2418]",
];

function kpiTitle(kpi: KpiEnvelope): string {
  return KPI_TITLES[kpi.key] ?? kpi.key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

function kpiStatusLabel(kpi: KpiEnvelope): string | null {
  if (kpi.status === "ok") return null;
  return KPI_STATUS_LABELS[kpi.status] ?? kpi.status;
}

function kpiValueText(kpi: KpiEnvelope): string {
  // Backend null means "no verified records" — NEVER fabricate a zero here.
  // A real 0 (e.g. zero open investigations) is a measured value and displays as 0.
  if (kpi.value === null) return "No data";
  return `${kpi.value.toLocaleString("en-US")} ${kpi.unit}`;
}

export function DashboardModule({
  includeSynthetic,
  onToggleSynthetic,
}: {
  includeSynthetic: boolean;
  onToggleSynthetic: () => void;
}) {
  const { user } = useAuth();
  const [state, setState] = useState<{
    status: "loading" | "error" | "ready";
    data: DashboardResponse | null;
    errorMessage: string | null;
    errorStatus: number | null;
  }>({ status: "loading", data: null, errorMessage: null, errorStatus: null });

  const canView = user?.role === "management" || user?.role === "admin";
  const token = user?.token ?? null;
  const isPreview = user?.previewOnly === true;

  const loadDashboard = useCallback(
    async (activeToken: string, withSynthetic: boolean) => {
      setState((previous) => ({ ...previous, status: "loading" }));
      try {
        const data = await fetchDashboard(activeToken, withSynthetic);
        setState({ status: "ready", data, errorMessage: null, errorStatus: null });
      } catch (err) {
        const status = err instanceof ApiError ? err.status : null;
        const message = err instanceof Error ? err.message : "Could not reach the analytics API.";
        setState({ status: "error", data: null, errorMessage: message, errorStatus: status });
      }
    },
    []
  );

  useEffect(() => {
    if (!canView || isPreview || !token) return;
    let cancelled = false;
    const run = async () => {
      setState((previous) => ({ ...previous, status: "loading" }));
      try {
        const data = await fetchDashboard(token, includeSynthetic);
        if (!cancelled) {
          setState({ status: "ready", data, errorMessage: null, errorStatus: null });
        }
      } catch (err) {
        if (cancelled) return;
        const errorStatus = err instanceof ApiError ? err.status : null;
        const errorMessage =
          err instanceof Error ? err.message : "Could not reach the analytics API.";
        setState({ status: "error", data: null, errorMessage, errorStatus });
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [canView, isPreview, token, includeSynthetic]);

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

  // Preview workspaces carry no Supabase session, so the backend cannot verify
  // them — say so honestly instead of firing a request destined for HTTP 401.
  if (isPreview || !token) {
    return (
      <div className="space-y-6">
        <DashboardHeader includeSynthetic={includeSynthetic} onToggleSynthetic={onToggleSynthetic} />
        <EmptyDataState
          title="Live dashboard requires a signed-in account"
          description="You are browsing a preview workspace, which has no campus identity attached. Sign in (or create an account) with your Supabase credentials and the Management/Administrator view will load verified institutional data from the analytics API."
        />
      </div>
    );
  }

  if (state.status === "loading") {
    return (
      <div className="space-y-6" aria-busy="true" role="status">
        <DashboardHeader includeSynthetic={includeSynthetic} onToggleSynthetic={onToggleSynthetic} />
        <p className="text-sm text-[#B7CBC0]">Loading verified institutional indicators…</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div
              key={index}
              aria-hidden="true"
              className="h-44 animate-pulse rounded-[8px] border border-[#2B624A] bg-[#143628]"
            />
          ))}
        </div>
      </div>
    );
  }

  if (state.status === "error") {
    if (state.errorStatus === 403) {
      return (
        <div className="rounded-[8px] border border-[#E5884A] bg-[#B84E10] p-6 text-white">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-[#FFE3D1]" />
            <h2 className="font-display text-xl font-bold">Access revoked for this account</h2>
          </div>
          <p className="mt-2 max-w-xl text-sm text-[#FFF0E5]">
            The server checked your campus role and this account is no longer authorized for
            institutional analytics. Roles are assigned by the administration — contact the
            EcoLearn administrators if you believe this is an error.
          </p>
        </div>
      );
    }
    if (state.errorStatus === 401) {
      return (
        <div className="space-y-6">
          <DashboardHeader includeSynthetic={includeSynthetic} onToggleSynthetic={onToggleSynthetic} />
          <EmptyDataState
            title="Your session has expired"
            description="The campus session token was rejected by the API. Sign out and sign in again to refresh your credentials, then reopen this dashboard."
          />
        </div>
      );
    }
    return (
      <div className="space-y-6">
        <DashboardHeader includeSynthetic={includeSynthetic} onToggleSynthetic={onToggleSynthetic} />
        <div role="alert" className="rounded-[8px] border border-[#E5884A] bg-[#29170E] p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <ShieldAlert className="h-4 w-4 text-[#E87A33]" />
            <span>The analytics API could not be reached</span>
          </div>
          <p className="mt-2 break-words text-sm text-[#FFCAA5]">{state.errorMessage}</p>
          <p className="mt-2 text-xs text-[#EADBD0]">
            No fake numbers are shown while the API is offline — metrics stay blank until real
            data can be verified.
          </p>
          <button
            type="button"
            onClick={() => void loadDashboard(token, includeSynthetic)}
            className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#CF5E18]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  const data = state.data;
  if (!data || data.kpis.length === 0) {
    return (
      <div className="space-y-6">
        <DashboardHeader includeSynthetic={includeSynthetic} onToggleSynthetic={onToggleSynthetic} />
        <EmptyDataState
          title="No institutional indicators available yet"
          description="The analytics API returned no KPI records. This changes as soon as verified campus records exist (waste recoveries, meter readings, carbon calculations, verified challenge points)."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <DashboardHeader includeSynthetic={includeSynthetic} onToggleSynthetic={onToggleSynthetic} />

      <SyntheticDataBanner active={data.contains_synthetic_data} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {data.kpis.map((kpi, index) => {
          const statusLabel = kpiStatusLabel(kpi);
          return (
            <article
              key={kpi.key}
              className={`flex flex-col rounded-[8px] border p-5 ${KPI_ACCENTS[index % KPI_ACCENTS.length]}`}
            >
              <div className="flex-1">
                <p className="text-xs font-medium text-white/85">{kpiTitle(kpi)}</p>
                <p className="mt-2 font-display text-2xl font-bold text-white tabular-nums">
                  {kpiValueText(kpi)}
                </p>
                {kpi.value === null ? (
                  <p className="mt-1 text-xs font-medium text-[#FFCAA5]">
                    {statusLabel ?? "Awaiting verified records"}
                  </p>
                ) : statusLabel ? (
                  <p className="mt-1 text-xs font-medium text-[#FFCAA5]">{statusLabel}</p>
                ) : null}
                {kpi.contains_synthetic_data ? (
                  <p className="mt-1 text-xs font-semibold text-[#FFE3D1]">
                    Contains synthetic demo records
                  </p>
                ) : null}
              </div>
              <TraceabilityLine
                source={kpi.data_source}
                period={kpi.period}
                method={kpi.calculation_method}
              />
            </article>
          );
        })}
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
              <dt className="text-[#EADBD0]">Synthetic records in response</dt>
              <dd className="font-semibold text-white">
                {data.contains_synthetic_data ? "Yes — flagged" : "None"}
              </dd>
            </div>
            <div className="flex justify-between gap-2 border-b border-[#6B4531] pb-2">
              <dt className="text-[#EADBD0]">Synthetic inclusion requested</dt>
              <dd className="font-semibold text-white">
                {data.include_synthetic_applied ? "Yes" : "No"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#EADBD0]">Report export</dt>
              <dd className="font-semibold text-white">Formula-safe CSV</dd>
            </div>
          </dl>
        </aside>
      </div>
    </div>
  );
}

function DashboardHeader({
  includeSynthetic,
  onToggleSynthetic,
}: {
  includeSynthetic: boolean;
  onToggleSynthetic: () => void;
}) {
  return (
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
        <span>Include synthetic demo records in request</span>
      </label>
    </div>
  );
}
