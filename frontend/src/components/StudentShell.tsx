import {
  BookOpen,
  Calculator,
  ChevronDown,
  Home,
  LogOut,
  Menu,
  Recycle,
  Settings,
  TrendingUp,
  Trophy,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { UserRole } from "../api/client";
import { ROLE_LABELS, useAuth } from "../auth/AuthContext";
import type { WorkspaceView } from "../features/RoleOverview";
import { NotificationBell } from "./NotificationBell";
import { ProfileModal } from "./ProfileModal";
import { BrandWordmark, StatusPill } from "./ui";

const STUDENT_NAV: {
  key: WorkspaceView;
  label: string;
  mobileLabel: string;
  icon: LucideIcon;
}[] = [
  { key: "dashboard", label: "Home", mobileLabel: "Home", icon: Home },
  { key: "education", label: "Learn", mobileLabel: "Learn", icon: BookOpen },
  { key: "waste", label: "Waste sorting", mobileLabel: "Waste", icon: Recycle },
  { key: "carbon", label: "Carbon footprint", mobileLabel: "Carbon", icon: Calculator },
  { key: "challenges", label: "Challenges", mobileLabel: "Challenges", icon: Trophy },
  { key: "progress", label: "My progress", mobileLabel: "Progress", icon: TrendingUp },
];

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

export function StudentShell({
  active,
  onNavigate,
  onSwitchPreviewRole,
  children,
}: {
  active: WorkspaceView;
  onNavigate: (view: WorkspaceView, topicSlug?: string) => void;
  onSwitchPreviewRole: (role: UserRole) => void;
  children: ReactNode;
}) {
  const { user, signOut } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [menuOpen]);

  if (!user) return null;

  const displayName = user.previewOnly ? "Student preview" : user.displayName || user.email;
  const initials = userInitials(user.displayName, user.email);

  return (
    <div className="min-h-screen bg-[#F7F9F6] text-[#0C241B]">
      {/* Sticky Top Navigation Header */}
      <header className="sticky top-0 z-30 border-b border-[#E3E9E4] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1380px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-[9px] border border-[#DFE6E1] p-2 text-[#0C241B] hover:border-[#B84E10] lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate("dashboard")}
              aria-label="EcoLearn AI Home"
              className="flex items-center rounded-[8px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B84E10]"
            >
              <BrandWordmark tone="light" width={168} className="w-[144px] sm:w-[168px]" />
            </button>
          </div>

          {/* Desktop Primary Nav */}
          <nav aria-label="Student navigation" className="hidden items-center gap-1 lg:flex">
            {STUDENT_NAV.map(({ key, label, icon: Icon }) => {
              const selected = active === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-current={selected ? "page" : undefined}
                  onClick={() => onNavigate(key)}
                  className={`inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 py-2 text-[13px] font-medium transition-all ${
                    selected
                      ? "bg-[#FFF1E6] font-semibold text-[#B84E10]"
                      : "text-[#3B4F44] hover:bg-[#F2F6F3] hover:text-[#0C241B]"
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 ${selected ? "text-[#B84E10]" : "text-[#63786D]"}`}
                    aria-hidden="true"
                  />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          {/* Header Utilities */}
          <div className="flex items-center gap-2 sm:gap-2.5">
            {user.previewOnly ? (
              <div className="hidden items-center gap-2 sm:flex">
                <label htmlFor="student-preview-role" className="sr-only">
                  Switch preview role
                </label>
                <select
                  id="student-preview-role"
                  value={user.role}
                  onChange={(e) => onSwitchPreviewRole(e.target.value as UserRole)}
                  className="min-h-9 rounded-full border border-[#D4DDD7] bg-[#F7F9F6] px-3 text-xs font-semibold text-[#0C241B] focus:border-[#B84E10] focus:outline-none"
                >
                  {PREVIEW_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
                <StatusPill tone="coffee" label="Preview" />
              </div>
            ) : null}

            <NotificationBell
              onNavigate={(view) => onNavigate(view)}
            />

            {/* Profile Avatar Dropdown */}
            <div ref={dropdownRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                aria-label="Account menu"
                className="flex items-center gap-1.5 rounded-full border border-[#DFE6E1] bg-white p-1 pr-2 text-left transition-colors hover:border-[#B84E10]"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#1B4332] font-display text-xs font-bold text-white">
                  {initials}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-[#566B60]" aria-hidden="true" />
              </button>

              {menuOpen ? (
                <div
                  role="menu"
                  className="view-enter absolute right-0 top-12 z-50 w-60 overflow-hidden rounded-[12px] border border-[#DFE6E1] bg-white shadow-[0_16px_40px_-14px_rgba(12,36,27,0.28)]"
                >
                  <div className="border-b border-[#EDF1EE] px-4 py-3">
                    <p className="truncate text-sm font-semibold text-[#0C241B]">{displayName}</p>
                    <p className="truncate text-xs text-[#566B60]">{user.email}</p>
                    <p className="mt-1 inline-flex rounded-full bg-[#E8F3EC] px-2 py-0.5 text-[10.5px] font-semibold text-[#143628]">
                      {ROLE_LABELS[user.role]}
                    </p>
                  </div>
                  <div className="p-1.5">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setProfileOpen(true);
                      }}
                      className="flex min-h-10 w-full items-center gap-2.5 rounded-[8px] px-3 text-sm font-medium text-[#0C241B] hover:bg-[#F2F6F3]"
                    >
                      <Settings className="h-4 w-4 text-[#566B60]" aria-hidden="true" />
                      Profile settings
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        void signOut();
                      }}
                      className="flex min-h-10 w-full items-center gap-2.5 rounded-[8px] px-3 text-sm font-medium text-[#9E3F0B] hover:bg-[#FFF2E8]"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      Sign out
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 bg-[#0C241B]/45 backdrop-blur-[2px]"
          />
          <div className="relative z-10 flex w-72 max-w-[85vw] flex-col justify-between bg-white p-4 shadow-2xl">
            <div>
              <div className="flex items-center justify-between border-b border-[#EDF1EE] pb-4">
                <BrandWordmark tone="light" width={160} />
                <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setDrawerOpen(false)}
                  className="rounded-[8px] p-2 text-[#566B60] hover:bg-[#F2F6F3]"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              <nav aria-label="Mobile student navigation" className="mt-4 space-y-1">
                {STUDENT_NAV.map(({ key, label, icon: Icon }) => {
                  const selected = active === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        onNavigate(key);
                        setDrawerOpen(false);
                      }}
                      className={`flex min-h-11 w-full items-center gap-3 rounded-[10px] px-3.5 text-sm font-medium ${
                        selected
                          ? "bg-[#FFF1E6] font-semibold text-[#B84E10]"
                          : "text-[#3B4F44] hover:bg-[#F2F6F3]"
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      {label}
                    </button>
                  );
                })}
              </nav>
            </div>
            <div className="space-y-2 border-t border-[#EDF1EE] pt-4">
              {user.previewOnly ? (
                <select
                  aria-label="Switch preview role"
                  value={user.role}
                  onChange={(e) => {
                    onSwitchPreviewRole(e.target.value as UserRole);
                    setDrawerOpen(false);
                  }}
                  className="min-h-10 w-full rounded-[8px] border border-[#D4DDD7] bg-[#F7F9F6] px-3 text-xs font-semibold text-[#0C241B]"
                >
                  {PREVIEW_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  setProfileOpen(true);
                }}
                className="flex min-h-10 w-full items-center gap-2.5 rounded-[8px] px-3 text-sm font-medium text-[#0C241B] hover:bg-[#F2F6F3]"
              >
                <Settings className="h-4 w-4 text-[#566B60]" aria-hidden="true" />
                Profile settings
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                className="flex min-h-10 w-full items-center gap-2.5 rounded-[8px] px-3 text-sm font-medium text-[#9E3F0B] hover:bg-[#FFF2E8]"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign out
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Main Content */}
      <main
        key={`student-${active}`}
        className="view-enter mx-auto w-full max-w-[1380px] px-4 pb-24 pt-5 sm:px-6 sm:pt-7 lg:px-8 lg:pb-12"
      >
        {children}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Quick student navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[#E3E9E4] bg-white/95 px-1 py-1.5 backdrop-blur-md lg:hidden"
      >
        {STUDENT_NAV.slice(0, 5).map(({ key, mobileLabel, icon: Icon }) => {
          const selected = active === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onNavigate(key)}
              aria-current={selected ? "page" : undefined}
              className={`flex min-h-11 min-w-[56px] flex-col items-center justify-center rounded-[10px] px-1.5 text-[10.5px] font-medium transition-colors ${
                selected ? "text-[#B84E10]" : "text-[#566B60]"
              }`}
            >
              <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
              <span className="mt-0.5">{mobileLabel}</span>
            </button>
          );
        })}
      </nav>

      <ProfileModal open={profileOpen} onClose={() => setProfileOpen(false)} />
    </div>
  );
}
