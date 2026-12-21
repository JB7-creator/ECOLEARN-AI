import { useState, type FormEvent } from "react";
import { AlertTriangle, ChevronDown, Lock, Mail, ShieldCheck } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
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
  const [isSignUp, setIsSignUp] = useState(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resendIsError, setResendIsError] = useState(false);

  const handleEmailSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setInfoMessage(null);

    if (!supabaseReady) {
      signInPreview("student", "email", email);
      return;
    }

    if (!email.trim() || !password || (isSignUp && !fullName.trim())) return;
    if (isSignUp) {
      const message = await signUpWithEmail(email.trim(), password, { fullName: fullName.trim() });
      if (message) setInfoMessage(message);
    } else {
      await signInWithEmail(email.trim(), password);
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
        <header className="flex items-center justify-between gap-4 py-5 sm:py-7">
          <a
            href="#home"
            className="inline-flex min-w-0 items-center rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E87A33]"
            aria-label="EcoLearn AI home"
          >
            <BrandWordmark tone="light" width={220} className="w-[min(58vw,220px)]" />
          </a>
          <p className="shrink-0 rounded-full border border-white/25 bg-[#0C241B]/35 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur-md sm:text-xs">
            ESD World Conference 2027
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
                    onClick={() => { setIsSignUp(false); setInfoMessage(null); clearError(); }}
                    className={`min-h-11 rounded-[6px] px-3 text-sm font-semibold transition-colors ${!isSignUp ? "bg-white text-[#0C241B] shadow-sm" : "text-[#536458] hover:text-[#0C241B]"}`}
                  >
                    Sign in
                  </button>
                  <button
                    type="button"
                    aria-pressed={isSignUp}
                    onClick={() => { setIsSignUp(true); setInfoMessage(null); clearError(); }}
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
                    ? "New accounts start with Student access. Campus staff roles are assigned separately."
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

              {infoMessage ? (
                <div role="status" className="mt-4 rounded-[7px] border border-[#B8C9B9] bg-[#EDF3EF] px-3 py-2.5 text-sm text-[#0C241B]">
                  {infoMessage}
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
                          value={fullName}
                          onChange={(event) => setFullName(event.target.value)}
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
                          onChange={(event) => setEmail(event.target.value)}
                          placeholder="name@mnuc.ac.ke"
                          className="w-full bg-transparent text-sm text-[#0C241B] placeholder:text-[#77847A] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-3">
                        <label className="block text-sm font-medium text-[#233D2F]" htmlFor="password-input">Password</label>
                      </div>
                      <input
                        id="password-input"
                        type="password"
                        autoComplete={isSignUp ? "new-password" : "current-password"}
                        required
                        minLength={6}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        className="mt-1.5 min-h-11 w-full rounded-[7px] border border-[#C9D0C8] bg-white px-3 text-sm text-[#0C241B] focus:border-[#1B4332] focus:outline-none focus:ring-2 focus:ring-[#1B4332]/15"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="min-h-11 w-full rounded-[7px] bg-[#B84E10] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#9E3F0B] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0C241B] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {loading ? "Please wait…" : isSignUp ? "Create Student account" : "Sign in"}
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

              <p className="mt-3 text-center text-[11px] leading-4 text-[#68766B]">
                By continuing, you agree to use institutional data responsibly. New self-service accounts receive Student access.
              </p>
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
