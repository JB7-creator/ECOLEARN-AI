import { useState, type ComponentType } from "react";
import {
  BookOpen,
  Calculator,
  Droplets,
  LayoutDashboard,
  LogOut,
  Menu,
  Recycle,
  Trophy,
  X,
} from "lucide-react";
import { AuthProvider, ROLE_LABELS, useAuth } from "./auth/AuthContext";
import { BrandMark, StatusPill } from "./components/ui";
import { AuthEntry } from "./features/AuthEntry";
import { CarbonModule } from "./features/CarbonModule";
import {
  ChallengesModule,
  DashboardModule,
  EducationModule,
  ResourcesModule,
} from "./features/Modules";
import { WasteModule } from "./features/WasteModule";

type ViewKey = "dashboard" | "education" | "waste" | "resources" | "carbon" | "challenges";

const NAV_ITEMS: { key: ViewKey; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { key: "dashboard", label: "Overview", icon: LayoutDashboard },
  { key: "education", label: "Education", icon: BookOpen },
  { key: "waste", label: "Waste sorting", icon: Recycle },
  { key: "resources", label: "Water & power", icon: Droplets },
  { key: "carbon", label: "Carbon calculator", icon: Calculator },
  { key: "challenges", label: "Green challenges", icon: Trophy },
];

function WorkspaceShell() {
  const { user, signOut } = useAuth();
  const [active, setActive] = useState<ViewKey>("dashboard");
  const [includeSynthetic, setIncludeSynthetic] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (!user) return <AuthEntry />;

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
      default:
        return (
          <DashboardModule
            includeSynthetic={includeSynthetic}
            onToggleSynthetic={() => setIncludeSynthetic((prev) => !prev)}
          />
        );
    }
  };

  return (
    <div className="flex min-h-screen bg-[#0C241B] text-[#EDF3EF]">
      {/* 50% Deep Forest Green Navigation Rail */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-[#2B624A] bg-[#0C241B] lg:flex">
        <div>
          <div className="flex items-center gap-3 border-b border-[#2B624A] px-5 py-5">
            <BrandMark size={34} />
            <div className="min-w-0">
              <p className="truncate font-display text-base font-bold text-white">EcoLearn AI</p>
              <p className="truncate text-xs text-[#B7CBC0]">MNUC Campus</p>
            </div>
          </div>

          <nav aria-label="Primary" className="space-y-1.5 p-3">
            {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
              const isSelected = active === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActive(key)}
                  className={`flex w-full items-center gap-3 rounded-[6px] px-3 py-2.5 text-sm font-semibold transition-colors ${
                    isSelected
                      ? "border border-[#E5884A] bg-[#B84E10] text-white shadow-sm"
                      : "border border-transparent text-[#B7CBC0] hover:bg-[#1B4332] hover:text-white"
                  }`}
                >
                  <Icon className={`h-4 w-4 ${isSelected ? "text-white" : "text-[#9EB9AA]"}`} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* 20% Roasted Coffee User Footer */}
        <div className="border-t border-[#6B4531] bg-[#29170E] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">{user.email}</p>
              <p className="text-xs text-[#EADBD0]">{ROLE_LABELS[user.role]}</p>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              aria-label="Sign out"
              className="rounded-[5px] border border-[#6B4531] bg-[#3B2418] p-1.5 text-[#EADBD0] transition-colors hover:border-[#E87A33] hover:text-white"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/65" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative z-10 flex w-64 flex-col justify-between border-r border-[#2B624A] bg-[#0C241B] p-4">
            <div>
              <div className="flex items-center justify-between border-b border-[#2B624A] pb-4">
                <div className="flex items-center gap-2.5">
                  <BrandMark size={28} />
                  <span className="font-display text-base font-bold text-white">EcoLearn AI</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation"
                  className="text-[#B7CBC0] hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="mt-4 space-y-1.5">
                {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
                  const isSelected = active === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setActive(key);
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center gap-3 rounded-[6px] px-3 py-2.5 text-sm font-semibold ${
                        isSelected
                          ? "bg-[#B84E10] text-white"
                          : "text-[#B7CBC0] hover:bg-[#1B4332] hover:text-white"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="flex items-center justify-center gap-2 rounded-[6px] border border-[#6B4531] bg-[#3B2418] py-2 text-sm font-medium text-[#EADBD0]"
            >
              <LogOut className="h-4 w-4" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      ) : null}

      {/* Main Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-[#E87A33]/60 bg-[#0C241B]/95 px-4 py-3.5 backdrop-blur sm:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="rounded-[5px] border border-[#2B624A] p-1.5 text-[#EDF3EF] hover:border-[#E87A33] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="font-display text-sm font-semibold text-white">
              {NAV_ITEMS.find((n) => n.key === active)?.label}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {user.previewOnly ? <StatusPill tone="coffee" label="UI preview" /> : null}
            <StatusPill tone="forest" label={ROLE_LABELS[user.role]} />
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
          {renderView()}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <WorkspaceShell />
    </AuthProvider>
  );
}
