import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Lock, Mail, Radio, ShieldCheck } from "lucide-react";
import { fetchHealth, type HealthResponse, type UserRole } from "../api/client";
import { ROLE_LABELS, useAuth } from "../auth/AuthContext";
import { BrandMark, StatusPill } from "../components/ui";
import ScrollExpandMedia from "../components/ui/scroll-expansion-hero";

const ROLES: UserRole[] = [
  "student",
  "educator",
  "waste_staff",
  "facilities_staff",
  "management",
  "admin",
];

const PILLARS = [
  { title: "Learn", detail: "Approved lessons" },
  { title: "Act", detail: "Campus action" },
  { title: "Measure", detail: "Traceable data" },
];

export function AuthEntry() {
  const {
    supabaseReady,
    loading,
    authError,
    signInWithOAuth,
    signInWithEmail,
    signUpWithEmail,
    signInPreview,
    clearError,
  } = useAuth();
  const [selectedRole, setSelectedRole] = useState<UserRole>("student");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSignUp, setIsSignUp] = useState(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchHealth()
      .then((data) => {
        if (active) setHealth(data);
      })
      .catch(() => {
        if (active) setHealthError("Backend API offline or not yet started.");
      });
    return () => {
      active = false;
    };
  }, []);

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setInfoMessage(null);
    if (!supabaseReady) {
      signInPreview(selectedRole, "email", email);
      return;
    }
    if (!email.trim() || !password) return;
    if (isSignUp) {
      const message = await signUpWithEmail(email.trim(), password);
      if (message) setInfoMessage(message);
    } else {
      await signInWithEmail(email.trim(), password);
    }
  };

  return (
    <div id="top" className="min-h-screen bg-[#0C241B] text-[#EDF3EF]">
      <ScrollExpandMedia
        mediaType="image"
        mediaSrc="/images/canopy.jpg"
        bgImageSrc="/images/campus-landscape.jpg"
        title="Learn. Act. Measure."
        date="MNUC · NAIROBI · ESD 2027"
        scrollToExpand="Scroll to explore the campus workspace"
      >
        <div className="grid gap-4 rounded-[10px] border border-white/20 bg-[#0C241B]/90 p-4 text-left shadow-2xl backdrop-blur-md md:grid-cols-[1fr_auto] md:items-end md:p-5">
          <div>
            <p className="text-sm font-semibold text-white">One campus, six role-based workspaces</p>
            <div className="mt-3 grid grid-cols-3 gap-1.5 sm:gap-2">
              {PILLARS.map((pillar) => (
                <div key={pillar.title} className="border-l-2 border-[#E87A33] pl-2 sm:pl-3">
                  <p className="text-xs font-bold text-[#FFCAA5] sm:text-sm">{pillar.title}</p>
                  <p className="mt-0.5 text-[10px] leading-4 text-[#D3E1D8] sm:text-xs">{pillar.detail}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="min-w-40">
              <label htmlFor="hero-preview-role" className="mb-1 block text-xs font-medium text-[#D3E1D8]">
                Preview a workspace
              </label>
              <select
                id="hero-preview-role"
                value={selectedRole}
                onChange={(event) => setSelectedRole(event.target.value as UserRole)}
                className="min-h-11 w-full rounded-[6px] border border-[#6B4531] bg-[#143628] px-3 text-sm text-white focus:border-[#E87A33] focus:outline-none"
              >
                {ROLES.map((role) => (
                  <option key={role} value={role}>{ROLE_LABELS[role]}</option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => signInPreview(selectedRole, "email", email)}
              className="min-h-11 rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#CF5E18]"
            >
              Open preview
            </button>
            <a
              href="#auth-panel"
              className="inline-flex min-h-11 items-center justify-center rounded-[6px] border border-white/30 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/10"
            >
              Sign in
            </a>
          </div>
          <p className="text-xs leading-5 text-[#B7CBC0] md:col-span-2">
            Preview mode is for navigation and visual review only. It does not change server roles or save records.
          </p>
        </div>
      </ScrollExpandMedia>

      <div id="auth-panel" className="mx-auto grid min-h-[85svh] max-w-7xl grid-cols-1 scroll-mt-6 lg:grid-cols-12">
        <section className="canopy-grid relative flex flex-col justify-between border-b border-[#2B624A] px-6 py-10 sm:px-12 lg:col-span-7 lg:border-b-0 lg:border-r lg:py-14">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <a href="#top" className="flex items-center gap-3 rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#E87A33]">
              <BrandMark size={40} />
              <span>
                <span className="block font-display text-lg font-bold leading-tight text-white">EcoLearn AI</span>
                <span className="block text-xs text-[#B7CBC0]">Mama Ngina University College</span>
              </span>
            </a>
            <div className="flex items-center gap-2 rounded-[5px] border border-[#2B624A] bg-[#143628] px-3 py-1.5 text-xs text-[#EDF3EF]">
              <span className={`h-2 w-2 rounded-full ${health?.db.ok ? "bg-emerald-400" : "bg-[#E87A33]"}`} />
              <span>{health ? (health.db.ok ? "API & DB online" : "API online · DB unavailable") : "Checking API"}</span>
            </div>
          </div>

          <div className="my-12 max-w-xl">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#E87A33] bg-[#B84E10]/25 px-3 py-1 text-xs font-semibold text-[#FFBE91]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#E87A33]" />
              <span>Education for Sustainable Development 2027</span>
            </div>
            <h2 className="font-display text-4xl font-bold leading-[1.06] text-white sm:text-5xl">
              A clearer picture of sustainability on campus.
            </h2>
            <p className="mt-5 text-base leading-relaxed text-[#EDF3EF]/90">
              EcoLearn connects approved learning, careful waste guidance, resource monitoring and transparent carbon accounting—each through the right campus role.
            </p>
            <div className="mt-9 flex flex-wrap gap-2.5">
              <StatusPill tone="forest" label="Six role-based views" />
              <StatusPill tone="coffee" label="Human-verified outcomes" />
              <StatusPill tone="burnt" label="Missing data stays visible" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <StatusPill tone="muted" label="Preview and live sign-in are separate" />
            {healthError ? (
              <span className="flex items-center gap-1.5 text-[#EADBD0]/85">
                <Radio className="h-3.5 w-3.5 text-[#E87A33]" />
                {healthError}
              </span>
            ) : null}
          </div>
        </section>

        <section className="flex flex-col justify-center bg-gradient-to-br from-[#B84E10] to-[#9E3F0B] px-6 py-10 sm:px-10 lg:col-span-5">
          <div className="mx-auto w-full max-w-md rounded-[12px] border border-[#2B624A] bg-[#0C241B] p-6 shadow-2xl sm:p-8">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#FFCAA5]">
              <Lock className="h-3.5 w-3.5 text-[#E87A33]" />
              <span>{supabaseReady ? "Live Supabase Auth configured" : "Identity preview"}</span>
            </div>
            <h2 className="mt-2 font-display text-2xl font-bold text-white">
              {isSignUp && supabaseReady ? "Create student account" : "Sign in to workspace"}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#B7CBC0]">
              Live users get their role from the backend. New accounts start with student access.
            </p>

            {authError ? (
              <div role="alert" className="mt-4 flex items-start gap-2 rounded-[6px] border border-[#E5884A] bg-[#29170E] px-3 py-2 text-xs text-[#FFE3D1]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#E87A33]" />
                <div className="flex-1">
                  <span>{authError}</span>
                  <button type="button" onClick={clearError} className="ml-2 underline text-[#F6B384]">Dismiss</button>
                </div>
              </div>
            ) : null}

            {infoMessage ? (
              <div role="status" className="mt-4 rounded-[6px] border border-[#2B624A] bg-[#143628] px-3 py-2 text-xs text-[#EDF3EF]">
                {infoMessage}
              </div>
            ) : null}

            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                disabled={loading}
                onClick={() => supabaseReady ? void signInWithOAuth("google") : signInPreview(selectedRole, "google", email)}
                className="flex min-h-11 w-full items-center justify-center gap-2.5 rounded-[6px] border border-[#2B624A] bg-[#143628] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:border-[#E87A33] hover:bg-[#1B4332] disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4 text-[#E87A33]" />
                Continue with Google
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => supabaseReady ? void signInWithOAuth("azure") : signInPreview(selectedRole, "microsoft", email)}
                className="flex min-h-11 w-full items-center justify-center gap-2.5 rounded-[6px] border border-[#6B4531] bg-[#3B2418] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:border-[#E87A33] hover:bg-[#4F3122] disabled:opacity-60"
              >
                Continue with Microsoft (Campus)
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => supabaseReady ? void signInWithOAuth("github") : signInPreview(selectedRole, "github", email)}
                className="flex min-h-11 w-full items-center justify-center gap-2.5 rounded-[6px] border border-[#2B624A] bg-[#143628] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:border-[#E87A33] hover:bg-[#1B4332] disabled:opacity-60"
              >
                Continue with GitHub
              </button>
            </div>

            <div className="my-5 flex items-center gap-3 text-xs text-[#B7CBC0]">
              <span className="h-px flex-1 bg-[#2B624A]" />
              <span>{supabaseReady ? "or email and password" : "or open a role preview"}</span>
              <span className="h-px flex-1 bg-[#2B624A]" />
            </div>

            <form onSubmit={(event) => void handleEmailSubmit(event)} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#B7CBC0]" htmlFor="email-input">Email address</label>
                <div className="mt-1.5 flex min-h-11 items-center gap-2 rounded-[6px] border border-[#2B624A] bg-[#143628] px-3 py-2">
                  <Mail className="h-4 w-4 shrink-0 text-[#B7CBC0]" />
                  <input
                    id="email-input"
                    type="email"
                    required={supabaseReady}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="name@mnuc.ac.ke"
                    className="w-full bg-transparent text-sm text-white placeholder:text-[#B7CBC0]/60 focus:outline-none"
                  />
                </div>
              </div>

              {supabaseReady ? (
                <div>
                  <label className="block text-xs font-medium text-[#B7CBC0]" htmlFor="pw-input">Password</label>
                  <input
                    id="pw-input"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="••••••••"
                    className="mt-1.5 min-h-11 w-full rounded-[6px] border border-[#2B624A] bg-[#143628] px-3 py-2 text-sm text-white placeholder:text-[#B7CBC0]/60 focus:outline-none"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-[#B7CBC0]" htmlFor="role-select">Preview workspace role</label>
                  <select
                    id="role-select"
                    value={selectedRole}
                    onChange={(event) => setSelectedRole(event.target.value as UserRole)}
                    className="mt-1.5 min-h-11 w-full rounded-[6px] border border-[#2B624A] bg-[#143628] px-3 py-2 text-sm text-white"
                  >
                    {ROLES.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
                  </select>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="min-h-11 w-full rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#CF5E18] disabled:opacity-60"
              >
                {supabaseReady
                  ? loading ? "Signing in…" : isSignUp ? "Create student account" : "Sign in with email"
                  : `Open ${ROLE_LABELS[selectedRole]} view`}
              </button>
            </form>

            {supabaseReady ? (
              <div className="mt-4 flex items-center justify-between text-xs text-[#B7CBC0]">
                <button
                  type="button"
                  onClick={() => { setIsSignUp((previous) => !previous); setInfoMessage(null); }}
                  className="min-h-11 underline hover:text-white"
                >
                  {isSignUp ? "Already have an account? Sign in" : "Need an account? Sign up"}
                </button>
                <button
                  type="button"
                  onClick={() => signInPreview(selectedRole, "email", email)}
                  className="min-h-11 text-[#FFCAA5] hover:underline"
                >
                  Preview mode
                </button>
              </div>
            ) : (
              <p className="mt-4 rounded-[6px] border border-[#6B4531] bg-[#29170E] px-3 py-2.5 text-xs leading-relaxed text-[#EADBD0]">
                Preview mode is for navigation only. It does not change server roles or save records.
              </p>
            )}
            {healthError ? <p className="mt-3 text-xs text-[#FFCAA5]">{healthError}</p> : null}
          </div>
        </section>
      </div>
    </div>
  );
}
