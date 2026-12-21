import { lazy, Suspense, useEffect, useState, type ComponentType } from "react";
import {
  BookOpen,
  Calculator,
  Droplets,
  LayoutDashboard,
  LogOut,
  Menu,
  Recycle,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { AuthProvider, ROLE_LABELS, useAuth } from "./auth/AuthContext";
import type { UserRole } from "./api/client";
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

function ModuleLoading() {
  return (
    <div role="status" className="rounded-[8px] border border-[#2B624A] bg-[#143628] px-5 py-6 text-sm text-[#B7CBC0]">
      Opening this workspace…
    </div>
  );
}

const NAV_ITEMS: {
  key: ViewKey;
  label: string;
  icon: ComponentType<{ className?: string }>;
}[] = [
  { key: "dashboard", label: "Overview", icon: LayoutDashboard },
  { key: "education", label: "Education", icon: BookOpen },
  { key: "waste", label: "Waste sorting", icon: Recycle },
  { key: "resources", label: "Water & power", icon: Droplets },
  { key: "carbon", label: "Carbon calculator", icon: Calculator },
  { key: "challenges", label: "Green challenges", icon: Trophy },
  { key: "admin_users", label: "People & roles", icon: Users },
];

const ROLE_NAV: Record<UserRole, ViewKey[]> = {
  student: ["dashboard", "education", "waste", "carbon", "challenges"],
  educator: ["dashboard", "education"],
  waste_staff: ["dashboard", "waste", "challenges"],
  facilities_staff: ["dashboard", "resources", "carbon"],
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

function WorkspaceShell() {
  const { user, signOut, signInPreview } = useAuth();
  const [active, setActive] = useState<ViewKey>("dashboard");
  const [includeSynthetic, setIncludeSynthetic] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (!user) return <AuthEntry />;

  // One-time onboarding gate: freshly provisioned accounts (OAuth signups)
  // must choose their workspace role before any module is reachable. The
  // server enforces the same rule, so navigation tricks cannot bypass it.
  if (!user.previewOnly && user.roleSelectionPending) return <RoleSelection />;

  const visibleNavItems = NAV_ITEMS.filter((item) => ROLE_NAV[user.role].includes(item.key));

  const changePreviewRole = (role: UserRole) => {
    if (!user.previewOnly) return;
    signInPreview(role, user.authProvider, user.email);
    setActive("dashboard");
    setMobileMenuOpen(false);
  };

  const renderView = () => {
    switch (active) {
      case "education":
        return <EducationModule />;
      case "waste":
        return <WasteModule />;
      case "resources":
        return <ResourcesModule />;
      case "carbon":
        return <CarbonModule />;
      case "challenges":
        return <ChallengesModule />;
      case "admin_users":
        return user.previewOnly || !user.token ? (
          <div className="rounded-[8px] border border-[#E5884A] bg-[#B84E10] p-6 text-white">
            <h2 className="font-display text-xl font-bold">Live administrator session required</h2>
            <p className="mt-2 max-w-xl text-sm text-[#FFF0E5]">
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
            previewOnly={user.previewOnly}
            onNavigate={setActive}
          />
        );
    }
  };

  const navButtons = (mobile = false) => visibleNavItems.map(({ key, label, icon: Icon }) => {
    const isSelected = active === key;
    return (
      <button
        key={key}
        type="button"
        aria-current={isSelected ? "page" : undefined}
        onClick={() => {
          setActive(key);
          if (mobile) setMobileMenuOpen(false);
        }}
        className={`flex min-h-11 w-full items-center gap-3 rounded-[6px] px-3 py-2.5 text-left text-sm font-semibold transition-colors ${
          isSelected
            ? "border border-[#E5884A] bg-[#B84E10] text-white shadow-sm"
            : "border border-transparent text-[#B7CBC0] hover:bg-[#1B4332] hover:text-white"
        }`}
      >
        <Icon className={`h-4 w-4 shrink-0 ${isSelected ? "text-white" : "text-[#9EB9AA]"}`} aria-hidden="true" />
        <span>{label}</span>
      </button>
    );
  });

  return (
    <div className="flex min-h-screen bg-[#0C241B] text-[#EDF3EF]">
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-[#2B624A] bg-[#0C241B] lg:flex">
        <div>
          <div className="flex flex-col items-start gap-2 border-b border-[#2B624A] px-4 py-5">
            <BrandWordmark width={200} />
            <p className="pl-1 text-xs text-[#B7CBC0]">MNUC Campus</p>
          </div>
          <nav aria-label={`${ROLE_LABELS[user.role]} navigation`} className="space-y-1.5 p-3">
            {navButtons()}
          </nav>
        </div>

        <div className="border-t border-[#6B4531] bg-[#29170E] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">{user.previewOnly ? "Preview workspace" : user.displayName || user.email}</p>
              <p className="text-xs text-[#EADBD0]">{ROLE_LABELS[user.role]}</p>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              aria-label="Sign out"
              className="rounded-[5px] border border-[#6B4531] bg-[#3B2418] p-2 text-[#EADBD0] transition-colors hover:border-[#E87A33] hover:text-white"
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
            className="fixed inset-0 bg-black/65"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 flex w-72 max-w-[85vw] flex-col justify-between border-r border-[#2B624A] bg-[#0C241B] p-4">
            <div>
              <div className="flex items-center justify-between border-b border-[#2B624A] pb-4">
                <BrandWordmark width={178} />
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded p-2 text-[#B7CBC0] hover:text-white"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              <nav id="mobile-workspace-navigation" aria-label={`${ROLE_LABELS[user.role]} navigation`} className="mt-4 space-y-1.5">
                {navButtons(true)}
              </nav>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-[#6B4531] pt-4">
              <span className="truncate text-xs text-[#EADBD0]">{ROLE_LABELS[user.role]}</span>
              <button
                type="button"
                onClick={() => void signOut()}
                className="flex min-h-11 items-center gap-2 rounded-[6px] border border-[#6B4531] bg-[#3B2418] px-3 text-sm font-medium text-[#EADBD0]"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign out
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E87A33]/60 bg-[#0C241B]/95 px-4 py-3.5 backdrop-blur sm:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-workspace-navigation"
              className="rounded-[5px] border border-[#2B624A] p-2 text-[#EDF3EF] hover:border-[#E87A33] lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <span className="font-display text-sm font-semibold text-white">
              {visibleNavItems.find((item) => item.key === active)?.label}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5">
            {user.previewOnly ? (
              <div className="flex items-center gap-2">
                <label htmlFor="role-preview-switcher" className="sr-only">Preview workspace role</label>
                <select
                  id="role-preview-switcher"
                  value={user.role}
                  onChange={(event) => changePreviewRole(event.target.value as UserRole)}
                  className="min-h-10 max-w-48 rounded-[6px] border border-[#6B4531] bg-[#29170E] px-2.5 text-xs font-semibold text-white focus:border-[#E87A33] focus:outline-none sm:px-3 sm:text-sm"
                >
                  {PREVIEW_ROLES.map((role) => (
                    <option key={role} value={role}>{ROLE_LABELS[role]}</option>
                  ))}
                </select>
                <StatusPill tone="coffee" label="Preview only" />
              </div>
            ) : null}
            {!user.previewOnly ? <StatusPill tone="forest" label={ROLE_LABELS[user.role]} /> : null}
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
          <Suspense fallback={<ModuleLoading />}>{renderView()}</Suspense>
        </main>
      </div>
    </div>
  );
}

/** Standalone legal pages reachable pre-auth via #/terms and #/privacy. */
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
