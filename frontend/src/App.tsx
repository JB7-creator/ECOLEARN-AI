import { lazy, Suspense, useEffect, useState, type ComponentType } from "react";
import {
  BookOpen,
  Calculator,
  ChevronRight,
  Droplets,
  LayoutGrid,
  LogOut,
  Menu,
  Recycle,
  TrendingUp,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { AuthProvider, ROLE_LABELS, useAuth } from "./auth/AuthContext";
import type { UserRole } from "./api/client";
import { NotificationBell } from "./components/NotificationBell";
import { StudentShell } from "./components/StudentShell";
import { BrandWordmark, StatusPill } from "./components/ui";
import { AuthEntry } from "./features/AuthEntry";
import { AdminUsersModule } from "./features/AdminUsers";
import { RoleSelection } from "./features/RoleSelection";
import { PrivacyPolicyPage, TermsOfUsePage } from "./features/Legal";
import {
  ChallengesModule,
  DashboardModule,
  EducationModule,
  ResourcesModule,
} from "./features/Modules";
import { RoleOverview, type WorkspaceView } from "./features/RoleOverview";
import { WasteModule } from "./features/WasteModule";

type ViewKey = WorkspaceView;

const CarbonModule = lazy(() =>
  import("./features/CarbonModule").then(({ CarbonModule: Component }) => ({ default: Component })),
);
const StudentProgressPage = lazy(() =>
  import("./features/StudentProgressPage").then(({ StudentProgressPage: Component }) => ({
    default: Component,
  })),
);

function ModuleLoading() {
  return (
    <div
      role="status"
      className="eco-card flex items-center gap-3 px-5 py-6 text-sm text-[#52645A]"
    >
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#DFE6E1] border-t-[#B84E10]" />
      <span>Opening workspace…</span>
    </div>
  );
}

const NAV_ITEMS: {
  key: ViewKey;
  label: string;
  subtitle: string;
  icon: ComponentType<{ className?: string }>;
}[] = [
  { key: "dashboard", label: "Overview", subtitle: "Workspace summary", icon: LayoutGrid },
  { key: "education", label: "Education", subtitle: "Topic catalogue & assessments", icon: BookOpen },
  { key: "waste", label: "Waste sorting", subtitle: "Classification & recovery", icon: Recycle },
  { key: "resources", label: "Water & power", subtitle: "Meter readings & anomalies", icon: Droplets },
  { key: "carbon", label: "Carbon calculator", subtitle: "Footprint estimates", icon: Calculator },
  { key: "challenges", label: "Green challenges", subtitle: "Verified participation", icon: Trophy },
  { key: "progress", label: "My progress", subtitle: "Personal learning record", icon: TrendingUp },
  { key: "admin_users", label: "People & roles", subtitle: "Access & audit trail", icon: Users },
];

const ROLE_NAV: Record<UserRole, ViewKey[]> = {
  student: ["dashboard", "education", "waste", "carbon", "challenges", "progress"],
  educator: ["dashboard", "education", "challenges"],
  waste_staff: ["dashboard", "waste", "challenges"],
  facilities_staff: ["dashboard", "resources", "carbon", "challenges"],
  management: ["dashboard", "education", "waste", "resources", "carbon", "challenges"],
  admin: ["dashboard", "admin_users", "education", "waste", "resources", "carbon", "challenges"],
};

const PREVIEW_ROLES: UserRole[] = [
  "student",
  "educator",
  "waste_staff",
  "facilities_staff",
  "management",
  "admin",
];

function userInitials(name: string, email: string): string {
  const source = (name || email || "EL").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

function WorkspaceShell() {
  const { user, signOut, signInPreview } = useAuth();
  const [active, setActive] = useState<ViewKey>("dashboard");
  const [pendingTopicSlug, setPendingTopicSlug] = useState<string | null>(null);
  const [includeSynthetic, setIncludeSynthetic] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (!user) return <AuthEntry />;
  if (!user.previewOnly && user.roleSelectionPending) return <RoleSelection />;

  const visibleNavItems = NAV_ITEMS.filter((item) => ROLE_NAV[user.role].includes(item.key));
  const currentNav = visibleNavItems.find((item) => item.key === active) ?? visibleNavItems[0];

  const navigateTo = (view: ViewKey, topicSlug?: string) => {
    if (!ROLE_NAV[user.role].includes(view)) return;
    setPendingTopicSlug(topicSlug ?? null);
    setActive(view);
    setMobileMenuOpen(false);
  };

  const changePreviewRole = (role: UserRole) => {
    if (!user.previewOnly) return;
    signInPreview(role, user.authProvider, user.email);
    setPendingTopicSlug(null);
    setActive("dashboard");
    setMobileMenuOpen(false);
  };

  const renderView = () => {
    switch (active) {
      case "education":
        return (
          <EducationModule
            initialTopicSlug={pendingTopicSlug}
            onClearInitialTopic={() => setPendingTopicSlug(null)}
            onNavigate={navigateTo}
          />
        );
      case "waste":
        return <WasteModule />;
      case "resources":
        return <ResourcesModule />;
      case "carbon":
        return <CarbonModule />;
      case "challenges":
        return <ChallengesModule />;
      case "progress":
        return user.role === "student" ? (
          <StudentProgressPage onNavigate={navigateTo} />
        ) : (
          <RoleOverview role={user.role} displayName={user.displayName} previewOnly={user.previewOnly} onNavigate={navigateTo} />
        );
      case "admin_users":
        return user.previewOnly || !user.token ? (
          <div className="eco-card border-[#F0C29E] bg-[#FFF4EB] p-6 text-[#3B2418]">
            <h2 className="font-display text-xl font-bold text-[#0C241B]">
              Live administrator session required
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-[#5B290F]">
              Role management changes real campus accounts, so it is disabled in preview mode. Sign
              in with an administrator account to manage people and roles.
            </p>
          </div>
        ) : (
          <AdminUsersModule token={user.token} />
        );
      default:
        return user.role === "management" || user.role === "admin" ? (
          <DashboardModule
            includeSynthetic={includeSynthetic}
            onToggleSynthetic={() => setIncludeSynthetic((previous) => !previous)}
          />
        ) : (
          <RoleOverview
            role={user.role}
            displayName={user.previewOnly ? "" : user.displayName}
            previewOnly={user.previewOnly}
            onNavigate={navigateTo}
          />
        );
    }
  };

  // Dedicated Student Top-Navigation Workspace Shell
  if (user.role === "student") {
    return (
      <StudentShell
        active={active}
        onNavigate={navigateTo}
        onSwitchPreviewRole={changePreviewRole}
      >
        <Suspense fallback={<ModuleLoading />}>{renderView()}</Suspense>
      </StudentShell>
    );
  }

  // Preserved Sidebar Workspace Shell for Staff / Educator / Management / Admin roles
  const displayName = user.previewOnly ? "Campus preview" : user.displayName || user.email;
  const initials = userInitials(user.displayName, user.email);

  const navButtons = (mobile = false) =>
    visibleNavItems.map(({ key, label, icon: Icon }) => {
      const isSelected = active === key;
      return (
        <button
          key={key}
          type="button"
          aria-current={isSelected ? "page" : undefined}
          onClick={() => {
            setPendingTopicSlug(null);
            setActive(key);
            if (mobile) setMobileMenuOpen(false);
          }}
          className={`group flex min-h-11 w-full items-center gap-3 rounded-[10px] px-3.5 py-2.5 text-left text-sm font-medium transition-all duration-150 ${
            isSelected
              ? "bg-[#B84E10] font-semibold text-white shadow-[0_6px_14px_-6px_rgba(184,78,16,0.65)]"
              : "text-[#3B4F44] hover:bg-[#F2F6F3] hover:text-[#0C241B]"
          }`}
        >
          <Icon
            className={`h-[18px] w-[18px] shrink-0 transition-colors ${
              isSelected ? "text-white" : "text-[#63786D] group-hover:text-[#1B4332]"
            }`}
            aria-hidden="true"
          />
          <span className="truncate">{label}</span>
        </button>
      );
    });

  return (
    <div className="flex min-h-screen bg-[#F7F9F8] text-[#0C241B]">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col justify-between border-r border-[#E2E8E4] bg-white lg:flex">
        <div className="flex flex-col">
          <div className="flex flex-col items-start gap-1.5 border-b border-[#EDF1EE] px-5 py-5">
            <BrandWordmark tone="light" width={196} />
            <p className="pl-0.5 text-xs font-medium text-[#566B60]">MNUC Campus</p>
          </div>
          <nav aria-label={`${ROLE_LABELS[user.role]} navigation`} className="space-y-1 p-3.5">
            {navButtons()}
          </nav>
        </div>

        <div className="border-t border-[#EDF1EE] bg-[#FAFBFB] p-3.5">
          <div className="flex items-center justify-between gap-2.5 rounded-[10px] border border-[#E6ECE8] bg-white p-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E8F1EC] font-display text-xs font-bold text-[#1B4332]">
                {initials}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[#0C241B]">{displayName}</p>
                <p className="truncate text-[11px] font-medium text-[#566B60]">
                  MNUC {ROLE_LABELS[user.role]}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              aria-label="Sign out"
              title="Sign out"
              className="rounded-[8px] p-2 text-[#566B60] transition-colors hover:bg-[#FFF2E8] hover:text-[#B84E10]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>

      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            className="fixed inset-0 bg-[#0C241B]/40 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 flex w-72 max-w-[85vw] flex-col justify-between border-r border-[#E2E8E4] bg-white p-4 shadow-2xl">
            <div>
              <div className="flex items-center justify-between border-b border-[#EDF1EE] pb-4">
                <BrandWordmark tone="light" width={170} />
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded-[8px] p-2 text-[#566B60] hover:bg-[#F2F6F3]"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              <nav id="mobile-workspace-navigation" aria-label={`${ROLE_LABELS[user.role]} navigation`} className="mt-4 space-y-1">
                {navButtons(true)}
              </nav>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-[#EDF1EE] pt-4">
              <span className="truncate text-xs font-medium text-[#344A3F]">{ROLE_LABELS[user.role]}</span>
              <button
                type="button"
                onClick={() => void signOut()}
                className="flex min-h-10 items-center gap-1.5 rounded-[8px] border border-[#DFE6E1] bg-white px-3 text-xs font-semibold text-[#344A3F]"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sign out
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8E4] bg-white/95 px-4 py-3 backdrop-blur-md sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-workspace-navigation"
              className="rounded-[8px] border border-[#DFE6E1] bg-white p-2 text-[#0C241B] hover:border-[#B84E10] lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex min-w-0 items-center gap-1.5 text-sm">
              <span className="hidden font-medium text-[#566B60] sm:inline">{currentNav?.label}</span>
              <ChevronRight className="hidden h-4 w-4 text-[#A4B3AA] sm:inline" aria-hidden="true" />
              <span className="truncate font-display font-semibold text-[#0C241B]">
                {currentNav?.key === "dashboard" ? `${ROLE_LABELS[user.role]} workspace` : currentNav?.subtitle}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <NotificationBell onNavigate={(view) => navigateTo(view)} />
            {user.previewOnly ? (
              <div className="flex items-center gap-2">
                <label htmlFor="role-preview-switcher" className="sr-only">Preview workspace role</label>
                <select
                  id="role-preview-switcher"
                  value={user.role}
                  onChange={(event) => changePreviewRole(event.target.value as UserRole)}
                  className="min-h-9 rounded-[8px] border border-[#D4DDD7] bg-[#F7F9F8] px-3 text-xs font-semibold text-[#0C241B] focus:border-[#B84E10] focus:outline-none sm:text-sm"
                >
                  {PREVIEW_ROLES.map((role) => (
                    <option key={role} value={role}>{ROLE_LABELS[role]}</option>
                  ))}
                </select>
                <StatusPill tone="coffee" label="Preview mode" />
              </div>
            ) : (
              <StatusPill tone="forest" label={`${ROLE_LABELS[user.role]} workspace`} />
            )}
          </div>
        </header>

        <main
          key={`${user.role}-${active}`}
          className="view-enter mx-auto w-full max-w-[1360px] flex-1 px-4 py-6 sm:px-8 sm:py-7"
        >
          <Suspense fallback={<ModuleLoading />}>{renderView()}</Suspense>
        </main>
      </div>
    </div>
  );
}

function useLegalRoute(): ReturnType<typeof TermsOfUsePage> | null {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);
  if (hash === "#/terms") return <TermsOfUsePage />;
  if (hash === "#/privacy") return <PrivacyPolicyPage />;
  return null;
}

export default function App() {
  const legalPage = useLegalRoute();
  if (legalPage) return legalPage;
  return (
    <AuthProvider>
      <WorkspaceShell />
    </AuthProvider>
  );
}
