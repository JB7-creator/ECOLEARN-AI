import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Info,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Trophy,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  createChallenge,
  fetchChallenges,
  fetchLeaderboard,
  fetchMySubmissions,
  fetchVerificationQueue,
  submitChallengeParticipation,
  uploadChallengeEvidence,
  verifyChallengeSubmission,
  type Challenge,
  type ChallengeDomain,
  type ChallengeSubmission,
  type LeaderboardEntry,
} from "../api/challenges";
import { ApiError, type UserRole } from "../api/client";
import { ROLE_LABELS, useAuth } from "../auth/AuthContext";
import { EmptyDataState, PageBanner, StatusPill } from "../components/ui";
import { HERO_MEDIA } from "../lib/media";
import { AIMissionSuggestions } from "./challenges/AIMissionSuggestions";

type TabKey = "browse" | "mine" | "queue" | "leaderboard";

const VERIFIER_ROLES: UserRole[] = ["educator", "waste_staff", "facilities_staff", "admin"];

const PREVIEW_CHALLENGES = [
  {
    id: "preview-1",
    title: "Native tree planting drive",
    description: "Join the campus green club to plant indigenous seedlings around the north walkway.",
    domain: "campaign",
    points: 40,
  },
  {
    id: "preview-2",
    title: "Clean plastics audit",
    description: "Sort rinsed PET bottles correctly across Hostel Block A collection points.",
    domain: "waste",
    points: 25,
  },
  {
    id: "preview-3",
    title: "Water conservation check",
    description: "Complete the water anomaly module and submit a campus conservation reflection.",
    domain: "education",
    points: 20,
  },
];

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

  const [submitTarget, setSubmitTarget] = useState<Challenge | null>(null);
  const [summaryNote, setSummaryNote] = useState("");
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [evidencePreview, setEvidencePreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [verifyNoteById, setVerifyNoteById] = useState<Record<string, string>>({});

  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newDomain, setNewDomain] = useState<ChallengeDomain>("waste");
  const [newPoints, setNewPoints] = useState("25");
  const [newVerifierRoles, setNewVerifierRoles] = useState<UserRole[]>(["waste_staff"]);

  useEffect(() => {
    return () => {
      if (evidencePreview) URL.revokeObjectURL(evidencePreview);
    };
  }, [evidencePreview]);

  const handleEvidenceSelect = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    if (!selected) return;
    if (selected.size > 5 * 1024 * 1024) {
      setError("Evidence photo must be 5 MB or smaller.");
      return;
    }
    setError(null);
    setEvidenceFile(selected);
    setEvidencePreview(URL.createObjectURL(selected));
  };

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
      setError(err instanceof ApiError ? err.message : "Could not reach the challenges API.");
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
      let uploadedEvidence: { backend: string; key: string } | null = null;
      if (evidenceFile) {
        const up = await uploadChallengeEvidence(token, evidenceFile);
        uploadedEvidence = {
          backend: up.evidence_storage_backend,
          key: up.evidence_storage_key,
        };
      }
      await submitChallengeParticipation(
        token,
        submitTarget.id,
        summaryNote.trim(),
        uploadedEvidence
      );
      setNotice(
        `Submitted "${submitTarget.title}" as self-reported (0 points awarded until verified by another authorized role).`
      );
      setSubmitTarget(null);
      setSummaryNote("");
      setEvidenceFile(null);
      setEvidencePreview(null);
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
      setError(err instanceof ApiError ? err.message : "Could not process verification decision.");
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
        allowed_verifier_roles: newVerifierRoles.length > 0 ? newVerifierRoles : ["admin"],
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
    <div className="space-y-5">
      <PageBanner
        eyebrow="Campus participation"
        title="Green"
        accentWord="challenges"
        description="Complete practical sustainability actions on campus. Points enter your verified record only after independent staff review."
        imageSrc={HERO_MEDIA.greenChallenges.src}
        imageAlt={HERO_MEDIA.greenChallenges.alt}
        caption={HERO_MEDIA.greenChallenges.caption}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-[#0B1F17]/55 px-3 py-1 text-xs font-medium text-[#E8F1EC] backdrop-blur-sm">
            <ShieldCheck className="h-3.5 w-3.5 text-[#A7E2BC]" aria-hidden="true" />
            Independently verified by staff
          </span>
          {!isPreview && token ? (
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-white/25 bg-[#0B1F17]/55 px-3 text-xs font-semibold text-white backdrop-blur-sm hover:bg-[#0B1F17]/75 disabled:opacity-60"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
              Refresh
            </button>
          ) : null}
        </div>
      </PageBanner>

      {isPreview || !token ? (
        <div className="space-y-5">
          <div
            role="status"
            className="flex items-start gap-3 rounded-[10px] border border-[#E6C7AE] bg-[#FAF3ED] px-4 py-3 text-sm text-[#4A2E1F]"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
            <div>
              <span className="font-semibold text-[#3B2418]">Preview catalogue.</span>{" "}
              Sign in with your Supabase account to submit real participation notes, review verification queues, and view the live verified leaderboard.
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-8">
              {PREVIEW_CHALLENGES.map((ch) => (
                <article key={ch.id} className="eco-card flex flex-col justify-between p-5">
                  <div>
                    <div className="flex items-center gap-2">
                      <StatusPill tone="coffee" label={ch.domain} />
                      <StatusPill tone="forest" label={`${ch.points} pts upon verification`} />
                    </div>
                    <h2 className="mt-3 font-display text-base font-bold text-[#0C241B]">{ch.title}</h2>
                    <p className="mt-1.5 text-xs leading-5 text-[#566B60]">{ch.description}</p>
                  </div>
                  <p className="mt-4 border-t border-[#EDF1EE] pt-3 text-xs font-medium text-[#9E3F0B]">
                    Sign in to participate
                  </p>
                </article>
              ))}
            </div>
            <VerificationRulesCard />
          </div>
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
                  className={`min-h-10 rounded-[9px] border px-3.5 text-xs font-semibold transition-colors ${
                    tab === item.key
                      ? "border-[#B84E10] bg-[#B84E10] text-white shadow-sm"
                      : "border-[#DCE3DF] bg-white text-[#344A3F] hover:border-[#B84E10]/50"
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
                className="inline-flex min-h-10 items-center gap-1.5 rounded-[9px] bg-[#1B4332] px-3.5 text-xs font-semibold text-white hover:bg-[#143628]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                {showCreate ? "Close form" : "New challenge"}
              </button>
            ) : null}
          </div>

          {error ? (
            <div role="alert" className="eco-card border-[#E6B993] bg-[#FFF4EB] px-4 py-3 text-sm text-[#7A3109]">
              {error}
            </div>
          ) : null}

          {notice ? (
            <div role="status" className="eco-card flex items-center gap-2 border-[#C2DACB] bg-[#E8F3EC] px-4 py-3 text-sm text-[#143628]">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1B4332]" aria-hidden="true" />
              <span>{notice}</span>
            </div>
          ) : null}

          {isAdmin && showCreate ? (
            <form
              onSubmit={(e) => void handleCreateChallenge(e)}
              className="eco-card grid grid-cols-1 gap-4 p-5 md:grid-cols-2"
            >
              <h2 className="font-display text-lg font-bold text-[#0C241B] md:col-span-2">
                Create institutional challenge
              </h2>
              <div>
                <label className="block text-xs font-medium text-[#344A3F]">Title</label>
                <input
                  required
                  minLength={3}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#344A3F]">Domain</label>
                  <select
                    value={newDomain}
                    onChange={(e) => setNewDomain(e.target.value as ChallengeDomain)}
                    className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-2.5 text-sm text-[#0C241B]"
                  >
                    <option value="waste">Waste</option>
                    <option value="resources">Resources</option>
                    <option value="education">Education</option>
                    <option value="campaign">Campaign</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#344A3F]">Points (1–500)</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={newPoints}
                    onChange={(e) => setNewPoints(e.target.value)}
                    className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B]"
                  />
                </div>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-[#344A3F]">Description</label>
                <textarea
                  required
                  minLength={5}
                  rows={2}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="mt-1 w-full rounded-[8px] border border-[#DCE3DF] bg-white p-3 text-sm text-[#0C241B]"
                />
              </div>
              <div>
                <p className="block text-xs font-medium text-[#344A3F]">Allowed verifier roles</p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {VERIFIER_ROLES.map((role) => {
                    const checked = newVerifierRoles.includes(role);
                    return (
                      <label
                        key={role}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                          checked
                            ? "border-[#1B4332] bg-[#E8F3EC] text-[#143628]"
                            : "border-[#DCE3DF] bg-white text-[#566B60]"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setNewVerifierRoles((prev) =>
                              checked ? prev.filter((r) => r !== role) : [...prev, role]
                            )
                          }
                          className="accent-[#1B4332]"
                        />
                        {ROLE_LABELS[role]}
                      </label>
                    );
                  })}
                </div>
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="min-h-10 w-full rounded-[8px] bg-[#B84E10] px-4 text-sm font-semibold text-white hover:bg-[#9E3F0B]"
                >
                  Publish challenge
                </button>
              </div>
            </form>
          ) : null}

          {tab === "browse" ? (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-8">
                {challenges.length === 0 ? (
                  <EmptyDataState
                    title="No active challenges yet"
                    description="Administrators can publish recycling, conservation, or learning challenges. Verified participation feeds the institutional leaderboard."
                  />
                ) : (
                  challenges.map((ch) => (
                    <article key={ch.id} className="eco-card-interactive p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusPill tone="coffee" label={ch.domain} />
                            <StatusPill tone="forest" label={`${ch.points_reward} pts`} />
                          </div>
                          <h3 className="mt-2 font-display text-lg font-bold text-[#0C241B]">
                            {ch.title}
                          </h3>
                          <p className="mt-1 text-sm text-[#566B60]">{ch.description}</p>
                          <p className="mt-2 text-xs text-[#687C71]">
                            Verified by: {ch.allowed_verifier_roles.map((r) => ROLE_LABELS[r] || r).join(", ")}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSubmitTarget(ch);
                            setSummaryNote("");
                          }}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-[8px] bg-[#B84E10] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#9E3F0B]"
                        >
                          <Send className="h-3.5 w-3.5" aria-hidden="true" />
                          Submit
                        </button>
                      </div>
                    </article>
                  ))
                )}

                {submitTarget ? (
                  <form
                    onSubmit={(e) => void handleSubmitParticipation(e)}
                    className="eco-card space-y-3 border-[#F0C29E] bg-[#FFF8F2] p-5"
                  >
                    <h4 className="font-display text-base font-bold text-[#0C241B]">
                      Submit participation: {submitTarget.title}
                    </h4>
                    <p className="text-xs text-[#5B290F]">
                      Saved strictly as <strong>self-reported</strong> (0 points until verified by an authorized role).
                    </p>
                    <textarea
                      required
                      minLength={5}
                      maxLength={1000}
                      rows={3}
                      value={summaryNote}
                      onChange={(e) => setSummaryNote(e.target.value)}
                      placeholder="Describe what you completed, location, and observable impact."
                      className="w-full rounded-[8px] border border-[#DCE3DF] bg-white p-3 text-sm text-[#0C241B] focus:border-[#B84E10] focus:outline-none"
                    />
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-[8px] border border-[#DCE3DF] bg-white px-3.5 text-xs font-semibold text-[#1B4332] hover:border-[#1B4332]">
                        <Camera className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
                        <span>{evidenceFile ? "Change evidence photo" : "Attach evidence photo (optional)"}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          capture="environment"
                          onChange={handleEvidenceSelect}
                          className="sr-only"
                        />
                      </label>
                      {evidenceFile ? (
                        <button
                          type="button"
                          onClick={() => {
                            setEvidenceFile(null);
                            setEvidencePreview(null);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#9E3F0B] hover:underline"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Remove
                        </button>
                      ) : null}
                    </div>
                    {evidencePreview ? (
                      <img
                        src={evidencePreview}
                        alt="Evidence preview"
                        className="h-32 w-48 rounded-[8px] border border-[#E2E8E4] object-cover"
                      />
                    ) : null}
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="min-h-10 rounded-[8px] bg-[#B84E10] px-4 text-sm font-semibold text-white disabled:opacity-60"
                      >
                        {submitting ? "Submitting…" : "Send for verification"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubmitTarget(null)}
                        className="min-h-10 rounded-[8px] border border-[#DCE3DF] bg-white px-4 text-sm text-[#344A3F]"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : null}
              </div>
              <div className="space-y-5 lg:col-span-4">
                <VerificationRulesCard />
                {/* AI mission coach — recommendations only, never awards points */}
                {token && !isPreview ? <AIMissionSuggestions token={token} /> : null}
              </div>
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
                  <div key={s.id} className="eco-card space-y-2 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-[#0C241B]">{challengeTitleById(s.challenge_id)}</p>
                        <p className="mt-1 text-sm text-[#566B60]">{s.summary_note}</p>
                        <p className="mt-1 text-xs text-[#687C71]">
                          Submitted {new Date(s.created_at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}
                          {s.evidence_storage_key ? " · Photo evidence attached" : ""}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1.5">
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
                        {s.verification_status === "verified" && (s.points_awarded ?? 0) > 0 ? (
                          <span className="font-display text-xs font-bold text-[#1B4332] tabular-nums">
                            +{s.points_awarded} pts awarded
                          </span>
                        ) : null}
                      </div>
                    </div>
                    {s.verification_note ? (
                      <div className={`rounded-[8px] border px-3 py-2 text-xs ${
                        s.verification_status === "rejected"
                          ? "border-[#F0C29E] bg-[#FFF4EB] text-[#7A3109]"
                          : "border-[#C2DACB] bg-[#F3F8F5] text-[#143628]"
                      }`}>
                        <span className="font-semibold">Verifier note:</span> {s.verification_note}
                      </div>
                    ) : null}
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
                  <div key={s.id} className="eco-card border-[#DEC8B7] bg-[#FAF5F0] p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[#0C241B]">
                          <ClipboardCheck className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
                          <span>{challengeTitleById(s.challenge_id)}</span>
                        </div>
                        {s.display_name ? (
                          <p className="mt-0.5 text-xs font-medium text-[#52645A]">
                            Participant: {s.display_name}
                          </p>
                        ) : null}
                        <p className="mt-1 text-sm text-[#344A3F]">{s.summary_note}</p>
                        {s.evidence_url ? (
                          <a
                            href={s.evidence_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-2 inline-block"
                          >
                            <img
                              src={s.evidence_url}
                              alt="Participant submitted evidence"
                              className="h-28 w-44 rounded-[8px] border border-[#E2E8E4] object-cover transition-transform hover:scale-[1.03]"
                            />
                          </a>
                        ) : s.evidence_storage_key ? (
                          <p className="mt-1.5 text-xs text-[#687C71]">
                            Evidence file stored: <code>{s.evidence_storage_key}</code>
                          </p>
                        ) : null}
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
                        className="min-h-9 min-w-[200px] flex-1 rounded-[7px] border border-[#DCE3DF] bg-white px-3 text-xs text-[#0C241B]"
                      />
                      <button
                        type="button"
                        onClick={() => void handleVerify(s.id, "verified")}
                        className="inline-flex min-h-9 items-center gap-1 rounded-[7px] bg-[#1B4332] px-3 text-xs font-semibold text-white hover:bg-[#143628]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Verify
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleVerify(s.id, "rejected")}
                        className="inline-flex min-h-9 items-center gap-1 rounded-[7px] bg-[#B84E10] px-3 text-xs font-semibold text-white hover:bg-[#9E3F0B]"
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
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
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                <div className="eco-card p-5 lg:col-span-6">
                  <h2 className="font-display text-base font-bold text-[#0C241B]">
                    Points distribution
                  </h2>
                  <div className="mt-3 h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={leaderboard.slice(0, 8)}
                        layout="vertical"
                        margin={{ left: 10, right: 16, top: 4, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#EDF1EE" horizontal={false} />
                        <XAxis type="number" tick={{ fontSize: 11, fill: "#566B60" }} axisLine={false} tickLine={false} />
                        <YAxis type="category" dataKey="display_name" width={100} tick={{ fontSize: 11, fill: "#0C241B" }} axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={{ borderRadius: 8, fontSize: 12 }} />
                        <Bar dataKey="verified_points" radius={[0, 6, 6, 0]} animationDuration={650} animationEasing="ease-out">
                          {leaderboard.slice(0, 8).map((entry, idx) => (
                            <Cell key={entry.user_id} fill={idx === 0 ? "#B84E10" : "#1B4332"} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className="eco-card overflow-x-auto p-5 lg:col-span-6">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#E2E8E4] text-xs font-semibold text-[#52645A]">
                        <th className="py-2 pr-4">Rank</th>
                        <th className="py-2 pr-4">Participant</th>
                        <th className="py-2 text-right">Verified points</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF1EE]">
                      {leaderboard.map((row) => (
                        <tr key={row.user_id}>
                          <td className="py-3 pr-4 font-display font-bold text-[#B84E10]">
                            #{row.rank}
                          </td>
                          <td className="py-3 pr-4 font-medium text-[#0C241B]">{row.display_name}</td>
                          <td className="py-3 text-right font-semibold text-[#1B4332] tabular-nums">
                            {row.verified_points.toLocaleString("en-US")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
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
    <aside className="eco-card h-fit border-[#DEC8B7] bg-[#FAF5F0] p-5 lg:col-span-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-[#3B2418]">
        <Trophy className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
        <span>Verification rules</span>
      </div>
      <ul className="mt-3 space-y-2.5 text-xs leading-5 text-[#5E4535]">
        <li>No one — including students, staff, or admins — can verify their own submission.</li>
        <li>Verifier role must match the challenge domain (for example waste staff for recycling drives).</li>
        <li>Unique ledger constraints prevent duplicate point awards during concurrent clicks.</li>
      </ul>
    </aside>
  );
}
