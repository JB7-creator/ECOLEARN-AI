import {
  CheckCircle2,
  ClipboardCheck,
  Plus,
  RefreshCw,
  Send,
  Trophy,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  createChallenge,
  fetchChallenges,
  fetchLeaderboard,
  fetchMySubmissions,
  fetchVerificationQueue,
  submitChallengeParticipation,
  verifyChallengeSubmission,
  type Challenge,
  type ChallengeDomain,
  type ChallengeSubmission,
  type LeaderboardEntry,
} from "../api/challenges";
import { ApiError, type UserRole } from "../api/client";
import { ROLE_LABELS, useAuth } from "../auth/AuthContext";
import { EmptyDataState, StatusPill } from "../components/ui";

type TabKey = "browse" | "mine" | "queue" | "leaderboard";

const VERIFIER_ROLES: UserRole[] = ["educator", "waste_staff", "facilities_staff", "admin"];

export function ChallengesModule() {
  const { user } = useAuth();
  const token = user?.token ?? null;
  const isPreview = user?.previewOnly === true;
  const isVerifier = Boolean(user && VERIFIER_ROLES.includes(user.role));
  const isAdmin = user?.role === "admin";

  const [tab, setTab] = useState<TabKey>("browse");
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [mySubmissions, setMySubmissions] = useState<ChallengeSubmission[]>([]);
  const [queue, setQueue] = useState<ChallengeSubmission[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Participation submission state
  const [submitTarget, setSubmitTarget] = useState<Challenge | null>(null);
  const [summaryNote, setSummaryNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Verification note state
  const [verifyNoteById, setVerifyNoteById] = useState<Record<string, string>>({});

  // Admin create challenge state
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newDomain, setNewDomain] = useState<ChallengeDomain>("waste");
  const [newPoints, setNewPoints] = useState("25");
  const [newVerifierRole, setNewVerifierRole] = useState<UserRole>("waste_staff");

  const loadData = useCallback(async () => {
    if (!token || isPreview) return;
    setLoading(true);
    setError(null);
    try {
      const [challengeList, mineList, board] = await Promise.all([
        fetchChallenges(token),
        fetchMySubmissions(token),
        fetchLeaderboard(token),
      ]);
      setChallenges(challengeList);
      setMySubmissions(mineList);
      setLeaderboard(board);
      if (isVerifier) {
        const pending = await fetchVerificationQueue(token, "self_reported");
        setQueue(pending);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not reach the challenges API."
      );
    } finally {
      setLoading(false);
    }
  }, [token, isPreview, isVerifier]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSubmitParticipation = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !submitTarget || summaryNote.trim().length < 5) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await submitChallengeParticipation(token, submitTarget.id, summaryNote.trim());
      setNotice(
        `Submitted "${submitTarget.title}" as self-reported (0 points awarded until verified by another authorized role).`
      );
      setSubmitTarget(null);
      setSummaryNote("");
      await loadData();
      setTab("mine");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit participation.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify = async (submissionId: string, decision: "verified" | "rejected") => {
    if (!token) return;
    setError(null);
    setNotice(null);
    try {
      const note = verifyNoteById[submissionId]?.trim() || "";
      const res = await verifyChallengeSubmission(token, submissionId, decision, note);
      setNotice(
        decision === "verified"
          ? `Submission verified (${res.points_awarded} points awarded to ledger).`
          : "Submission rejected."
      );
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not process verification decision."
      );
    }
  };

  const handleCreateChallenge = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !isAdmin) return;
    setError(null);
    setNotice(null);
    try {
      const created = await createChallenge(token, {
        title: newTitle.trim(),
        description: newDesc.trim(),
        domain: newDomain,
        points_reward: Math.max(1, Math.min(500, Number(newPoints) || 25)),
        allowed_verifier_roles: [newVerifierRole],
      });
      setNotice(`Challenge "${created.title}" created (${created.points_reward} pts).`);
      setShowCreate(false);
      setNewTitle("");
      setNewDesc("");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create challenge.");
    }
  };

  const challengeTitleById = (id: string) =>
    challenges.find((c) => c.id === id)?.title ?? "Campus challenge";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B624A] pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            Green challenges and verification
          </h2>
          <p className="mt-1 text-sm text-[#B7CBC0]">
            Zero points are granted on submission. Self-verification is blocked for every role.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusPill tone="forest" label="SELECT FOR UPDATE ledger lock" />
          {!isPreview && token ? (
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border border-[#2B624A] bg-[#143628] px-3 text-xs font-semibold text-white transition-colors hover:border-[#E87A33] disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          ) : null}
        </div>
      </div>

      {isPreview || !token ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <EmptyDataState
              title="Live challenges require a signed-in account"
              description="Preview workspaces carry no campus identity. Sign in with your Supabase account to browse active challenges, submit participation, verify entries, and view verified leaderboard points."
            />
          </div>
          <VerificationRulesCard />
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="tablist" aria-label="Challenges views" className="flex flex-wrap gap-2">
              {(
                [
                  { key: "browse", label: `Challenges (${challenges.length})` },
                  { key: "mine", label: `My submissions (${mySubmissions.length})` },
                  ...(isVerifier
                    ? [{ key: "queue" as const, label: `Verification queue (${queue.length})` }]
                    : []),
                  { key: "leaderboard", label: "Verified leaderboard" },
                ] as { key: TabKey; label: string }[]
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  onClick={() => setTab(item.key)}
                  className={`min-h-10 rounded-[6px] border px-3.5 text-xs font-semibold transition-colors ${
                    tab === item.key
                      ? "border-[#E5884A] bg-[#B84E10] text-white"
                      : "border-[#2B624A] bg-[#143628] text-[#B7CBC0] hover:text-white"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {isAdmin ? (
              <button
                type="button"
                onClick={() => setShowCreate((prev) => !prev)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-3.5 text-xs font-semibold text-white hover:bg-[#CF5E18]"
              >
                <Plus className="h-3.5 w-3.5" />
                {showCreate ? "Close form" : "New challenge"}
              </button>
            ) : null}
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-[8px] border border-[#E5884A] bg-[#29170E] px-4 py-3 text-sm text-[#FFCAA5]"
            >
              {error}
            </div>
          ) : null}

          {notice ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-[8px] border border-[#2B624A] bg-[#143628] px-4 py-3 text-sm text-[#EDF3EF]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#E87A33]" />
              <span>{notice}</span>
            </div>
          ) : null}

          {isAdmin && showCreate ? (
            <form
              onSubmit={(e) => void handleCreateChallenge(e)}
              className="grid grid-cols-1 gap-4 rounded-[8px] border border-[#6B4531] bg-[#3B2418] p-5 md:grid-cols-2"
            >
              <h3 className="font-display text-lg font-bold text-white md:col-span-2">
                Create institutional challenge
              </h3>
              <div>
                <label className="block text-xs font-medium text-[#EADBD0]">Title</label>
                <input
                  required
                  minLength={3}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="mt-1 min-h-10 w-full rounded-[6px] border border-[#6B4531] bg-[#29170E] px-3 text-sm text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#EADBD0]">Domain</label>
                  <select
                    value={newDomain}
                    onChange={(e) => setNewDomain(e.target.value as ChallengeDomain)}
                    className="mt-1 min-h-10 w-full rounded-[6px] border border-[#6B4531] bg-[#29170E] px-2.5 text-sm text-white"
                  >
                    <option value="waste">Waste</option>
                    <option value="resources">Resources</option>
                    <option value="education">Education</option>
                    <option value="campaign">Campaign</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#EADBD0]">Points (1–500)</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={newPoints}
                    onChange={(e) => setNewPoints(e.target.value)}
                    className="mt-1 min-h-10 w-full rounded-[6px] border border-[#6B4531] bg-[#29170E] px-3 text-sm text-white"
                  />
                </div>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-[#EADBD0]">Description</label>
                <textarea
                  required
                  minLength={5}
                  rows={2}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="mt-1 w-full rounded-[6px] border border-[#6B4531] bg-[#29170E] p-3 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#EADBD0]">
                  Allowed verifier role
                </label>
                <select
                  value={newVerifierRole}
                  onChange={(e) => setNewVerifierRole(e.target.value as UserRole)}
                  className="mt-1 min-h-10 w-full rounded-[6px] border border-[#6B4531] bg-[#29170E] px-2.5 text-sm text-white"
                >
                  {VERIFIER_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {ROLE_LABELS[role]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="min-h-10 w-full rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-4 text-sm font-semibold text-white"
                >
                  Publish challenge
                </button>
              </div>
            </form>
          ) : null}

          {tab === "browse" ? (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-7">
                {challenges.length === 0 ? (
                  <EmptyDataState
                    title="No active challenges yet"
                    description="Administrators can publish recycling, conservation, or learning challenges. Verified participation feeds the institutional leaderboard."
                  />
                ) : (
                  challenges.map((ch) => (
                    <article
                      key={ch.id}
                      className="rounded-[8px] border border-[#2B624A] bg-[#143628] p-5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusPill tone="coffee" label={ch.domain} />
                            <StatusPill tone="forest" label={`${ch.points_reward} pts`} />
                          </div>
                          <h3 className="mt-2 font-display text-lg font-bold text-white">
                            {ch.title}
                          </h3>
                          <p className="mt-1 text-sm text-[#B7CBC0]">{ch.description}</p>
                          <p className="mt-2 text-xs text-[#9EB9AA]">
                            Verifiers:{" "}
                            {ch.allowed_verifier_roles
                              .map((r) => ROLE_LABELS[r] || r)
                              .join(", ")}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSubmitTarget(ch);
                            setSummaryNote("");
                          }}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-3 text-xs font-semibold text-white hover:bg-[#CF5E18]"
                        >
                          <Send className="h-3.5 w-3.5" />
                          Submit
                        </button>
                      </div>
                    </article>
                  ))
                )}

                {submitTarget ? (
                  <form
                    onSubmit={(e) => void handleSubmitParticipation(e)}
                    className="space-y-3 rounded-[8px] border border-[#E5884A] bg-[#29170E] p-5"
                  >
                    <h4 className="font-display text-base font-bold text-white">
                      Submit participation: {submitTarget.title}
                    </h4>
                    <p className="text-xs text-[#EADBD0]">
                      Saved strictly as <strong>self-reported</strong> (0 points until approved by
                      an authorized verifier).
                    </p>
                    <textarea
                      required
                      minLength={5}
                      maxLength={1000}
                      rows={3}
                      value={summaryNote}
                      onChange={(e) => setSummaryNote(e.target.value)}
                      placeholder="Describe what you completed, location, and observable impact."
                      className="w-full rounded-[6px] border border-[#6B4531] bg-[#0C241B] p-3 text-sm text-white focus:border-[#E87A33] focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="min-h-10 rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-4 text-sm font-semibold text-white disabled:opacity-60"
                      >
                        {submitting ? "Submitting…" : "Send for verification"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubmitTarget(null)}
                        className="min-h-10 rounded-[6px] border border-[#6B4531] px-4 text-sm text-[#EADBD0]"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : null}
              </div>
              <VerificationRulesCard />
            </div>
          ) : null}

          {tab === "mine" ? (
            mySubmissions.length === 0 ? (
              <EmptyDataState
                title="No submissions yet"
                description="Choose an active challenge and submit a participation note. Self-reported entries remain separate from verified points."
              />
            ) : (
              <div className="space-y-3">
                {mySubmissions.map((s) => (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-[8px] border border-[#2B624A] bg-[#143628] p-4"
                  >
                    <div>
                      <p className="font-semibold text-white">
                        {challengeTitleById(s.challenge_id)}
                      </p>
                      <p className="mt-1 text-sm text-[#B7CBC0]">{s.summary_note}</p>
                      <p className="mt-1 text-xs text-[#9EB9AA]">
                        {new Date(s.created_at).toLocaleString("en-KE", {
                          timeZone: "Africa/Nairobi",
                        })}
                      </p>
                    </div>
                    <StatusPill
                      tone={
                        s.verification_status === "verified"
                          ? "forest"
                          : s.verification_status === "rejected"
                          ? "burnt"
                          : "coffee"
                      }
                      label={s.verification_status.replace("_", " ")}
                    />
                  </div>
                ))}
              </div>
            )
          ) : null}

          {tab === "queue" && isVerifier ? (
            queue.length === 0 ? (
              <EmptyDataState
                title="Verification queue is clear"
                description="No pending self-reported submissions require review right now."
              />
            ) : (
              <div className="space-y-3">
                {queue.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-[8px] border border-[#6B4531] bg-[#3B2418] p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 text-sm font-semibold text-white">
                          <ClipboardCheck className="h-4 w-4 text-[#E87A33]" />
                          <span>{challengeTitleById(s.challenge_id)}</span>
                        </div>
                        <p className="mt-1 text-sm text-[#EADBD0]">{s.summary_note}</p>
                      </div>
                      <StatusPill tone="coffee" label="self reported" />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <input
                        value={verifyNoteById[s.id] || ""}
                        onChange={(e) =>
                          setVerifyNoteById((prev) => ({ ...prev, [s.id]: e.target.value }))
                        }
                        placeholder="Optional verifier note"
                        className="min-h-9 min-w-[200px] flex-1 rounded-[6px] border border-[#6B4531] bg-[#29170E] px-3 text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={() => void handleVerify(s.id, "verified")}
                        className="inline-flex min-h-9 items-center gap-1 rounded-[6px] border border-[#2B624A] bg-[#1B4332] px-3 text-xs font-semibold text-white hover:bg-[#245943]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Verify
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleVerify(s.id, "rejected")}
                        className="inline-flex min-h-9 items-center gap-1 rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-3 text-xs font-semibold text-white hover:bg-[#CF5E18]"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : null}

          {tab === "leaderboard" ? (
            leaderboard.length === 0 ? (
              <EmptyDataState
                title="No verified leaderboard entries yet"
                description="Self-reported submissions remain separate from verified points. Points appear here only after an authorized domain verifier approves another user's entry."
              />
            ) : (
              <div className="overflow-x-auto rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#2B624A] text-xs text-[#B7CBC0]">
                      <th className="py-2 pr-4 font-medium">Rank</th>
                      <th className="py-2 pr-4 font-medium">Participant</th>
                      <th className="py-2 text-right font-medium">Verified points</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2B624A]/60">
                    {leaderboard.map((row) => (
                      <tr key={row.user_id}>
                        <td className="py-3 pr-4 font-display font-bold text-[#E87A33]">
                          #{row.rank}
                        </td>
                        <td className="py-3 pr-4 font-medium text-white">{row.display_name}</td>
                        <td className="py-3 text-right font-mono font-semibold text-white">
                          {row.verified_points.toLocaleString("en-US")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : null}
        </>
      )}
    </div>
  );
}

function VerificationRulesCard() {
  return (
    <aside className="rounded-[8px] border border-[#6B4531] bg-[#3B2418] p-5 lg:col-span-5">
      <div className="flex items-center gap-2 text-sm font-semibold text-white">
        <Trophy className="h-4 w-4 text-[#E87A33]" />
        <span>Verification rules</span>
      </div>
      <ul className="mt-3 space-y-2 text-xs leading-relaxed text-[#EADBD0]">
        <li>Student, staff, and admin self-approval all return HTTP 403.</li>
        <li>
          Verifier role must match the challenge domain (for example waste staff for recycling
          drives).
        </li>
        <li>Unique ledger constraint blocks duplicate point awards during concurrent clicks.</li>
      </ul>
    </aside>
  );
}
