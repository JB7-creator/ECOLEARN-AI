import {
  ArrowRight,
  BookOpen,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Leaf,
  Recycle,
  RefreshCw,
  Trophy,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  fetchBadges,
  fetchMyCertificates,
  fetchMyPointLedger,
  fetchMyStanding,
  type BadgeItem,
  type CertificateItem,
  type PointLedgerResponse,
  type StandingResponse,
} from "../api/challenges";
import { fetchStudentOverview, type StudentOverviewResponse } from "../api/student";
import { useAuth } from "../auth/AuthContext";
import { AwardsShowcase } from "../components/AwardsShowcase";
import { EmptyDataState, StatusPill } from "../components/ui";
import { getTopicVisual } from "../lib/topics";
import type { WorkspaceView } from "./RoleOverview";

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function StudentProgressPage({
  onNavigate,
}: {
  onNavigate: (view: WorkspaceView, topicSlug?: string) => void;
}) {
  const { user } = useAuth();
  const token = user && !user.previewOnly ? user.token : null;
  const [data, setData] = useState<StudentOverviewResponse | null>(null);
  const [badges, setBadges] = useState<BadgeItem[]>([]);
  const [ledger, setLedger] = useState<PointLedgerResponse | null>(null);
  const [certificates, setCertificates] = useState<CertificateItem[]>([]);
  const [standing, setStanding] = useState<StandingResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [overviewRes, badgeRes, ledgerRes, certRes, standingRes] = await Promise.all([
        fetchStudentOverview(token),
        fetchBadges(token).catch(() => ({ total_points: 0, items: [] })),
        fetchMyPointLedger(token).catch(() => null),
        fetchMyCertificates(token).catch(() => []),
        fetchMyStanding(token).catch(() => null),
      ]);
      setData(overviewRes);
      setBadges(badgeRes.items);
      setLedger(ledgerRes);
      setCertificates(certRes);
      setStanding(standingRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your progress summary.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!token) {
    return (
      <div className="space-y-5">
        <header className="border-b border-[#E3E9E4] pb-4">
          <h1 className="font-display text-2xl font-bold text-[#0C241B]">My progress</h1>
          <p className="mt-1 text-sm text-[#566B60]">
            Track approved lessons, assessments, verified challenge points, and personal actions.
          </p>
        </header>
        <EmptyDataState
          title="Sign in to view your personal record"
          description="Preview mode never fabricates grades, points, or carbon estimates. Sign in with your EcoLearn account to load your real learning and action progress."
        />
      </div>
    );
  }

  if (loading && !data) {
    return (
      <div className="space-y-5" aria-busy="true" role="status">
        <div className="h-10 w-64 animate-pulse rounded-[8px] bg-[#E8ECE9]" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="eco-card h-32 animate-pulse bg-[#EFF3F0]" />
          ))}
        </div>
        <div className="eco-card h-64 animate-pulse bg-[#EFF3F0]" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-4">
        <div role="alert" className="eco-card border-[#E6B993] bg-[#FFF4EB] p-5 text-sm text-[#7A3109]">
          <p className="font-semibold text-[#3B2418]">Could not load your progress</p>
          <p className="mt-1">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-3 inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[#B84E10] px-3.5 text-xs font-semibold text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const pct = data.education.completion_pct;
  const ringData = [
    { name: "Completed", value: pct ?? 0 },
    { name: "Remaining", value: Math.max(0, 100 - (pct ?? 0)) },
  ];

  const topicChartData = data.education.topics.map((t) => ({
    name: t.title.split(" ")[0],
    completed: t.completed_lesson_count,
    total: t.approved_lesson_count,
  }));

  return (
    <section aria-labelledby="progress-title" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E3E9E4] pb-4">
        <div>
          <h1 id="progress-title" className="font-display text-2xl font-bold text-[#0C241B]">
            My <span className="text-[#1B4332]">progress</span>
          </h1>
          <p className="mt-1 text-sm text-[#566B60]">
            Every figure below is calculated directly from your authenticated EcoLearn records.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-[9px] border border-[#DCE3DF] bg-white px-3.5 text-xs font-semibold text-[#344A3F] hover:border-[#B84E10] hover:text-[#B84E10] disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          Refresh
        </button>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <article className="eco-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#52645A]">Approved lessons</span>
            <BookOpen className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-[#0C241B] tabular-nums">
            {data.education.total_approved_lessons > 0
              ? `${data.education.completed_lessons} / ${data.education.total_approved_lessons}`
              : "No data"}
          </p>
          <p className="mt-1 text-xs text-[#566B60]">
            {pct !== null ? `${pct.toFixed(0)}% complete` : "Awaiting approved lessons"}
          </p>
        </article>

        <article className="eco-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#52645A]">Assessments</span>
            <ClipboardCheck className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-[#0C241B] tabular-nums">
            {data.education.assessments_completed}
          </p>
          <p className="mt-1 text-xs text-[#566B60]">
            {data.education.average_score_pct !== null
              ? `${data.education.assessments_passed} passed · ${data.education.average_score_pct}% avg`
              : "No attempts submitted yet"}
          </p>
        </article>

        <article className="eco-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#52645A]">Verified points</span>
            <Trophy className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-[#0C241B] tabular-nums">
            {data.challenges.verified_points} pts
          </p>
          <p className="mt-1 text-xs text-[#566B60]">
            {data.challenges.verified_count} verified · {data.challenges.pending_count} awaiting review
          </p>
        </article>

        <article className="eco-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#52645A]">Carbon estimate</span>
            <Calculator className="h-4 w-4 text-[#3B2418]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-[#0C241B] tabular-nums">
            {data.carbon.latest_total_kg_co2e !== null
              ? `${data.carbon.latest_total_kg_co2e.toFixed(1)} kg CO₂e`
              : "No data"}
          </p>
          <p className="mt-1 text-xs text-[#566B60]">
            {data.carbon.latest_period_label
              ? `${data.carbon.latest_period_label} · estimate only`
              : "Run a personal calculation"}
          </p>
        </article>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="eco-card flex flex-col items-center justify-center p-6 lg:col-span-4">
          <h2 className="self-start font-display text-base font-bold text-[#0C241B]">
            Overall completion
          </h2>
          <div className="relative mt-4 h-44 w-44">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={ringData}
                  dataKey="value"
                  innerRadius={56}
                  outerRadius={74}
                  startAngle={90}
                  endAngle={-270}
                  stroke="none"
                  cornerRadius={8}
                  isAnimationActive
                  animationDuration={700}
                  animationEasing="ease-out"
                >
                  <Cell fill="#1B4332" />
                  <Cell fill="#E6ECE8" />
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-display text-3xl font-bold text-[#0C241B] tabular-nums">
                {pct !== null ? `${Math.round(pct)}%` : "—"}
              </span>
              <span className="text-xs text-[#566B60]">Approved lessons</span>
            </div>
          </div>
          <p className="mt-2 text-center text-xs text-[#566B60]">
            Only approved lessons count toward completion.
          </p>
        </div>

        <div className="eco-card p-6 lg:col-span-8">
          <h2 className="font-display text-base font-bold text-[#0C241B]">
            Progress by topic
          </h2>
          <p className="mt-0.5 text-xs text-[#566B60]">
            Completed vs approved lessons across each sustainability topic.
          </p>
          {topicChartData.length === 0 ? (
            <div className="mt-4">
              <EmptyDataState
                title="No topic data available yet"
                description="Topics appear here once approved curriculum records are seeded."
              />
            </div>
          ) : (
            <div className="mt-4 h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topicChartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EDF1EE" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#344A3F" }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#566B60" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, borderColor: "#DFE6E1", fontSize: 12 }} />
                  <Bar dataKey="total" name="Approved lessons" fill="#DCE5DF" radius={[5, 5, 0, 0]} animationDuration={650} animationEasing="ease-out" />
                  <Bar dataKey="completed" name="Completed" fill="#1B4332" radius={[5, 5, 0, 0]} animationDuration={750} animationEasing="ease-out" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Topic-by-topic Accordion */}
      <details open className="eco-card group overflow-hidden">
        <summary className="flex cursor-pointer list-none items-center justify-between px-6 py-4 font-display text-base font-bold text-[#0C241B]">
          <span>Topic breakdown</span>
          <ChevronDown className="h-4 w-4 text-[#566B60] transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="divide-y divide-[#EDF1EE] border-t border-[#EDF1EE]">
          {data.education.topics.map((topic) => {
            const visual = getTopicVisual(topic.slug, topic.title);
            const tPct =
              topic.approved_lesson_count > 0
                ? Math.round((topic.completed_lesson_count / topic.approved_lesson_count) * 100)
                : 0;
            return (
              <div
                key={topic.id}
                className="flex flex-wrap items-center gap-4 px-6 py-3.5 hover:bg-[#FAFBFB]"
              >
                <img
                  src={visual.image}
                  alt={visual.imageAlt}
                  loading="lazy"
                  decoding="async"
                  className="h-12 w-16 shrink-0 rounded-[7px] object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-[#0C241B]">{topic.title}</p>
                  <div className="mt-1.5 flex items-center gap-3">
                    <div className="h-1.5 flex-1 max-w-xs overflow-hidden rounded-full bg-[#E6ECE8]">
                      <div
                        className="h-full rounded-full bg-[#1B4332] transition-all duration-500"
                        style={{ width: `${tPct}%` }}
                      />
                    </div>
                    <span className="text-xs font-medium text-[#566B60] tabular-nums">
                      {topic.completed_lesson_count} / {topic.approved_lesson_count}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate("education", topic.slug)}
                  className="inline-flex min-h-9 items-center gap-1 rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-xs font-semibold text-[#1B4332] hover:border-[#B84E10] hover:text-[#B84E10]"
                >
                  {topic.completed_lesson_count > 0 ? "Continue" : "Start"}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      </details>

      {/* Honesty notes on Waste & Carbon */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="eco-card flex items-start gap-3 p-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[9px] bg-[#E8F3EC] text-[#1B4332]">
            <Recycle className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-display text-sm font-bold text-[#0C241B]">Waste scans</h3>
              <StatusPill tone="muted" label={`${data.waste.classifications_count} advisory`} />
            </div>
            <p className="mt-1 text-xs leading-5 text-[#566B60]">{data.waste.note}</p>
          </div>
        </div>
        <div className="eco-card flex items-start gap-3 p-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[9px] bg-[#FAF3ED] text-[#3B2418]">
            <Leaf className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-display text-sm font-bold text-[#0C241B]">Personal carbon history</h3>
              <StatusPill tone="coffee" label={`${data.carbon.calculations_count} saved`} />
            </div>
            <p className="mt-1 text-xs leading-5 text-[#566B60]">
              {data.carbon.note}
              {data.carbon.latest_created_at ? ` Latest: ${formatDate(data.carbon.latest_created_at)}.` : ""}
            </p>
          </div>
        </div>
      </div>

      {/* Awards, Badges, Certificates & Itemized Points Ledger */}
      <AwardsShowcase
        standing={standing}
        badges={badges}
        ledger={ledger}
        certificates={certificates}
        recipientName={user?.displayName || data.profile.full_name || data.profile.email}
      />

      {/* Activity timeline */}
      <details open className="eco-card group overflow-hidden">
        <summary className="flex cursor-pointer list-none items-center justify-between px-6 py-4 font-display text-base font-bold text-[#0C241B]">
          <span>Recent activity ({data.recent_activity.length})</span>
          <ChevronDown className="h-4 w-4 text-[#566B60] transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="border-t border-[#EDF1EE] px-6 py-4">
          {data.recent_activity.length === 0 ? (
            <p className="text-sm text-[#566B60]">
              No activity recorded yet. Complete a lesson, classify an item, or submit a challenge to see it here.
            </p>
          ) : (
            <ul className="divide-y divide-[#EDF1EE]">
              {data.recent_activity.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1B4332]" aria-hidden="true" />
                    <span className="truncate text-[#0C241B]">{item.title}</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <StatusPill
                      tone={item.status === "verified" || item.status === "passed" || item.status === "completed" ? "forest" : item.status === "rejected" || item.status === "needs_review" ? "burnt" : "coffee"}
                      label={item.status.replace(/_/g, " ")}
                    />
                    <span className="text-xs text-[#687C71]">{formatDate(item.occurred_at)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>
    </section>
  );
}
