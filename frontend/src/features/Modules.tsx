import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  Droplets,
  Info,
  Leaf,
  Recycle,
  RefreshCw,
  ShieldAlert,
  Trophy,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ApiError, fetchDashboard, type DashboardResponse, type KpiEnvelope } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import {
  EmptyDataState,
  StatusPill,
  SyntheticDataBanner,
  TraceabilityLine,
} from "../components/ui";
import { EducationExperience } from "./EducationExperience";
import { ReportsExportPanel } from "../components/ReportsExportPanel";
import { AIInsightsPanel } from "./management/AIInsightsPanel";
import type { WorkspaceView } from "./RoleOverview";
export { ResourcesModule } from "./ResourcesModule";
export { ChallengesModule } from "./ChallengesModule";

export function EducationModule({
  initialTopicSlug,
  onClearInitialTopic,
  onNavigate,
}: {
  initialTopicSlug?: string | null;
  onClearInitialTopic?: () => void;
  onNavigate?: (view: WorkspaceView, topicSlug?: string) => void;
}) {
  return (
    <EducationExperience
      initialTopicSlug={initialTopicSlug}
      onClearInitialTopic={onClearInitialTopic}
      onNavigate={onNavigate}
    />
  );
}

const KPI_TITLES: Record<string, string> = {
  verified_waste_recovery_kg: "Verified waste recovery",
  waste_items_classified: "Waste items classified",
  active_meter_readings: "Active meter readings",
  open_resource_investigations: "Open resource investigations",
  institutional_carbon_kg_co2e: "Institutional carbon estimate",
  assessment_average_score_pct: "Assessment average score",
  verified_challenge_points: "Verified challenge points",
};

const KPI_STATUS_LABELS: Record<string, string> = {
  no_verified_data: "No verified records yet",
  no_data: "No data recorded",
  insufficient_history: "Insufficient history",
};

