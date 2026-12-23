import { useEffect, useState } from "react";
import {
  ArrowRight,
  Award,
  BookOpen,
  Calculator,
  ChevronDown,
  ClipboardCheck,
  Clock,
  Droplets,
  Leaf,
  Recycle,
  Target,
  Trophy,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import type { UserRole } from "../api/client";
import { fetchStudentOverview, type StudentOverviewResponse } from "../api/student";
import { ROLE_LABELS, useAuth } from "../auth/AuthContext";
import { PageBanner, StatusPill } from "../components/ui";
import { HERO_MEDIA } from "../lib/media";
import { getTopicVisual, sdgBadgeClass, SUSTAINABILITY_TOPICS } from "../lib/topics";

export type WorkspaceView =
  | "dashboard"
  | "education"
  | "waste"
  | "resources"
  | "carbon"
  | "challenges"
  | "progress"
  | "admin_users";

interface RoleAction {
  title: string;
  description: string;
  view: WorkspaceView;
  icon: LucideIcon;
  state: string;
  accent: string;
}

const ROLE_INTROS: Record<UserRole, string> = {
  student:
    "Explore approved sustainability lessons, sort campus waste, estimate your footprint, and join verified green challenges.",
  educator:
    "Access approved curriculum materials and track cohort learning outcomes across sustainability topics.",
  waste_staff:
    "Review low-confidence classifications, log bulk collections, and record evidence-backed waste recovery.",
  facilities_staff:
    "Log water and electricity meter readings, monitor trends, and investigate consumption anomalies.",
  management:
    "Review traceable institutional sustainability indicators and the source records behind every figure.",
  admin:
    "Manage campus accounts, roles, curriculum content, and cross-module sustainability records.",
};

const ROLE_ACTIONS: Record<Exclude<UserRole, "student">, RoleAction[]> = {
  educator: [
    {
      title: "Approved lessons",
      description: "Browse the 7-topic sustainability curriculum available to learners.",
      view: "education",
      icon: BookOpen,
      state: "Curriculum catalogue",
      accent: "bg-[#E8F3EC] text-[#1B4332]",
    },
    {
      title: "Cohort progress",
      description: "Monitor learner attempts and pass rates without exposing answer keys.",
      view: "education",
      icon: UsersRound,
      state: "View cohort analytics",
      accent: "bg-[#FFF2E8] text-[#B84E10]",
    },
  ],
  waste_staff: [
    {
      title: "Classification review",
      description: "Inspect AI waste predictions and handle low-confidence items flagged for review.",
      view: "waste",
      icon: Recycle,
      state: "Human-in-the-loop queue",
      accent: "bg-[#E8F3EC] text-[#1B4332]",
    },
    {
      title: "Collection records",
      description: "Log bulk waste collection weights separately from individual item classifications.",
      view: "waste",
      icon: ClipboardCheck,
      state: "Record campus pickup",
      accent: "bg-[#FFF2E8] text-[#B84E10]",
    },
    {
      title: "Verified recovery",
      description: "Attach partner evidence keys so only verified quantities count as recovered.",
      view: "waste",
      icon: Award,
      state: "Evidence required",
      accent: "bg-[#FAF3ED] text-[#3B2418]",
    },
  ],
  facilities_staff: [
    {
      title: "Log a meter reading",
      description: "Enter cumulative or interval water and electricity readings per building.",
      view: "resources",
      icon: Droplets,
      state: "Manual & IoT-ready",
      accent: "bg-[#E9F4FA] text-[#124B6B]",
    },
    {
      title: "Investigate alerts",
      description: "Review statistical anomalies as prompts for inspection, never automatic proof of a fault.",
      view: "resources",
      icon: ClipboardCheck,
      state: "Open anomaly queue",
      accent: "bg-[#FFF2E8] text-[#B84E10]",
    },
    {
      title: "Institutional carbon",
      description: "Estimate building-level emissions using versioned, cited emission factors.",
      view: "carbon",
      icon: Calculator,
      state: "Deterministic formulas",
      accent: "bg-[#E8F3EC] text-[#1B4332]",
    },
  ],
  management: [
    {
      title: "Institution overview",
      description: "Inspect traceable KPIs and clearly flagged missing data.",
      view: "dashboard",
      icon: UsersRound,
      state: "Executive view",
      accent: "bg-[#E8F3EC] text-[#1B4332]",
    },
    {
      title: "Water and power",
      description: "Review facilities readings, forecasts, and investigation statuses.",
      view: "resources",
      icon: Droplets,
      state: "Resource telemetry",
      accent: "bg-[#E9F4FA] text-[#124B6B]",
    },
    {
      title: "Waste and recovery",
      description: "Keep advisory item classifications separate from verified recovery.",
      view: "waste",
      icon: Recycle,
      state: "Recovery evidence",
      accent: "bg-[#FFF2E8] text-[#B84E10]",
    },
  ],
  admin: [
    {
      title: "People and roles",
      description: "Assign staff roles and activate or deactivate campus accounts.",
      view: "admin_users",
      icon: UsersRound,
      state: "Audit logged",
      accent: "bg-[#FFF2E8] text-[#B84E10]",
    },
    {
      title: "Learning content",
      description: "Inspect approved sustainability topics and assessment configuration.",
      view: "education",
      icon: BookOpen,
      state: "Curriculum hub",
      accent: "bg-[#E8F3EC] text-[#1B4332]",
    },
    {
      title: "Campus operations",
      description: "Oversee waste sorting, meter readings, and challenge verification.",
      view: "waste",
      icon: Recycle,
      state: "Operational view",
      accent: "bg-[#FAF3ED] text-[#3B2418]",
    },
  ],
};

function ProgressRing({ percent }: { percent: number | null }) {
  const safe = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  const data = [
    { name: "Done", value: safe },
    { name: "Remaining", value: Math.max(0, 100 - safe) },
  ];
  return (
    <div className="relative h-28 w-28 shrink-0">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            innerRadius={38}
            outerRadius={50}
            startAngle={90}
            endAngle={-270}
            stroke="none"
            cornerRadius={8}
          >
            <Cell fill="#1B4332" />
            <Cell fill="#E6ECE8" />
          </Pie>
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-xl font-bold text-[#0C241B] tabular-nums">
          {percent === null ? "—" : `${Math.round(safe)}%`}
        </span>
        <span className="text-[10px] font-medium text-[#566B60]">
          {percent === null ? "No data" : "Complete"}
        </span>
      </div>
    </div>
  );
}

function StudentOverview({
  displayName,
  previewOnly,
  onNavigate,
}: {
  displayName: string;
  previewOnly: boolean;
  onNavigate: (view: WorkspaceView, topicSlug?: string) => void;
}) {
  const { user } = useAuth();
  const token = user && !previewOnly ? user.token : null;
  const [overview, setOverview] = useState<StudentOverviewResponse | null>(null);
  const [loading, setLoading] = useState(Boolean(token));
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (!token) {
      setOverview(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetchStudentOverview(token)
      .then((res) => {
        if (!cancelled) setOverview(res);
      })
      .catch(() => {
        if (!cancelled) setOverview(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const firstName =
    overview?.profile.full_name?.trim().split(/\s+/)[0] ||
    (displayName ? displayName.trim().split(/\s+/)[0] : "");

  // Use live backend topic list when available; otherwise show the 7 baseline topic cards (without fake progress)
  const displayTopics =
    overview && overview.education.topics.length > 0
      ? overview.education.topics.map((t) => {
          const visual = getTopicVisual(t.slug, t.title);
          return {
            slug: t.slug,
            title: t.title,
            description: t.description || visual.description,
            sdgTags: t.sdg_tags.length > 0 ? t.sdg_tags : visual.sdgTags,
            image: visual.image,
            imageAlt: visual.imageAlt,
            accentBg: visual.accentBg,
            accentText: visual.accentText,
            icon: visual.icon,
            approvedLessonCount: t.approved_lesson_count,
            completedLessonCount: t.completed_lesson_count,
            estimatedMinutes: t.estimated_minutes,
          };
        })
      : SUSTAINABILITY_TOPICS.map((t) => ({
          slug: t.slug,
          title: t.title,
          description: t.description,
          sdgTags: t.sdgTags,
          image: t.image,
          imageAlt: t.imageAlt,
          accentBg: t.accentBg,
          accentText: t.accentText,
          icon: t.icon,
          approvedLessonCount: null as number | null,
          completedLessonCount: null as number | null,
          estimatedMinutes: null as number | null,
        }));

  const filteredTopics = displayTopics.filter((topic) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      topic.title.toLowerCase().includes(q) ||
      topic.description.toLowerCase().includes(q) ||
      topic.sdgTags.some((tag) => tag.toLowerCase().includes(q))
    );
  });

  const completionPct = overview ? overview.education.completion_pct : null;
  const completedLessons = overview ? overview.education.completed_lessons : null;
  const totalLessons = overview ? overview.education.total_approved_lessons : null;
  const verifiedPoints = overview ? overview.challenges.verified_points : null;
  const assessmentsCompleted = overview ? overview.education.assessments_completed : null;

  return (
    <section aria-labelledby="student-overview-title" className="space-y-6">
      {/* Top Hero + Real Progress Summary Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <div className="relative flex h-full min-h-[220px] overflow-hidden rounded-[16px] bg-[#0B1F17] text-white shadow-[0_14px_34px_-18px_rgba(11,31,23,0.48)]">
            <img
              src={HERO_MEDIA.studentHome.src}
              alt={HERO_MEDIA.studentHome.alt}
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-700 hover:scale-[1.02]"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-[linear-gradient(90deg,rgba(11,31,23,0.92)_0%,rgba(11,31,23,0.82)_34%,rgba(11,31,23,0.36)_54%,rgba(11,31,23,0.06)_72%,transparent_100%)] max-md:bg-[linear-gradient(180deg,rgba(11,31,23,0.88)_0%,rgba(11,31,23,0.68)_62%,rgba(11,31,23,0.28)_100%)]"
            />
            <div className="relative z-10 flex flex-1 flex-col justify-between gap-5 p-6 sm:p-8">
              <div>
                <p className="inline-flex w-fit items-center gap-2 rounded-full border border-white/25 bg-[#0B1F17]/55 px-3 py-1 text-xs font-medium text-[#E8F1EC] backdrop-blur-sm">
                  <Leaf className="h-3.5 w-3.5 text-[#A7E2BC]" aria-hidden="true" />
                  {previewOnly
                    ? "Preview workspace · sign in to save"
                    : "Campus sustainability workspace"}
                </p>
                <h1
                  id="student-overview-title"
                  className="mt-3 font-display text-2xl font-bold leading-tight text-white sm:text-[2.15rem]"
                >
                  {firstName ? (
                    <>
                      Welcome back, <span className="text-[#E87A33]">{firstName}</span>
                    </>
                  ) : (
                    <>
                      Learn today, <span className="text-[#E87A33]">green tomorrow</span>
                    </>
                  )}
                </h1>
                <p className="mt-2 max-w-md text-sm leading-6 text-white/90">
                  Build sustainability knowledge from approved lessons, check waste sorting rules, and track your real impact.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigate("education")}
                  className="inline-flex min-h-10 items-center gap-2 rounded-[10px] bg-[#B84E10] px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#9E3F0B]"
                >
                  Continue learning
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate("waste")}
                  className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-white/30 bg-[#0B1F17]/50 px-4 py-2 text-sm font-semibold text-white backdrop-blur-sm transition-colors hover:bg-[#0B1F17]/70"
                >
                  <Recycle className="h-4 w-4" aria-hidden="true" />
                  Sort an item
                </button>
              </div>
            </div>
            {HERO_MEDIA.studentHome.caption ? (
              <span className="pointer-events-none absolute bottom-3.5 right-4 z-10 hidden items-center rounded-full border border-white/25 bg-[#0B1F17]/55 px-3 py-1 text-[11px] font-medium text-white backdrop-blur-sm sm:inline-flex">
                {HERO_MEDIA.studentHome.caption}
              </span>
            ) : null}
          </div>
        </div>

        {/* Genuine Learning Progress Card */}
        <div className="eco-card flex flex-col justify-between p-5 sm:p-6 lg:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-[#0C241B]">
                Learning progress
              </h2>
              <p className="text-xs text-[#566B60]">
                {previewOnly ? "Sign in to load your record" : loading ? "Updating…" : "Your live campus record"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("progress")}
              className="text-xs font-semibold text-[#B84E10] hover:text-[#9E3F0B]"
            >
              View details
            </button>
          </div>

          {loading ? (
            <div className="my-5 flex items-center gap-4" aria-busy="true">
              <div className="h-28 w-28 animate-pulse rounded-full bg-[#EFF3F0]" />
              <div className="flex-1 space-y-2.5">
                <div className="h-4 animate-pulse rounded bg-[#EFF3F0]" />
                <div className="h-4 animate-pulse rounded bg-[#EFF3F0]" />
                <div className="h-4 animate-pulse rounded bg-[#EFF3F0]" />
              </div>
            </div>
          ) : (
            <div className="my-4 flex items-center gap-5">
              <ProgressRing percent={completionPct} />
              <div className="flex-1 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[#52645A]">
                    <BookOpen className="h-3.5 w-3.5 text-[#1B4332]" aria-hidden="true" />
                    Lessons
                  </span>
                  <span className="font-display text-sm font-bold text-[#0C241B] tabular-nums">
                    {totalLessons !== null && completedLessons !== null
                      ? `${completedLessons} / ${totalLessons}`
                      : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[#52645A]">
                    <ClipboardCheck className="h-3.5 w-3.5 text-[#B84E10]" aria-hidden="true" />
                    Assessments
                  </span>
                  <span className="font-display text-sm font-bold text-[#0C241B] tabular-nums">
                    {assessmentsCompleted !== null ? assessmentsCompleted : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[#52645A]">
                    <Trophy className="h-3.5 w-3.5 text-[#3B2418]" aria-hidden="true" />
                    Verified pts
                  </span>
                  <span className="font-display text-sm font-bold text-[#0C241B] tabular-nums">
                    {verifiedPoints !== null ? verifiedPoints : "—"}
                  </span>
                </div>
              </div>
            </div>
          )}

          <div className="rounded-[9px] border border-[#E2EAE5] bg-[#F5F9F6] px-3 py-2 text-xs text-[#344A3F]">
            {previewOnly
              ? "Preview mode never shows fabricated progress or points."
              : completedLessons && completedLessons > 0
                ? `${completedLessons} approved lesson${completedLessons === 1 ? "" : "s"} completed so far.`
                : "Choose any topic below to complete your first approved lesson."}
          </div>
        </div>
      </div>

      {/* Topic Catalogue Header & Search */}
      <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
        <div>
          <h2 className="font-display text-xl font-bold text-[#0C241B]">
            Sustainability <span className="text-[#1B4332]">topics</span>
          </h2>
          <p className="mt-0.5 text-sm text-[#566B60]">
            Seven core modules connecting learning to campus action.
          </p>
        </div>
        <div className="w-full sm:w-64">
          <label htmlFor="topic-search" className="sr-only">
            Filter topics
          </label>
          <input
            id="topic-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search topics or SDG…"
            className="min-h-10 w-full rounded-[10px] border border-[#DCE3DF] bg-white px-3.5 text-sm text-[#0C241B] placeholder:text-[#7D8F85] transition-colors focus:border-[#B84E10] focus:outline-none"
          />
        </div>
      </div>

      {/* Photographic Topic Grid + Green Challenge Spotlight */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {filteredTopics.map((topic) => {
          const Icon = topic.icon;
          const started = (topic.completedLessonCount ?? 0) > 0;
          return (
            <button
              key={topic.slug}
              type="button"
              onClick={() => onNavigate("education", topic.slug)}
              className="eco-card-interactive group flex flex-col overflow-hidden text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B84E10]"
            >
              <div className="relative h-36 w-full overflow-hidden bg-[#E8F1EC]">
                <img
                  src={topic.image}
                  alt={topic.imageAlt}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.06]"
                />
                <span
                  className={`absolute left-3 top-3 flex h-9 w-9 items-center justify-center rounded-full shadow-md ${topic.accentBg} ${topic.accentText}`}
                >
                  <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                </span>
              </div>
              <div className="flex flex-1 flex-col p-4">
                <h3 className="font-display text-[15px] font-bold leading-snug text-[#0C241B] transition-colors group-hover:text-[#B84E10]">
                  {topic.title}
                </h3>
                <p className="mt-1.5 flex-1 text-xs leading-5 text-[#566B60]">
                  {topic.description}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {topic.sdgTags.map((tag) => (
                    <span
                      key={tag}
                      className={`rounded-[5px] border px-2 py-0.5 text-[10.5px] font-semibold ${sdgBadgeClass(tag)}`}
                    >
                      {tag}
                    </span>
                  ))}
                  {topic.approvedLessonCount !== null ? (
                    <span className="text-[11px] font-medium text-[#566B60] tabular-nums">
                      {topic.completedLessonCount}/{topic.approvedLessonCount} lessons
                    </span>
                  ) : null}
                </div>
                <div className="mt-3.5 flex items-center justify-between border-t border-[#EDF1EE] pt-3 text-xs">
                  <span className="inline-flex items-center gap-1 font-semibold text-[#1B4332] group-hover:text-[#B84E10]">
                    {started ? "Continue learning" : "Start learning"}
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </span>
                  {topic.estimatedMinutes ? (
                    <span className="inline-flex items-center gap-1 text-[#687C71] tabular-nums">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {topic.estimatedMinutes} min
                    </span>
                  ) : null}
                </div>
              </div>
            </button>
          );
        })}

        {/* Green Challenges Spotlight Card */}
        <button
          type="button"
          onClick={() => onNavigate("challenges")}
          className="eco-card-interactive group flex min-h-[260px] flex-col overflow-hidden text-left"
        >
          <div className="relative h-36 w-full overflow-hidden bg-[#EFF3F0]">
            <img
              src="/images/ecolearn/challenge-tree-planting.jpg"
              alt="Students planting a sapling on campus"
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.06]"
            />
            <span className="absolute left-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-[#B84E10] text-white shadow-md">
              <Target className="h-[18px] w-[18px]" aria-hidden="true" />
            </span>
          </div>
          <div className="flex flex-1 flex-col bg-[#FFF7F0] p-4">
            <h3 className="font-display text-[15px] font-bold text-[#B84E10]">
              Green challenges
            </h3>
            <p className="mt-1.5 flex-1 text-xs leading-5 text-[#5B3A26]">
              Take part in campus actions. Points count only after independent staff verification.
            </p>
            <div className="mt-3.5 flex items-center justify-between border-t border-[#F0D5BF] pt-3">
              <span className="inline-flex items-center gap-1.5 rounded-[7px] bg-[#B84E10] px-3 py-1.5 text-xs font-semibold text-white transition-colors group-hover:bg-[#9E3F0B]">
                Join a challenge
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </div>
          </div>
        </button>
      </div>

      {/* Quick Actions Strip */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <button
          type="button"
          onClick={() => onNavigate("waste")}
          className="eco-card-interactive group flex items-center gap-4 p-4 text-left"
        >
          <div className="h-20 w-24 shrink-0 overflow-hidden rounded-[9px] bg-[#EFF3F0]">
            <img
              src="/images/ecolearn/topic-waste.jpg"
              alt="Campus recycling bins"
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-base font-bold text-[#0C241B]">
                Sort a waste item
              </h3>
              <StatusPill tone="muted" label="Advisory" />
            </div>
            <p className="mt-1 text-xs leading-5 text-[#566B60]">
              Upload an item photo for bin guidance. Classification is not proof of recycling.
            </p>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-[#566B60] transition-transform group-hover:translate-x-1 group-hover:text-[#B84E10]" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate("carbon")}
          className="eco-card-interactive group flex items-center gap-4 p-4 text-left"
        >
          <span className="flex h-20 w-24 shrink-0 items-center justify-center rounded-[9px] bg-[#E8F3EC] text-[#1B4332]">
            <Calculator className="h-8 w-8" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-base font-bold text-[#0C241B]">
                Estimate carbon footprint
              </h3>
              <StatusPill tone="forest" label="Versioned factors" />
            </div>
            <p className="mt-1 text-xs leading-5 text-[#566B60]">
              Calculate transport, electricity, and waste estimates with cited assumptions.
            </p>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-[#566B60] transition-transform group-hover:translate-x-1 group-hover:text-[#B84E10]" aria-hidden="true" />
        </button>
      </div>

      {/* Collapsible Recent Activity (Real records only) */}
      {!previewOnly && overview ? (
        <details className="eco-card group overflow-hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 font-display text-base font-bold text-[#0C241B]">
            <span>Recent activity ({overview.recent_activity.length})</span>
            <ChevronDown className="h-4 w-4 text-[#566B60] transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="border-t border-[#EDF1EE] px-5 py-3">
            {overview.recent_activity.length === 0 ? (
              <p className="py-2 text-sm text-[#566B60]">
                No recorded activity yet. Complete a lesson or submit a challenge to see updates here.
              </p>
            ) : (
              <ul className="divide-y divide-[#EDF1EE]">
                {overview.recent_activity.slice(0, 6).map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                    <button
                      type="button"
                      onClick={() => onNavigate(item.target_view)}
                      className="truncate text-left font-medium text-[#0C241B] hover:text-[#B84E10]"
                    >
                      {item.title}
                    </button>
                    <StatusPill
                      tone={item.status === "verified" || item.status === "passed" || item.status === "completed" ? "forest" : item.status === "rejected" || item.status === "needs_review" ? "burnt" : "coffee"}
                      label={item.status.replace(/_/g, " ")}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </details>
      ) : null}
    </section>
  );
}

export function RoleOverview({
  role,
  displayName = "",
  previewOnly,
  onNavigate,
}: {
  role: UserRole;
  displayName?: string;
  previewOnly: boolean;
  onNavigate: (view: WorkspaceView, topicSlug?: string) => void;
}) {
  if (role === "student") {
    return (
      <StudentOverview
        displayName={displayName}
        previewOnly={previewOnly}
        onNavigate={onNavigate}
      />
    );
  }

  const actions = ROLE_ACTIONS[role];
  const heroMedia =
    role === "waste_staff"
      ? HERO_MEDIA.wasteStaff
      : role === "facilities_staff"
        ? HERO_MEDIA.facilitiesStaff
        : HERO_MEDIA.defaultCampus;

  return (
    <section aria-labelledby="role-overview-title" className="space-y-6">
      <PageBanner
        eyebrow={previewOnly ? `${ROLE_LABELS[role]} preview` : `MNUC ${ROLE_LABELS[role]} workspace`}
        title={ROLE_LABELS[role]}
        accentWord="workspace"
        description={ROLE_INTROS[role]}
        imageSrc={heroMedia.src}
        imageAlt={heroMedia.alt}
        caption={heroMedia.caption}
      >
        <p className="text-xs text-white/80">
          Classifications, self-reports, and verified institutional records are kept strictly separate.
        </p>
      </PageBanner>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {actions.map(({ title, description, view, icon: Icon, state, accent }) => (
          <button
            key={`${title}-${view}`}
            type="button"
            onClick={() => onNavigate(view)}
            className="eco-card-interactive group flex min-h-48 flex-col p-5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B84E10]"
          >
            <span className={`flex h-11 w-11 items-center justify-center rounded-[10px] ${accent}`}>
              <Icon className="h-5 w-5" aria-hidden="true" />
            </span>
            <h2 className="mt-4 font-display text-lg font-bold text-[#0C241B] transition-colors group-hover:text-[#B84E10]">
              {title}
            </h2>
            <p className="mt-1.5 flex-1 text-sm leading-6 text-[#566B60]">{description}</p>
            <div className="mt-4 flex items-center justify-between border-t border-[#EDF1EE] pt-3 text-xs font-semibold text-[#1B4332]">
              <span>{state}</span>
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1 group-hover:text-[#B84E10]" aria-hidden="true" />
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
