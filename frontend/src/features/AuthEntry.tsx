import { useState, type FormEvent } from "react";
import { AlertTriangle, ChevronDown, Eye, EyeOff, Leaf, Lock, Mail, ShieldCheck } from "lucide-react";
import { SELF_SELECTABLE_ROLES, type SelfSelectableRole } from "../api/client";
import { ROLE_LABELS, useAuth } from "../auth/AuthContext";
import { BrandWordmark } from "../components/ui";

export function AuthEntry() {
  const {
    supabaseReady,
    loading,
    authError,
    signInWithOAuth,
    signInWithEmail,
    signUpWithEmail,
    resendSignupConfirmation,
    signInPreview,
    clearError,
  } = useAuth();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [requestedRole, setRequestedRole] = useState<SelfSelectableRole | "">("");
  const [isSignUp, setIsSignUp] = useState(false);
  const [confirmationPending, setConfirmationPending] = useState(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resendIsError, setResendIsError] = useState(false);

  const selectAuthMode = (createAccount: boolean) => {
    setIsSignUp(createAccount);
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setShowConfirmPassword(false);
    setRequestedRole("");
    setConfirmationPending(false);
    setInfoMessage(null);
    setFormError(null);
    setResendMessage(null);
    setResendIsError(false);
    clearError();
  };

  const handleEmailSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setInfoMessage(null);
    setFormError(null);
    setConfirmationPending(false);

    if (!supabaseReady) {
      signInPreview("student", "email", email);
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedName = fullName.trim();
    if (!normalizedEmail || !password) return;

    if (isSignUp) {
      if (!normalizedName) {
        setFormError("Enter your full name to create an account.");
        return;
      }
      if (normalizedName.length > 180) {
        setFormError("Your name must be 180 characters or fewer.");
        return;
      }
      if (password !== confirmPassword) {
        setFormError("The passwords do not match. Check both fields and try again.");
        return;
      }
      if (!requestedRole) {
        setFormError("Select your workspace role to create your account.");
        return;
      }
      const message = await signUpWithEmail(normalizedEmail, password, {
        fullName: normalizedName,
        requestedRole,
      });
      if (message) {
        setInfoMessage(`${message} Address: ${normalizedEmail}. Check your spam or junk folder if it does not arrive.`);
        setConfirmationPending(true);
      } else {
        setConfirmationPending(false);
      }
    } else {
      const result = await signInWithEmail(normalizedEmail, password);
      if (result === "confirmation_required") {
        setConfirmationPending(true);
        setInfoMessage("This email address still needs confirmation. Request a new link and check your inbox or spam folder.");
      }
    }
  };

  const handleResendConfirmation = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) return;
    const sent = await resendSignupConfirmation(normalizedEmail);
    if (sent) {
      setInfoMessage("If this address has an unconfirmed account, a new confirmation link has been requested. Check your inbox and spam folder.");
    }
  };

  const handleResendConfirmation = async () => {
    clearError();
    setResendMessage(null);
    setResendIsError(false);
    if (!email.trim()) return;
    setResendLoading(true);
    try {
      const ok = await resendSignupConfirmation(email.trim());
      if (ok) {
        setResendMessage("Confirmation email sent. Check your inbox (and spam folder), then sign in.");
      } else {
        setResendIsError(true);
        setResendMessage(authError || "Could not send confirmation email. Please try again.");
      }
    } finally {
      setResendLoading(false);
    }
  };

  const openRolePreview = () => signInPreview("student", "email", email);

  return (
    <main className="relative isolate min-h-[100dvh] overflow-hidden bg-[#0C241B] text-[#0C241B]">
      <img
        src="/images/campus-landscape.jpg"
        alt=""
        aria-hidden="true"
        className="absolute inset-0 -z-30 h-full w-full object-cover object-[58%_center]"
      />
      <div aria-hidden="true" className="absolute inset-0 -z-20 bg-[linear-gradient(90deg,rgba(7,24,15,0.82)_0%,rgba(7,24,15,0.58)_43%,rgba(7,24,15,0.22)_100%)] max-lg:bg-[linear-gradient(180deg,rgba(7,24,15,0.78)_0%,rgba(7,24,15,0.42)_34%,rgba(7,24,15,0.62)_100%)]" />

      <div className="mx-auto flex min-h-[100dvh] max-w-[1440px] flex-col px-4 py-0 sm:px-8 lg:px-12">
        <header className="flex items-center justify-between gap-2 py-4 sm:gap-4 sm:py-7">
          <a
            href="#home"
            className="inline-flex min-w-0 items-center rounded-[9px] border border-white/70 bg-[#FFFEFB] p-1.5 shadow-[0_8px_24px_rgba(7,24,15,0.2)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E87A33]"
            aria-label="EcoLearn AI home"
          >
            <BrandWordmark tone="light" width={240} className="block w-[min(48vw,240px)]" />
          </a>
          <p className="flex shrink-0 items-center gap-2 rounded-full border border-white/25 bg-[#0C241B]/45 px-2.5 py-2 text-[11px] font-semibold text-white backdrop-blur-md sm:px-3 sm:text-xs">
            <span><span className="sm:hidden">ESD </span><span className="hidden sm:inline">ESD World Conference </span>2027</span>
            <Leaf className="h-4 w-4 text-[#B7D6A4]" aria-hidden="true" />
          </p>
        </header>

        <div id="home" className="grid flex-1 items-start gap-5 pb-6 pt-2 sm:items-center sm:gap-7 lg:grid-cols-[1.05fr_.95fr] lg:gap-16 lg:pb-10 lg:pt-0">
          <section aria-labelledby="welcome-title" className="max-w-2xl pb-1 pt-2 text-white sm:py-8 lg:py-12">
            <p className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-[#0C241B]/35 px-3 py-2 text-[11px] font-semibold text-white backdrop-blur-md sm:text-xs">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#E88748]" />
              Education for Sustainable Development
            </p>

            <h1 id="welcome-title" className="mt-5 max-w-xl font-display text-4xl font-bold leading-[1.04] text-white sm:text-5xl lg:text-[3.75rem]">
              Learn. Measure. Improve.
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-6 text-white/90 sm:text-lg sm:leading-7">
              One connected platform for sustainability learning, practical action and evidence-backed institutional decisions.
            </p>

            <div className="mt-7 grid max-w-xl grid-cols-3 border-y border-white/30 py-4 backdrop-blur-[1px] sm:mt-8 sm:py-5">
              <div className="pr-2 sm:pr-4">
                <p className="font-display text-sm font-bold text-white sm:text-base">Learn</p>
                <p className="mt-1 text-[11px] leading-4 text-white/75 sm:text-xs">Approved learning</p>
              </div>
              <div className="border-l border-white/30 px-2 sm:px-4">
                <p className="font-display text-sm font-bold text-white sm:text-base">Act</p>
                <p className="mt-1 text-[11px] leading-4 text-white/75 sm:text-xs">Environmental action</p>
              </div>
              <div className="border-l border-white/30 pl-2 sm:pl-4">
                <p className="font-display text-sm font-bold text-white sm:text-base">Measure</p>
                <p className="mt-1 text-[11px] leading-4 text-white/75 sm:text-xs">Traceable evidence</p>
              </div>
            </div>

            <p className="mt-4 max-w-lg text-xs leading-5 text-white/75">
              Designed for educational institutions, with role-specific workspaces for learners and sustainability personnel.
            </p>
          </section>

          <section aria-labelledby="auth-title" className="w-full max-w-xl justify-self-center lg:justify-self-end">
            <div className="rounded-[14px] border border-white/55 bg-[#FFFEFB]/[0.92] p-5 shadow-[0_24px_80px_rgba(7,24,15,0.38)] backdrop-blur-[18px] sm:p-7 lg:p-8">
              {supabaseReady ? (
                <div role="group" aria-label="Account access" className="grid grid-cols-2 rounded-[8px] bg-[#EDF3EF] p-1">
                  <button
                    type="button"
                    aria-pressed={!isSignUp}
                    onClick={() => selectAuthMode(false)}
                    className={`min-h-11 rounded-[6px] px-3 text-sm font-semibold transition-colors ${!isSignUp ? "bg-white text-[#0C241B] shadow-sm" : "text-[#536458] hover:text-[#0C241B]"}`}
                  >
                    Sign in
                  </button>
                  <button
                    type="button"
                    aria-pressed={isSignUp}
                    onClick={() => selectAuthMode(true)}
                    className={`min-h-11 rounded-[6px] px-3 text-sm font-semibold transition-colors ${isSignUp ? "bg-white text-[#0C241B] shadow-sm" : "text-[#536458] hover:text-[#0C241B]"}`}
                  >
                    Create account
                  </button>
                </div>
              ) : null}

              <div className="mt-6">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#536458]">
                  <Lock className="h-3.5 w-3.5 text-[#B84E10]" aria-hidden="true" />
                  <span>{supabaseReady ? "Secure institutional access" : "Interactive role preview"}</span>
                </div>
                <h2 id="auth-title" className="mt-2 font-display text-2xl font-bold text-[#0C241B] sm:text-3xl">
                  {supabaseReady ? (isSignUp ? "Create your account" : "Welcome back") : "Explore EcoLearn AI"}
                </h2>
                <p className="mt-2 text-sm leading-5 text-[#536458]">
                  {supabaseReady
                    ? "Choose your workspace role during signup. Administrator accounts are provisioned by the institution."
                    : "Preview the role-based workspace. Preview mode does not change server roles or save records."}
                </p>
              </div>

              {authError ? (
                <div role="alert" className="mt-5 flex items-start gap-2 rounded-[7px] border border-[#C55B34] bg-[#FFF2E8] px-3 py-2.5 text-sm text-[#672C1A]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
                  <div className="flex-1">
                    <span>{authError}</span>
                    <button type="button" onClick={clearError} className="ml-2 min-h-8 underline underline-offset-2">Dismiss</button>
                  </div>
                </div>
              ) : null}

              {formError ? (
                <div role="alert" className="mt-4 rounded-[7px] border border-[#C55B34] bg-[#FFF2E8] px-3 py-2.5 text-sm text-[#672C1A]">
                  {formError}
                </div>
              ) : null}

              {infoMessage ? (
                <div role="status" className="mt-4 rounded-[7px] border border-[#B8C9B9] bg-[#EDF3EF] px-3 py-2.5 text-sm text-[#0C241B]">
                  <p>{infoMessage}</p>
                  {confirmationPending ? (
                    <button
                      type="button"
                      onClick={() => void handleResendConfirmation()}
                      disabled={loading || !email.trim()}
                      className="mt-2 min-h-9 font-semibold text-[#1B4332] underline underline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {loading ? "Please wait…" : "Resend confirmation email"}
                    </button>
                  ) : null}
                </div>
              ) : null}

              {supabaseReady ? (
                <>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void signInWithOAuth("google")}
                    className="mt-5 flex min-h-11 w-full items-center justify-center gap-2.5 rounded-[7px] border border-[#C9D0C8] bg-white px-4 py-2.5 text-sm font-semibold text-[#193527] transition-colors hover:border-[#1B4332] hover:bg-[#F7F9F6] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span aria-hidden="true" className="font-bold text-[#4285F4]">G</span>
                    Continue with Google
                  </button>

                  <div className="my-5 flex items-center gap-3 text-xs text-[#68766B]">
                    <span className="h-px flex-1 bg-[#D8D2C5]" />
                    <span>or use email</span>
                    <span className="h-px flex-1 bg-[#D8D2C5]" />
                  </div>

                  <form onSubmit={(event) => void handleEmailSubmit(event)} className="space-y-4">
                    {isSignUp ? (
                      <div>
                        <label className="block text-sm font-medium text-[#233D2F]" htmlFor="full-name-input">Full name</label>
                        <input
                          id="full-name-input"
                          type="text"
                          autoComplete="name"
                          required
                          maxLength={180}
                          value={fullName}
                          onChange={(event) => { setFullName(event.target.value); setFormError(null); }}
                          className="mt-1.5 min-h-11 w-full rounded-[7px] border border-[#C9D0C8] bg-white px-3 text-sm text-[#0C241B] focus:border-[#1B4332] focus:outline-none focus:ring-2 focus:ring-[#1B4332]/15"
                        />
                      </div>
                    ) : null}
                    <div>
                      <label className="block text-sm font-medium text-[#233D2F]" htmlFor="email-input">Email address</label>
                      <div className="mt-1.5 flex min-h-11 items-center gap-2 rounded-[7px] border border-[#C9D0C8] bg-white px-3 focus-within:border-[#1B4332] focus-within:ring-2 focus-within:ring-[#1B4332]/15">
                        <Mail className="h-4 w-4 shrink-0 text-[#66766B]" aria-hidden="true" />
                        <input
                          id="email-input"
                          type="email"
                          autoComplete="email"
                          required
                          value={email}
                          onChange={(event) => { setEmail(event.target.value); setFormError(null); }}
                          placeholder="you@example.com"
                          className="w-full bg-transparent text-sm text-[#0C241B] placeholder:text-[#77847A] focus:outline-none"
                        />
                      </div>
                      {isSignUp ? <p className="mt-1 text-xs text-[#68766B]">Use any valid email address; an .ac.ke address is not required.</p> : null}
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-3">
                        <label className="block text-sm font-medium text-[#233D2F]" htmlFor="password-input">Password</label>
                      </div>
                      <div className="relative mt-1.5">
                        <input
                          id="password-input"
                          type={showPassword ? "text" : "password"}
                          autoComplete={isSignUp ? "new-password" : "current-password"}
                          required
                          minLength={isSignUp ? 6 : undefined}
                          aria-describedby={isSignUp ? "password-hint" : undefined}
                          value={password}
                          onChange={(event) => { setPassword(event.target.value); setFormError(null); }}
                          className="min-h-11 w-full rounded-[7px] border border-[#C9D0C8] bg-white px-3 pr-12 text-sm text-[#0C241B] focus:border-[#1B4332] focus:outline-none focus:ring-2 focus:ring-[#1B4332]/15"
                        />
                        <button
                          type="button"
                          aria-label={`${showPassword ? "Hide" : "Show"} password`}
                          aria-pressed={showPassword}
                          onClick={() => setShowPassword((visible) => !visible)}
                          className="absolute inset-y-0 right-1 flex min-w-10 items-center justify-center rounded-md text-[#536458] hover:bg-[#EDF3EF] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1B4332]"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                        </button>
                      </div>
                      {isSignUp ? <p id="password-hint" className="mt-1 text-xs text-[#68766B]">Use at least 6 characters.</p> : null}
                    </div>

                    {isSignUp ? (
                      <div>
                        <label className="block text-sm font-medium text-[#233D2F]" htmlFor="confirm-password-input">Confirm password</label>
                        <div className="relative mt-1.5">
                          <input
                            id="confirm-password-input"
                            type={showConfirmPassword ? "text" : "password"}
                            autoComplete="new-password"
                            required
                            value={confirmPassword}
                            onChange={(event) => { setConfirmPassword(event.target.value); setFormError(null); }}
                            className="min-h-11 w-full rounded-[7px] border border-[#C9D0C8] bg-white px-3 pr-12 text-sm text-[#0C241B] focus:border-[#1B4332] focus:outline-none focus:ring-2 focus:ring-[#1B4332]/15"
                          />
                          <button
                            type="button"
                            aria-label={`${showConfirmPassword ? "Hide" : "Show"} confirm password`}
                            aria-pressed={showConfirmPassword}
                            onClick={() => setShowConfirmPassword((visible) => !visible)}
                            className="absolute inset-y-0 right-1 flex min-w-10 items-center justify-center rounded-md text-[#536458] hover:bg-[#EDF3EF] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1B4332]"
                          >
                            {showConfirmPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {isSignUp ? (
                      <div>
                        <label className="block text-sm font-medium text-[#233D2F]" htmlFor="workspace-role-select">
                          Workspace role
                        </label>
                        <select
                          id="workspace-role-select"
                          required
                          value={requestedRole}
                          onChange={(event) => {
                            setRequestedRole(event.target.value as SelfSelectableRole | "");
                            setFormError(null);
                          }}
                          className="mt-1.5 min-h-11 w-full rounded-[7px] border border-[#C9D0C8] bg-white px-3 text-sm text-[#0C241B] focus:border-[#1B4332] focus:outline-none focus:ring-2 focus:ring-[#1B4332]/15"
                        >
                          <option value="" disabled>
                            Select your workspace role…
                          </option>
                          {SELF_SELECTABLE_ROLES.map((role) => (
                            <option key={role} value={role}>
                              {ROLE_LABELS[role]}
                            </option>
                          ))}
                        </select>
                        <p className="mt-1 text-xs text-[#68766B]">
                          Required. Administrator access is provisioned separately by the institution.
                        </p>
                      </div>
                    ) : null}

                    <button
                      type="submit"
                      disabled={loading}
                      className="min-h-11 w-full rounded-[7px] bg-[#B84E10] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#9E3F0B] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0C241B] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {loading ? "Please wait…" : isSignUp ? "Create account" : "Sign in"}
                    </button>
                  </form>

                  {!isSignUp ? (
                    <>
                      <div className="mt-4 space-y-2">
                        <button
                          type="button"
                          disabled={resendLoading || !email.trim()}
                          onClick={handleResendConfirmation}
                          className="min-h-10 w-full rounded-[6px] border border-[#C9D0C8] bg-white px-3 py-2 text-sm font-medium text-[#233D2F] transition-colors hover:border-[#1B4332] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {resendLoading ? "Sending confirmation…" : "Resend confirmation email"}
                        </button>
                        {resendMessage ? (
                          <div
                            role={resendIsError ? "alert" : "status"}
                            className={`rounded-[5px] border px-3 py-2 text-xs ${
                              resendIsError
                                ? "border-[#E5884A] bg-[#3B2418] text-[#FFE3D1]"
                                : "border-[#2B624A] bg-[#1B4332] text-white"
                            }`}
                          >
                            {resendMessage}
                          </div>
                        ) : null}
                      </div>
                    </>
                  ) : null}

                  {!isSignUp ? (
                    <details className="group mt-4 rounded-[7px] border border-[#E2DDD2] px-3">
                      <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-[#536458] marker:hidden">
                        More sign-in options
                        <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" />
                      </summary>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void signInWithOAuth("github")}
                        className="mb-3 flex min-h-10 w-full items-center justify-center rounded-[6px] border border-[#C9D0C8] bg-white px-3 text-sm font-medium text-[#233D2F] hover:border-[#1B4332] disabled:opacity-60"
                      >
                        Continue with GitHub
                      </button>
                    </details>
                  ) : null}
                </>
              ) : (
                <div className="mt-5 rounded-[8px] border border-[#D8D2C5] bg-[#F7F5EF] p-4">
                  <p className="text-sm leading-5 text-[#536458]">
                    Live sign-in is not configured in this browser. You can still explore the visual role preview.
                  </p>
                  <button
                    type="button"
                    onClick={openRolePreview}
                    className="mt-4 min-h-11 w-full rounded-[7px] bg-[#B84E10] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#9E3F0B]"
                  >
                    Explore role previews
                  </button>
                </div>
              )}

              {supabaseReady ? (
                <button
                  type="button"
                  onClick={openRolePreview}
                  className="mt-5 flex min-h-10 w-full items-center justify-center gap-2 rounded-[7px] text-sm font-semibold text-[#1B4332] hover:bg-[#EDF3EF]"
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  Explore role previews
                </button>
              ) : null}

            </div>
          </section>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/20 py-4 text-[11px] text-white/75">
          <span>Educational sustainability platform</span>
          <span>Learn · Measure · Improve</span>
        </footer>
      </div>
    </main>
  );
}