function kpiTitle(kpi: KpiEnvelope): string {
  return KPI_TITLES[kpi.key] ?? kpi.key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

function kpiStatusLabel(kpi: KpiEnvelope): string | null {
  if (kpi.status === "ok") return null;
  return KPI_STATUS_LABELS[kpi.status] ?? kpi.status;
}

function kpiValueText(kpi: KpiEnvelope): string {
  if (kpi.value === null) return "No data";
  return `${kpi.value.toLocaleString("en-US")} ${kpi.unit}`;
}

function kpiIcon(key: string) {
  if (key.includes("recovery")) return Recycle;
  if (key.includes("waste")) return Recycle;
  if (key.includes("meter")) return Droplets;
  if (key.includes("investigation")) return AlertTriangle;
  if (key.includes("carbon")) return Leaf;
  if (key.includes("assessment")) return BookOpen;
  if (key.includes("challenge")) return Trophy;
  return BarChart3;
}

/* Clearly-labelled illustrative sample series used ONLY in preview workspace mode
 * (when there is no authenticated Supabase session). Live signed-in sessions never
 * render these arrays — they display strictly live FastAPI dashboard responses. */
const PREVIEW_RECOVERY_MONTHLY = [
  { month: "Jul", organic: 420, plastic: 260, paper: 310, metal: 140 },
  { month: "Aug", organic: 480, plastic: 290, paper: 330, metal: 165 },
  { month: "Sep", organic: 540, plastic: 315, paper: 380, metal: 190 },
  { month: "Oct", organic: 590, plastic: 360, paper: 410, metal: 210 },
  { month: "Nov", organic: 620, plastic: 390, paper: 430, metal: 230 },
  { month: "Dec", organic: 675, plastic: 410, paper: 455, metal: 245 },
];

const PREVIEW_WASTE_DONUT = [
  { name: "PET plastic", value: 38, color: "#1B4332" },
  { name: "Paper & card", value: 24, color: "#B84E10" },
  { name: "Organic", value: 18, color: "#4E8D69" },
  { name: "Metal & cans", value: 12, color: "#D9922B" },
  { name: "Glass", value: 8, color: "#3B2418" },
];

const PREVIEW_METER_TREND = [
  { week: "W1", water: 118, power: 152 },
  { week: "W2", water: 124, power: 148 },
  { week: "W3", water: 142, power: 161 },
  { week: "W4", water: 131, power: 154 },
  { week: "W5", water: 127, power: 149 },
  { week: "W6", water: 122, power: 145 },
];

const PREVIEW_CARBON_SCOPE = [
  { label: "Transport", pct: 42, color: "#B84E10" },
  { label: "Electricity", pct: 31, color: "#1B4332" },
  { label: "Waste", pct: 15, color: "#3B2418" },
  { label: "Facilities", pct: 12, color: "#D9922B" },
];

const PREVIEW_CARBON_MONTHLY = [
  { m: "Jul", t: 7.4 },
  { m: "Aug", t: 7.1 },
  { m: "Sep", t: 6.8 },
  { m: "Oct", t: 6.5 },
  { m: "Nov", t: 6.2 },
  { m: "Dec", t: 5.9 },
];

const PREVIEW_ASSESSMENT_TOPICS = [
  { topic: "Climate", avg: 82 },
  { topic: "Biodiversity", avg: 76 },
  { topic: "Energy", avg: 84 },
  { topic: "Waste", avg: 78 },
  { topic: "Water", avg: 79 },
];

const PREVIEW_POINTS_CUMULATIVE = [
  { w: "Wk 1", pts: 1200 },
  { w: "Wk 2", pts: 2950 },
  { w: "Wk 3", pts: 5400 },
  { w: "Wk 4", pts: 8800 },
  { w: "Wk 5", pts: 12600 },
  { w: "Wk 6", pts: 16450 },
];

function PreviewDashboardShowcase() {
  return (
    <div className="space-y-5">
      <div
        role="status"
        className="flex items-start gap-3 rounded-[10px] border border-[#E6C7AE] bg-[#FAF3ED] px-4 py-3 text-sm text-[#4A2E1F]"
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
        <div>
          <span className="font-semibold text-[#3B2418]">Interactive layout preview.</span>{" "}
          Charts below show illustrative sample figures so stakeholders can explore the dashboard experience. Sign in with a Management or Administrator account to load verified MNUC records from FastAPI.
        </div>
      </div>

      {/* Top Row: 4 Metric + Chart Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <article className="eco-card flex flex-col p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#344A3F]">
              <Recycle className="h-3.5 w-3.5 text-[#1B4332]" aria-hidden="true" />
              Verified waste recovery
            </span>
            <StatusPill tone="forest" label="Sample" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-[#0C241B] tabular-nums">
            14,820 kg
          </p>
          <p className="text-xs text-[#566B60]">Illustrative verified evidence receipts</p>
          <div className="mt-3 h-36 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={PREVIEW_RECOVERY_MONTHLY} margin={{ top: 4, right: 0, left: -24, bottom: 0 }}>
                <XAxis dataKey="month" tick={{ fontSize: 10, fill: "#566B60" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: "#566B60" }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, borderColor: "#DFE6E1", fontSize: 11 }} />
                <Bar dataKey="organic" stackId="a" fill="#1B4332" radius={[0, 0, 0, 0]} />
                <Bar dataKey="plastic" stackId="a" fill="#4E8D69" />
                <Bar dataKey="paper" stackId="a" fill="#B84E10" />
                <Bar dataKey="metal" stackId="a" fill="#D9922B" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <TraceabilityLine
            source="waste_recovery_records"
            period="Sample preview window"
            method="SUM(weight_kg) WHERE verified = true"
          />
        </article>

        <article className="eco-card flex flex-col p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#344A3F]">
              <Recycle className="h-3.5 w-3.5 text-[#B84E10]" aria-hidden="true" />
              Waste items classified
            </span>
            <StatusPill tone="muted" label="Advisory" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-[#0C241B] tabular-nums">
            8,432 items
          </p>
          <p className="text-xs text-[#566B60]">Advisory AI scans (not recycled weight)</p>
          <div className="mt-2 flex h-36 items-center gap-2">
            <div className="h-32 w-32 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={PREVIEW_WASTE_DONUT} dataKey="value" innerRadius={30} outerRadius={50} paddingAngle={2}>
                    {PREVIEW_WASTE_DONUT.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ borderRadius: 8, fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="space-y-1 text-[11px] text-[#344A3F]">
              {PREVIEW_WASTE_DONUT.map((entry) => (
                <li key={entry.name} className="flex items-center gap-1.5">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: entry.color }} />
                  <span className="truncate">{entry.name}</span>
                  <span className="font-semibold tabular-nums">{entry.value}%</span>
                </li>
              ))}
            </ul>
          </div>
          <TraceabilityLine
            source="waste_classifications"
            period="Sample preview window"
            method="COUNT(*) advisory classifications"
          />
        </article>

        <article className="eco-card flex flex-col p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#344A3F]">
              <Droplets className="h-3.5 w-3.5 text-[#1C6E8C]" aria-hidden="true" />
              Active meter readings
            </span>
            <StatusPill tone="forest" label="Sample" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-[#0C241B] tabular-nums">
            1,248 readings
          </p>
          <p className="text-xs text-[#566B60]">Water m³ vs electricity kWh trend</p>
          <div className="mt-3 h-36 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={PREVIEW_METER_TREND} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                <defs>
                  <linearGradient id="ecoWaterGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1C6E8C" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#1C6E8C" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="ecoPowerGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#B84E10" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#B84E10" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#EDF1EE" vertical={false} />
                <XAxis dataKey="week" tick={{ fontSize: 10, fill: "#566B60" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: "#566B60" }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, fontSize: 11 }} />
                <Area type="monotone" dataKey="water" stroke="#1C6E8C" strokeWidth={2} fill="url(#ecoWaterGrad)" />
                <Area type="monotone" dataKey="power" stroke="#B84E10" strokeWidth={2} fill="url(#ecoPowerGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <TraceabilityLine
            source="resource_readings"
            period="Sample preview window"
            method="COUNT(*) WHERE voided_at IS NULL"
          />
        </article>

        <article className="eco-card flex flex-col p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#344A3F]">
              <AlertTriangle className="h-3.5 w-3.5 text-[#B84E10]" aria-hidden="true" />
              Open investigations
            </span>
            <StatusPill tone="burnt" label="Action" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-[#0C241B] tabular-nums">
            2 active
          </p>
          <p className="text-xs text-[#566B60]">Statistical prompts, not proven faults</p>
          <div className="mt-4 flex-1 space-y-3 text-xs">
            <div>
              <div className="flex justify-between font-medium text-[#0C241B]">
                <span>High · Water spike</span>
                <span className="text-[#B84E10] tabular-nums">1</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#EDF1EE]">
                <div className="h-full w-4/5 rounded-full bg-[#B84E10]" />
              </div>
              <p className="mt-0.5 text-[11px] text-[#566B60]">Computing Block meter check</p>
            </div>
            <div>
              <div className="flex justify-between font-medium text-[#0C241B]">
                <span>Low · Night baseload</span>
                <span className="text-[#1B4332] tabular-nums">1</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#EDF1EE]">
                <div className="h-full w-2/5 rounded-full bg-[#1B4332]" />
              </div>
              <p className="mt-0.5 text-[11px] text-[#566B60]">Hostel Block A after-hours</p>
            </div>
            <div>
              <div className="flex justify-between font-medium text-[#566B60]">
                <span>Critical</span>
                <span className="tabular-nums">0</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#EDF1EE]" />
            </div>
          </div>
          <TraceabilityLine
            source="resource_anomalies"
            period="Sample preview window"
            method="COUNT(*) WHERE status = open_investigation"
          />
        </article>
      </div>

      {/* Bottom Row: 3 Analytical Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <article className="eco-card flex flex-col p-5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#344A3F]">
              <Leaf className="h-3.5 w-3.5 text-[#1B4332]" aria-hidden="true" />
              Institutional carbon estimate
            </span>
            <StatusPill tone="forest" label="Sample" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-[#0C241B] tabular-nums">
            38.6 t CO₂e
          </p>
          <div className="mt-3 flex h-3 w-full overflow-hidden rounded-full">
            {PREVIEW_CARBON_SCOPE.map((s) => (
              <div key={s.label} style={{ width: `${s.pct}%`, backgroundColor: s.color }} />
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <ul className="space-y-1 text-xs text-[#344A3F]">
              {PREVIEW_CARBON_SCOPE.map((s) => (
                <li key={s.label} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                    {s.label}
                  </span>
                  <span className="font-semibold tabular-nums">{s.pct}%</span>
                </li>
              ))}
            </ul>
            <div className="h-24 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={PREVIEW_CARBON_MONTHLY}>
                  <XAxis dataKey="m" tick={{ fontSize: 9, fill: "#566B60" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, fontSize: 11 }} />
                  <Line type="monotone" dataKey="t" stroke="#1B4332" strokeWidth={2} dot={{ r: 2.5, fill: "#B84E10" }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
          <TraceabilityLine
            source="carbon_calculations"
            period="Sample preview window"
            method="Deterministic versioned emission factors"
          />
        </article>

        <article className="eco-card flex flex-col p-5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#344A3F]">
              <BookOpen className="h-3.5 w-3.5 text-[#1B4332]" aria-hidden="true" />
              Assessment average score
            </span>
            <StatusPill tone="forest" label="Sample" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-[#0C241B] tabular-nums">
            79.8%
          </p>
          <div className="mt-3 h-32 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={PREVIEW_ASSESSMENT_TOPICS} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                <XAxis dataKey="topic" tick={{ fontSize: 10, fill: "#566B60" }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: "#566B60" }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, fontSize: 11 }} />
                <Bar dataKey="avg" radius={[5, 5, 0, 0]}>
                  {PREVIEW_ASSESSMENT_TOPICS.map((t, i) => (
                    <Cell key={t.topic} fill={i % 2 === 0 ? "#1B4332" : "#B84E10"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <TraceabilityLine
            source="assessment_attempts"
            period="Sample preview window"
            method="AVG(score_pct) server-graded"
          />
        </article>

        <article className="eco-card flex flex-col p-5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#344A3F]">
              <Trophy className="h-3.5 w-3.5 text-[#B84E10]" aria-hidden="true" />
              Verified challenge points
            </span>
            <StatusPill tone="coffee" label="Sample" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-[#0C241B] tabular-nums">
            16,450 pts
          </p>
          <div className="mt-3 h-32 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={PREVIEW_POINTS_CUMULATIVE} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="ecoPtsGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1B4332" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#1B4332" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="w" tick={{ fontSize: 10, fill: "#566B60" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: "#566B60" }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, fontSize: 11 }} />
                <Area type="monotone" dataKey="pts" stroke="#1B4332" strokeWidth={2.5} fill="url(#ecoPtsGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <TraceabilityLine
            source="point_ledger"
            period="Sample preview window"
            method="SUM(points) strictly from verified entries"
          />
        </article>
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
      <div className="eco-card border-[#F0C29E] bg-[#FFF4EB] p-6 text-[#4A2E1F]">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-[#B84E10]" aria-hidden="true" />
          <h2 className="font-display text-xl font-bold text-[#0C241B]">
            Restricted executive view
          </h2>
        </div>
        <p className="mt-2 max-w-xl text-sm leading-6 text-[#5B290F]">
          The institutional dashboard is reserved for Management and Administrator accounts.
          Educators can review cohort learning outcomes inside the Education workspace.
        </p>
      </div>
    );
  }

  if (isPreview || !token) {
    return (
      <div className="space-y-5">
        <DashboardHeader includeSynthetic={includeSynthetic} onToggleSynthetic={onToggleSynthetic} />
        <PreviewDashboardShowcase />
      </div>
    );
  }

  if (state.status === "loading") {
    return (
      <div className="space-y-5" aria-busy="true" role="status">
        <DashboardHeader includeSynthetic={includeSynthetic} onToggleSynthetic={onToggleSynthetic} />
        <p className="text-sm text-[#566B60]">Loading verified institutional indicators…</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} aria-hidden="true" className="eco-card h-52 animate-pulse bg-[#EFF3F0]" />
          ))}
        </div>
      </div>
    );
  }

  if (state.status === "error") {
    if (state.errorStatus === 403) {
      return (
        <div className="eco-card border-[#F0C29E] bg-[#FFF4EB] p-6">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-[#B84E10]" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold text-[#0C241B]">
              Access revoked for this account
            </h2>
          </div>
          <p className="mt-2 max-w-xl text-sm text-[#5B290F]">
            The server checked your campus role and this account is no longer authorized for
            institutional analytics. Contact the EcoLearn administrators if you believe this is an error.
          </p>
        </div>
      );
    }
    if (state.errorStatus === 401) {
      return (
        <div className="space-y-5">
          <DashboardHeader includeSynthetic={includeSynthetic} onToggleSynthetic={onToggleSynthetic} />
          <EmptyDataState
            title="Your session has expired"
            description="The campus session token was rejected by the API. Sign out and sign in again to refresh your credentials, then reopen this dashboard."
          />
        </div>
      );
    }
    return (
      <div className="space-y-5">
        <DashboardHeader includeSynthetic={includeSynthetic} onToggleSynthetic={onToggleSynthetic} />
        <div role="alert" className="eco-card border-[#E6B993] bg-[#FFF4EB] p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0C241B]">
            <ShieldAlert className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
            <span>The analytics API could not be reached</span>
          </div>
          <p className="mt-2 break-words text-sm text-[#7A3109]">{state.errorMessage}</p>
          <p className="mt-2 text-xs text-[#5B290F]">
            No fake numbers are shown while the API is offline — metrics stay unavailable until real
            data can be verified.
          </p>
          <button
            type="button"
            onClick={() => void loadDashboard(token, includeSynthetic)}
            className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-[8px] bg-[#B84E10] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#9E3F0B]"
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
      <div className="space-y-5">
        <DashboardHeader includeSynthetic={includeSynthetic} onToggleSynthetic={onToggleSynthetic} />
        <EmptyDataState
          title="No institutional indicators available yet"
          description="The analytics API returned no KPI records. This updates as soon as verified campus records exist."
        />
      </div>
    );
  }

  const numericKpis = data.kpis
    .filter((k) => k.value !== null)
    .map((k) => ({ name: kpiTitle(k).split(" ").slice(0, 2).join(" "), value: k.value ?? 0 }));

  return (
    <div className="space-y-5">
      <DashboardHeader includeSynthetic={includeSynthetic} onToggleSynthetic={onToggleSynthetic} />

      <SyntheticDataBanner active={data.contains_synthetic_data} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {data.kpis.map((kpi) => {
          const Icon = kpiIcon(kpi.key);
          const statusLabel = kpiStatusLabel(kpi);
          return (
            <article key={kpi.key} className="eco-card flex flex-col p-5">
              <div className="flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#344A3F]">
                    <Icon className="h-3.5 w-3.5 text-[#1B4332]" aria-hidden="true" />
                    {kpiTitle(kpi)}
                  </span>
                  {kpi.contains_synthetic_data ? (
                    <StatusPill tone="burnt" label="Simulated" />
                  ) : kpi.value === null ? (
                    <StatusPill tone="muted" label="Unavailable" />
                  ) : (
                    <StatusPill tone="forest" label="Verified" />
                  )}
                </div>
                <p
                  className={`mt-2.5 font-display text-2xl font-bold tabular-nums ${
                    kpi.value === null ? "text-[#6D7F75]" : "text-[#0C241B]"
                  }`}
                >
                  {kpiValueText(kpi)}
                </p>
                {statusLabel ? (
                  <p className="mt-1 text-xs font-medium text-[#9E3F0B]">{statusLabel}</p>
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

      {/* AI recommendations — grounded strictly on the KPI envelopes above */}
      <AIInsightsPanel />

      {/* Authorized formula-safe CSV sustainability reports */}
      <ReportsExportPanel token={token} defaultIncludeSynthetic={includeSynthetic} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          {numericKpis.length > 0 ? (
            <div className="eco-card p-5">
              <h3 className="font-display text-base font-bold text-[#0C241B]">
                Reported indicator values
              </h3>
              <p className="mt-0.5 text-xs text-[#566B60]">
                Only non-null metrics returned by the backend are plotted; missing indicators remain omitted.
              </p>
              <div className="mt-4 h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={numericKpis} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EDF1EE" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#344A3F" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: "#566B60" }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ borderRadius: 8, borderColor: "#DFE6E1", fontSize: 12 }} />
                    <Bar dataKey="value" radius={[6, 6, 0, 0]} animationDuration={650} animationEasing="ease-out">
                      {numericKpis.map((entry, idx) => (
                        <Cell key={entry.name} fill={idx % 2 === 0 ? "#1B4332" : "#B84E10"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : (
            <EmptyDataState
              title="Trend chart awaiting verified time-series data"
              description="Once facilities staff record at least 14 days of meter readings, water and electricity trends will appear here."
            />
          )}
        </div>
        <aside className="eco-card border-[#DEC8B7] bg-[#FAF5F0] p-5 lg:col-span-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#3B2418]">
            <Activity className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
            <span>Integrity summary</span>
          </div>
          <dl className="mt-4 space-y-3 text-xs">
            <div className="flex justify-between gap-2 border-b border-[#E5D6C8] pb-2.5">
              <dt className="text-[#5E4535]">Synthetic records in response</dt>
              <dd className="font-semibold text-[#0C241B]">
                {data.contains_synthetic_data ? "Yes — flagged" : "None"}
              </dd>
            </div>
            <div className="flex justify-between gap-2 border-b border-[#E5D6C8] pb-2.5">
              <dt className="text-[#5E4535]">Synthetic inclusion requested</dt>
              <dd className="font-semibold text-[#0C241B]">
                {data.include_synthetic_applied ? "Yes" : "No"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#5E4535]">Report export</dt>
              <dd className="font-semibold text-[#0C241B]">Formula-safe CSV</dd>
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
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8E4] pb-4">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#0C241B]">
          Institutional sustainability <span className="text-[#1B4332]">overview</span>
        </h1>
        <p className="mt-1 text-sm text-[#566B60]">
          Every indicator carries source traceability. Missing values never display silently as zero.
        </p>
      </div>

      <label className="flex cursor-pointer items-center gap-2.5 rounded-[10px] border border-[#DCE3DF] bg-white px-3.5 py-2 text-xs font-medium text-[#344A3F] shadow-sm transition-colors hover:border-[#B84E10]/50">
        <input
          type="checkbox"
          checked={includeSynthetic}
          onChange={onToggleSynthetic}
          className="h-4 w-4 accent-[#B84E10]"
        />
        <span>Include synthetic demo records</span>
      </label>
    </div>
  );
}
