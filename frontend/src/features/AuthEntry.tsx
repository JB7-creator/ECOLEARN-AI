import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Lock, Mail, Radio, ShieldCheck } from "lucide-react";
import { fetchHealth, type HealthResponse, type UserRole } from "../api/client";
import { ROLE_LABELS, useAuth } from "../auth/AuthContext";
import { BrandMark, StatusPill } from "../components/ui";

const ROLES: UserRole[] = [
  "student",
  "educator",
  "waste_staff",
  "facilities_staff",
  "management",
  "admin",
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
  const [selectedRole, setSelectedRole] = useState<UserRole>("management");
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
      const msg = await signUpWithEmail(email.trim(), password);
      if (msg) setInfoMessage(msg);
    } else {
      await signInWithEmail(email.trim(), password);
    }
  };

  return (
    <div className="min-h-screen bg-[#0C241B] text-[#EDF3EF]">
      <div className="mx-auto grid min-h-screen max-w-7xl grid-cols-1 lg:grid-cols-12">
        {/* 50% Deep Forest Green Observatory Hero */}
        <section className="canopy-grid relative flex flex-col justify-between border-b border-[#2B624A] px-6 py-10 sm:px-12 lg:col-span-7 lg:border-b-0 lg:border-r lg:py-14">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <BrandMark size={40} />
              <div>
                <p className="font-display text-lg font-bold leading-tight text-white">
                  EcoLearn AI
                </p>
                <p className="text-xs text-[#B7CBC0]">Mama Ngina University College</p>
              </div>
            </div>

            <div className="flex items-center gap-2 rounded-[5px] border border-[#2B624A] bg-[#143628] px-3 py-1.5 text-xs text-[#EDF3EF]">
              <span
                className={`h-2 w-2 rounded-full ${
                  health?.db.ok ? "bg-emerald-400 animate-pulse" : "bg-[#E87A33]"
                }`}
              />
              <span>
                {health ? (health.db.ok ? "API & DB online" : "API online (DB pending)") : "Local preview"}
              </span>
            </div>
          </div>

          <div className="my-12 max-w-xl">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#E87A33] bg-[#B84E10]/25 px-3 py-1 text-xs font-semibold text-[#FFBE91]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#E87A33]" />
              <span>Education for Sustainable Development 2027</span>
            </div>
            <h1 className="font-display text-4xl font-bold leading-[1.06] text-white sm:text-5xl">
              Sustainability telemetry built for honest campus decisions.
            </h1>
            <p className="mt-5 text-base leading-relaxed text-[#EDF3EF]/90">
              One connected platform linking approved sustainability learning, evaluated waste
              classification, water and electricity anomaly checks, deterministic carbon accounting,
              and staff-verified participation records.
            </p>

            {/* 20% Roasted Coffee Pillars */}
            <div className="mt-9 grid grid-cols-1 gap-px overflow-hidden rounded-[8px] border border-[#6B4531] bg-[#6B4531] sm:grid-cols-3">
              <div className="bg-[#3B2418] p-4">
                <p className="text-xs font-semibold text-[#F6B384]">Pillar one</p>
                <p className="mt-1 font-display text-base font-bold text-white">Learn</p>
                <p className="mt-1 text-xs text-[#EADBD0]">
                  Cited lessons and grounded explanations.
                </p>
              </div>
              <div className="bg-[#3B2418] p-4">
                <p className="text-xs font-semibold text-[#F6B384]">Pillar two</p>
                <p className="mt-1 font-display text-base font-bold text-white">Act</p>
                <p className="mt-1 text-xs text-[#EADBD0]">
                  Sorting guidance with evidence-backed recovery.
                </p>
              </div>
              <div className="bg-[#3B2418] p-4">
                <p className="text-xs font-semibold text-[#F6B384]">Pillar three</p>
                <p className="mt-1 font-display text-base font-bold text-white">Measure</p>
                <p className="mt-1 text-xs text-[#EADBD0]">
                  Traceable KPIs where missing data stays blank.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <StatusPill tone="forest" label="6-role server RBAC" />
            <StatusPill tone="coffee" label="Cloudinary + Backblaze B2" />
            <StatusPill tone="burnt" label="Zero hallucinated math" />
            {healthError ? (
              <span className="flex items-center gap-1.5 text-[#EADBD0]/85">
                <Radio className="h-3.5 w-3.5 text-[#E87A33]" />
                {healthError}
              </span>
            ) : null}
          </div>
        </section>

        {/* 30% Burnt Orange Focal Sign-In Panel */}
        <section className="flex flex-col justify-center bg-gradient-to-br from-[#B84E10] to-[#9E3F0B] px-6 py-10 sm:px-10 lg:col-span-5">
          <div className="mx-auto w-full max-w-md rounded-[12px] border border-[#2B624A] bg-[#0C241B] p-6 shadow-2xl sm:p-8">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#FFCAA5]">
              <Lock className="h-3.5 w-3.5 text-[#E87A33]" />
              <span>
                {supabaseReady ? "Live Supabase Auth / OIDC active" : "Multi-provider identity (preview mode)"}
              </span>
            </div>
            <h2 className="mt-2 font-display text-2xl font-bold text-white">
              {isSignUp && supabaseReady ? "Create student account" : "Sign in to workspace"}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#B7CBC0]">
              Roles are always loaded from PostgreSQL on every API request. New sign-ups always
              start as least-privilege <code className="text-[#FFCAA5]">student</code>.
            </p>

            {authError ? (
              <div className="mt-4 flex items-start gap-2 rounded-[6px] border border-[#E5884A] bg-[#29170E] px-3 py-2 text-xs text-[#FFE3D1]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#E87A33]" />
                <div className="flex-1">
                  <span>{authError}</span>
                  <button
                    type="button"
                    onClick={clearError}
                    className="ml-2 underline text-[#F6B384]"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ) : null}

            {infoMessage ? (
              <div className="mt-4 rounded-[6px] border border-[#2B624A] bg-[#143628] px-3 py-2 text-xs text-[#EDF3EF]">
                {infoMessage}
              </div>
            ) : null}

            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                disabled={loading}
                onClick={() =>
                  supabaseReady ? void signInWithOAuth("google") : signInPreview(selectedRole, "google", email)
                }
                className="flex w-full items-center justify-center gap-2.5 rounded-[6px] border border-[#2B624A] bg-[#143628] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:border-[#E87A33] hover:bg-[#1B4332] disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4 text-[#E87A33]" />
                Continue with Google
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() =>
                  supabaseReady ? void signInWithOAuth("azure") : signInPreview(selectedRole, "microsoft", email)
                }
                className="flex w-full items-center justify-center gap-2.5 rounded-[6px] border border-[#6B4531] bg-[#3B2418] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:border-[#E87A33] hover:bg-[#4F3122] disabled:opacity-60"
              >
                Continue with Microsoft (Campus)
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() =>
                  supabaseReady ? void signInWithOAuth("github") : signInPreview(selectedRole, "github", email)
                }
                className="flex w-full items-center justify-center gap-2.5 rounded-[6px] border border-[#2B624A] bg-[#143628] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:border-[#E87A33] hover:bg-[#1B4332] disabled:opacity-60"
              >
                Continue with GitHub
              </button>
            </div>

            <div className="my-5 flex items-center gap-3 text-xs text-[#B7CBC0]">
              <span className="h-px flex-1 bg-[#2B624A]" />
              <span>{supabaseReady ? "or email & password" : "or email preview"}</span>
              <span className="h-px flex-1 bg-[#2B624A]" />
            </div>

            <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#B7CBC0]" htmlFor="email-input">
                  Email address
                </label>
                <div className="mt-1.5 flex items-center gap-2 rounded-[6px] border border-[#2B624A] bg-[#143628] px-3 py-2">
                  <Mail className="h-4 w-4 shrink-0 text-[#B7CBC0]" />
                  <input
                    id="email-input"
                    type="email"
                    required={supabaseReady}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@mnuc.ac.ke"
                    className="w-full bg-transparent text-sm text-white placeholder:text-[#B7CBC0]/60 focus:outline-none"
                  />
                </div>
              </div>

              {supabaseReady ? (
                <div>
                  <label className="block text-xs font-medium text-[#B7CBC0]" htmlFor="pw-input">
                    Password
                  </label>
                  <input
                    id="pw-input"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="mt-1.5 w-full rounded-[6px] border border-[#2B624A] bg-[#143628] px-3 py-2 text-sm text-white placeholder:text-[#B7CBC0]/60 focus:outline-none"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-[#B7CBC0]" htmlFor="role-select">
                    Preview workspace role
                  </label>
                  <select
                    id="role-select"
                    value={selectedRole}
                    onChange={(e) => setSelectedRole(e.target.value as UserRole)}
                    className="mt-1.5 w-full rounded-[6px] border border-[#2B624A] bg-[#143628] px-3 py-2 text-sm text-white"
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#CF5E18] disabled:opacity-60"
              >
                {supabaseReady
                  ? loading
                    ? "Signing in…"
                    : isSignUp
                      ? "Create student account"
                      : "Sign in with email"
                  : `Open ${ROLE_LABELS[selectedRole]} view`}
              </button>
            </form>

            {supabaseReady ? (
              <div className="mt-4 flex items-center justify-between text-xs text-[#B7CBC0]">
                <button
                  type="button"
                  onClick={() => {
                    setIsSignUp((prev) => !prev);
                    setInfoMessage(null);
                  }}
                  className="underline hover:text-white"
                >
                  {isSignUp ? "Already have an account? Sign in" : "Need an account? Sign up"}
                </button>
                <button
                  type="button"
                  onClick={() => signInPreview(selectedRole, "email", email)}
                  className="text-[#FFCAA5] hover:underline"
                >
                  UI preview
                </button>
              </div>
            ) : (
              <p className="mt-4 rounded-[6px] border border-[#6B4531] bg-[#29170E] px-3 py-2.5 text-xs leading-relaxed text-[#EADBD0]">
                Copy <code className="text-[#F6B384]">frontend/.env.example</code> to{" "}
                <code className="text-[#F6B384]">frontend/.env</code> with{" "}
                <code className="text-[#F6B384]">VITE_SUPABASE_URL</code> and{" "}
                <code className="text-[#F6B384]">VITE_SUPABASE_ANON_KEY</code> to activate live OAuth.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
