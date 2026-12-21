import {
  BookOpen,
  Calculator,
  ClipboardCheck,
  Droplets,
  Recycle,
  Trophy,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import type { UserRole } from "../api/client";
import { ROLE_LABELS } from "../auth/AuthContext";

export type WorkspaceView =
  | "dashboard"
  | "education"
  | "waste"
  | "resources"
  | "carbon"
  | "challenges"
  | "admin_users"
  | "reports";

interface RoleAction {
  title: string;
  description: string;
  view: WorkspaceView;
  icon: LucideIcon;
  state: string;
}

const ROLE_INTROS: Record<UserRole, string> = {
  student: "Learn about sustainability, take practical action and understand your own footprint.",
  educator: "Use approved learning material and review cohort learning progress.",
  waste_staff: "Review sorting activity, record collections and keep verified recovery evidence separate.",
  facilities_staff: "Record water and electricity readings, then investigate unusual usage.",
  management: "Review traceable institutional indicators and the evidence behind them.",
  admin: "Manage the campus workspace and inspect cross-module sustainability records.",
};

const ROLE_ACTIONS: Record<UserRole, RoleAction[]> = {
  student: [
    { title: "Continue learning", description: "Open approved sustainability lessons and assessments.", view: "education", icon: BookOpen, state: "No lesson progress yet" },
    { title: "Sort an item", description: "Get campus disposal guidance. A prediction is only advisory.", view: "waste", icon: Recycle, state: "Camera ready · model status shown in Waste" },
    { title: "Estimate your footprint", description: "See formula, factor version and assumptions together.", view: "carbon", icon: Calculator, state: "No saved calculation yet" },
    { title: "Join a challenge", description: "Submit an activity; points only follow authorized verification.", view: "challenges", icon: Trophy, state: "No submissions yet" },
  ],
  educator: [
    { title: "Approved lessons", description: "Browse the sustainability content available to learners.", view: "education", icon: BookOpen, state: "Content preview" },
    { title: "Cohort progress", description: "Review learning activity without exposing student answer keys.", view: "education", icon: UsersRound, state: "No cohort activity yet" },
  ],
  waste_staff: [
    { title: "Classification review", description: "Treat low-confidence predictions as a human-review task.", view: "waste", icon: Recycle, state: "Review queue is empty" },
    { title: "Collection records", description: "Record bulk collection separately from item classifications.", view: "waste", icon: ClipboardCheck, state: "No collections recorded" },
    { title: "Recovery evidence", description: "Only evidence-backed, authorized records count as recovered.", view: "waste", icon: ClipboardCheck, state: "No recovery records yet" },
  ],
  facilities_staff: [
    { title: "Log a meter reading", description: "Enter a cumulative or interval water/electricity reading.", view: "resources", icon: Droplets, state: "No readings recorded" },
    { title: "Investigate an alert", description: "An anomaly is a prompt to investigate, not proof of a fault.", view: "resources", icon: ClipboardCheck, state: "No open investigations" },
  ],
  management: [
    { title: "Institution overview", description: "Open traceable KPIs and clearly marked missing data.", view: "dashboard", icon: UsersRound, state: "Awaiting verified records" },
    { title: "Water and power", description: "Review facilities readings and investigation status.", view: "resources", icon: Droplets, state: "No readings recorded" },
    { title: "Waste and recovery", description: "Separate classification activity from verified recovery.", view: "waste", icon: Recycle, state: "No verified recovery yet" },
  ],
  admin: [
    { title: "Institution overview", description: "Review traceable indicators and source records.", view: "dashboard", icon: UsersRound, state: "Awaiting verified records" },
    { title: "Learning content", description: "Review approved lessons and assessment setup.", view: "education", icon: BookOpen, state: "Content preview" },
    { title: "Campus operations", description: "Inspect waste and facilities workflows.", view: "waste", icon: Recycle, state: "Operational preview" },
  ],
};

export function RoleOverview({
  role,
  previewOnly,
  onNavigate,
}: {
  role: UserRole;
  previewOnly: boolean;
  onNavigate: (view: WorkspaceView) => void;
}) {
  const actions = ROLE_ACTIONS[role];

  return (
    <section aria-labelledby="role-overview-title" className="space-y-7">
      <div className="flex flex-col justify-between gap-5 border-b border-[#2B624A] pb-6 sm:flex-row sm:items-end">
        <div className="max-w-2xl">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[#6B4531] bg-[#29170E] px-3 py-1 text-xs font-medium text-[#F6B384]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#E87A33]" />
            {previewOnly ? "Role preview · changes are not saved" : `${ROLE_LABELS[role]} workspace`}
          </div>
          <h1 id="role-overview-title" className="font-display text-3xl font-bold text-white sm:text-4xl">
            {role === "student" ? "Your campus sustainability" : `${ROLE_LABELS[role]} workspace`}
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-[#B7CBC0]">{ROLE_INTROS[role]}</p>
        </div>
        <p className="max-w-xs text-xs leading-5 text-[#B7CBC0]">
          Missing records stay marked as unavailable. Classifications, self-reports and verified outcomes are shown separately.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {actions.map(({ title, description, view, icon: Icon, state }) => (
          <button
            key={`${title}-${view}`}
            type="button"
            onClick={() => onNavigate(view)}
            className="group flex min-h-52 flex-col rounded-[8px] border border-[#2B624A] bg-[#143628] p-5 text-left transition-colors hover:border-[#E5884A] hover:bg-[#1B4332] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E87A33]"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-[6px] border border-[#6B4531] bg-[#29170E] text-[#F6B384]">
              <Icon className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="mt-5 font-display text-lg font-bold text-white">{title}</span>
            <span className="mt-2 flex-1 text-sm leading-5 text-[#B7CBC0]">{description}</span>
            <span className="mt-5 border-t border-[#2B624A] pt-3 text-xs font-medium text-[#F6B384]">{state}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
