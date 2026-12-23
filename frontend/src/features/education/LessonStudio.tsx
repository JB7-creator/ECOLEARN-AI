import {
  CheckCircle2,
  ClipboardList,
  Eye,
  FileEdit,
  Loader2,
  PenLine,
  RefreshCw,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  decideStudioDraft,
  createStudioDraft,
  fetchStudioDraft,
  fetchStudioDrafts,
  submitStudioDraft,
  updateStudioDraft,
  type LanguageLessonContentData,
  type StudioDecision,
  type StudioDraftDetail,
  type StudioDraftSummary,
  type Topic,
} from "../../api/education";
import { ApiError } from "../../api/client";
import { EmptyDataState, StatusPill } from "../../components/ui";

/** Lesson Studio.
 *  Educators: create a bilingual draft from their OWN source material, inspect
 *  the AI generation, edit scalars while status=draft, submit for review.
 *  ADMIN: review ALL drafts and make PER-LANGUAGE decisions (approve / reject /
 *  skip each of EN and SW independently) — the core workflow. Approvals
 *  materialize the published lesson + assessment; their ids are shown as links. */

const LANG_LABELS: Record<"en" | "sw", string> = { en: "English", sw: "Kiswahili" };

const DRAFT_STATUS_TONES: Record<string, "forest" | "coffee" | "burnt" | "muted"> = {
  draft: "muted",
  in_review: "coffee",
  approved: "forest",
  rejected: "burnt",
};

function describeStudioError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 429) {
      return "Daily AI limit reached. The studio needs an AI request for drafting — try again after the Africa/Nairobi quota reset.";
    }
    if (err.status === 503) {
      return err.message || "AI drafting is unavailable right now — no draft was created.";
    }
    if (err.status === 409) {
      return err.message || "This draft state conflicts with the requested change.";
    }
    if (err.status === 422) {
      return err.message || "The content failed schema validation — fix it and retry.";
    }
    if (err.status === 403) {
      return err.message || "Your role is not permitted to do this.";
    }
    return err.message || fallback;
  }
  if (err instanceof Error) return err.message || fallback;
  return fallback;
}

export function LessonStudio({
  token,
  role,
  topics,
  onOpenLesson,
}: {
  token: string;
  role: "educator" | "admin";
  topics: Topic[];
  onOpenLesson: (lessonId: string, topicId?: string) => void;
}) {
  const isAdmin = role === "admin";
  const [drafts, setDrafts] = useState<StudioDraftSummary[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [listLoading, setListLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);

  const loadDrafts = useCallback(async () => {
    setListLoading(true);
    setListError(null);
    try {
      const data = await fetchStudioDrafts(token);
      setDrafts(data);
    } catch (err) {
      setListError(describeStudioError(err, "Could not load studio drafts."));
    } finally {
      setListLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadDrafts();
  }, [loadDrafts]);

  return (
    <section className="eco-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FAF5F0] text-[#9E3F0B]">
            <PenLine className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-bold text-[#0C241B]">Lesson Studio</p>
            <p className="text-[11px] text-[#566B60]">
              {isAdmin
                ? "Review educator drafts — approve, reject, or skip each language separately."
                : "Draft bilingual lessons from your own approved source material, then submit them for admin review."}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadDrafts()}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-[7px] border border-[#DCE3DF] bg-white px-2.5 text-xs font-semibold text-[#344A3F] transition-colors hover:border-[#B84E10]"
          >
            <RefreshCw className={`h-3 w-3 ${listLoading ? "animate-spin" : ""}`} aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowCreate((prev) => !prev)}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-[7px] bg-[#B84E10] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#9E3F0B]"
          >
            {showCreate ? "Close form" : "New draft"}
          </button>
        </div>
      </div>

      {showCreate ? (
        <CreateDraftForm
          token={token}
          topics={topics}
          onCreated={() => {
            setShowCreate(false);
            void loadDrafts();
          }}
        />
      ) : null}

      <div className="mt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#52645A]">
          {isAdmin ? "All educator drafts" : "Your drafts"}
        </p>
        {listLoading ? (
          <p className="mt-2 flex items-center gap-2 text-sm text-[#566B60]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B84E10]" aria-hidden="true" />
            Loading drafts…
          </p>
        ) : listError ? (
          <p role="alert" className="mt-2 text-sm text-[#9E3F0B]">
            {listError}
          </p>
        ) : (drafts ?? []).length === 0 ? (
          <p className="mt-2 rounded-[9px] border border-dashed border-[#CFD9D2] bg-[#F7FAF8] px-3.5 py-3 text-xs leading-5 text-[#566B60]">
            {isAdmin
              ? "No educator drafts exist yet. Drafts appear here once educators create and submit them."
              : "No drafts yet. Create one from your own source material — the AI drafts both English and Kiswahili versions for admin review."}
          </p>
        ) : (
          <ul className="mt-2 space-y-2">
            {(drafts ?? []).map((draft) => (
              <li key={draft.id}>
                <button
                  type="button"
                  aria-pressed={selectedDraftId === draft.id}
                  onClick={() => setSelectedDraftId(selectedDraftId === draft.id ? null : draft.id)}
                  className={`w-full rounded-[10px] border px-3.5 py-3 text-left transition-colors ${
                    selectedDraftId === draft.id
                      ? "border-[#B84E10] bg-[#FFF4EB]"
                      : "border-[#E2E8E4] bg-white hover:border-[#B84E10]/50"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#0C241B]">{draft.title}</span>
                    <StatusPill
                      tone={DRAFT_STATUS_TONES[draft.status] ?? "muted"}
                      label={draft.status.replace("_", " ")}
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-[#566B60]">
                    Topic: {draft.topic_title ?? "Unknown"} ·{" "}
                    {draft.created_at ? new Date(draft.created_at).toLocaleDateString("en-KE") : "—"}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <LanguageStatusChip language="en" status={draft.en_status} />
                    <LanguageStatusChip language="sw" status={draft.sw_status} />
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {selectedDraftId ? (
        <DraftDetailPanel
          key={selectedDraftId}
          token={token}
          draftId={selectedDraftId}
          isAdmin={isAdmin}
          onOpenLesson={onOpenLesson}
          onChanged={() => void loadDrafts()}
        />
      ) : null}
    </section>
  );
}

function LanguageStatusChip({
  language,
  status,
}: {
  language: "en" | "sw";
  status: string;
}) {
  const tone = DRAFT_STATUS_TONES[status] ?? "muted";
  return (
    <span className="inline-flex items-center gap-1">
      <StatusPill tone={tone} label={`${LANG_LABELS[language]}: ${status}`} />
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Create draft                                                         */
/* ------------------------------------------------------------------ */

function CreateDraftForm({
  token,
  topics,
  onCreated,
}: {
  token: string;
  topics: Topic[];
  onCreated: () => void;
}) {
  const [topicId, setTopicId] = useState(topics[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [sourceMaterial, setSourceMaterial] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const sourceLength = sourceMaterial.trim().length;
  const canSubmit =
    topicId.length > 0 && title.trim().length >= 1 && sourceLength >= 80 && !submitting;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const draft = await createStudioDraft(token, {
        topic_id: topicId,
        title: title.trim(),
        source_material: sourceMaterial.trim(),
        source_url: sourceUrl.trim(),
        notes: notes.trim(),
      });
      setNotice(`Draft "${draft.title}" created with EN + SW content and sent to review when you submit it.`);
      setTitle("");
      setSourceMaterial("");
      setSourceUrl("");
      setNotes("");
      onCreated();
    } catch (err) {
      setError(describeStudioError(err, "Could not create the draft."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mt-4 space-y-3 rounded-[10px] border border-[#DEC8B7] bg-[#FAF5F0] p-4">
      <div>
        <p className="text-sm font-bold text-[#3B2418]">Create a draft from source material</p>
        <p className="mt-0.5 text-[11px] leading-5 text-[#7A3109]">
          The AI drafts ONLY from the source material you paste here — never from its own
          general knowledge. Generation uses one governed AI request (counts toward your daily
          quota). If the source is insufficient, the backend refuses and no draft is created.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="studio-topic" className="block text-xs font-medium text-[#4A2E1F]">
            Topic
          </label>
          <select
            id="studio-topic"
            value={topicId}
            onChange={(event) => setTopicId(event.target.value)}
            className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B] focus:border-[#B84E10] focus:outline-none"
          >
            {topics.map((topic) => (
              <option key={topic.id} value={topic.id}>
                {topic.title}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="studio-title" className="block text-xs font-medium text-[#4A2E1F]">
            Draft title
          </label>
          <input
            id="studio-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={200}
            className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B] focus:border-[#B84E10] focus:outline-none"
          />
        </div>
      </div>
      <div>
        <label htmlFor="studio-source" className="block text-xs font-medium text-[#4A2E1F]">
          Source material (minimum 80 characters — the only content the AI may use)
        </label>
        <textarea
          id="studio-source"
          rows={6}
          value={sourceMaterial}
          onChange={(event) => setSourceMaterial(event.target.value)}
          className="mt-1 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 py-2 text-sm text-[#0C241B] focus:border-[#B84E10] focus:outline-none"
        />
        <p className="mt-1 text-[11px] tabular-nums text-[#687C71]">
          {sourceLength} / 80 characters minimum
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="studio-source-url" className="block text-xs font-medium text-[#4A2E1F]">
            Source URL (optional)
          </label>
          <input
            id="studio-source-url"
            type="url"
            value={sourceUrl}
            onChange={(event) => setSourceUrl(event.target.value)}
            placeholder="https://…"
            className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B] focus:border-[#B84E10] focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="studio-notes" className="block text-xs font-medium text-[#4A2E1F]">
            Notes for the reviewer (optional)
          </label>
          <input
            id="studio-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B] focus:border-[#B84E10] focus:outline-none"
          />
        </div>
      </div>
      {error ? (
        <p role="alert" className="rounded-[8px] border border-[#F0C29E] bg-[#FFF4EB] px-3 py-2 text-xs text-[#7A3109]">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-[8px] border border-[#C2DACB] bg-[#E8F3EC] px-3 py-2 text-xs text-[#143628]">
          {notice}
        </p>
      ) : null}
      <button
        type="button"
        onClick={() => void handleSubmit()}
        disabled={!canSubmit}
        aria-busy={submitting}
        className="inline-flex min-h-10 items-center gap-2 rounded-[8px] bg-[#B84E10] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {submitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Drafting EN + SW with AI…
          </>
        ) : (
          <>
            <PenLine className="h-4 w-4" aria-hidden="true" />
            Create bilingual draft
          </>
        )}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Draft detail (source inspection / edit / submit / decide)             */
/* ------------------------------------------------------------------ */

function DraftDetailPanel({
  token,
  draftId,
  isAdmin,
  onOpenLesson,
  onChanged,
}: {
  token: string;
  draftId: string;
  isAdmin: boolean;
  onOpenLesson: (lessonId: string, topicId?: string) => void;
  onChanged: () => void;
}) {
  const [draft, setDraft] = useState<StudioDraftDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadDraft = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchStudioDraft(token, draftId);
      setDraft(data);
    } catch (err) {
      setLoadError(describeStudioError(err, "Could not load the draft."));
    } finally {
      setLoading(false);
    }
  }, [token, draftId]);

  useEffect(() => {
    void loadDraft();
  }, [loadDraft]);

  const runAction = async (action: () => Promise<StudioDraftDetail>, notice: string) => {
    setBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const updated = await action();
      setDraft(updated);
      setActionNotice(notice);
      onChanged();
    } catch (err) {
      setActionError(describeStudioError(err, "The action failed."));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <p className="mt-3 flex items-center gap-2 text-sm text-[#566B60]">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B84E10]" aria-hidden="true" />
        Loading draft…
      </p>
    );
  }
  if (loadError || !draft) {
    return (
      <p role="alert" className="mt-3 text-sm text-[#9E3F0B]">
        {loadError ?? "Draft not found."}
      </p>
    );
  }

  const canEdit = isAdmin ? draft.status === "draft" || draft.status === "in_review" : draft.status === "draft";
  const canSubmit = draft.status === "draft";
  const canDecide = isAdmin && draft.status === "in_review";

  return (
    <div className="mt-4 space-y-4 rounded-[10px] border border-[#B84E10]/40 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-[#0C241B]">{draft.title}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StatusPill
              tone={DRAFT_STATUS_TONES[draft.status] ?? "muted"}
              label={`Draft: ${draft.status.replace("_", " ")}`}
            />
            <LanguageStatusChip language="en" status={draft.en_status} />
            <LanguageStatusChip language="sw" status={draft.sw_status} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit ? (
            <button
              type="button"
              onClick={() => setEditing((prev) => !prev)}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-[7px] border border-[#DCE3DF] bg-white px-2.5 text-xs font-semibold text-[#344A3F] transition-colors hover:border-[#B84E10]"
            >
              <FileEdit className="h-3 w-3" aria-hidden="true" />
              {editing ? "Close editor" : "Edit content"}
            </button>
          ) : null}
          {canSubmit ? (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction(
                  () => submitStudioDraft(token, draft.id),
                  "Draft submitted for admin review."
                )
              }
              className="inline-flex min-h-8 items-center gap-1.5 rounded-[7px] bg-[#B84E10] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#9E3F0B] disabled:opacity-60"
            >
              <Send className="h-3 w-3" aria-hidden="true" />
              Submit for review
            </button>
          ) : null}
        </div>
      </div>

      {actionError ? (
        <p role="alert" className="rounded-[8px] border border-[#F0C29E] bg-[#FFF4EB] px-3 py-2 text-xs text-[#7A3109]">
          {actionError}
        </p>
      ) : null}
      {actionNotice ? (
        <p role="status" className="rounded-[8px] border border-[#C2DACB] bg-[#E8F3EC] px-3 py-2 text-xs text-[#143628]">
          {actionNotice}
        </p>
      ) : null}
      {draft.admin_note ? (
        <p className="rounded-[8px] border border-[#DEC8B7] bg-[#FAF5F0] px-3 py-2 text-xs text-[#7A3109]">
          <strong>Admin note:</strong> {draft.admin_note}
        </p>
      ) : null}

      {draft.published_lesson_id || draft.published_assessment_id ? (
        <div className="rounded-[10px] border border-[#C2DACB] bg-[#E8F3EC] px-3.5 py-3">
          <p className="flex items-center gap-1.5 text-xs font-bold text-[#143628]">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Published content
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {draft.published_lesson_id ? (
              <button
                type="button"
                onClick={() => onOpenLesson(draft.published_lesson_id!)}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-[7px] border border-[#C2DACB] bg-white px-2.5 text-[11px] font-semibold text-[#1B4332] transition-colors hover:border-[#B84E10]"
              >
                <Eye className="h-3 w-3" aria-hidden="true" />
                Open published lesson
              </button>
            ) : null}
            {draft.published_assessment_id ? (
              <span className="rounded-[7px] border border-[#C2DACB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#344A3F]">
                Published assessment ID: {draft.published_assessment_id}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Source inspection */}
      <details className="rounded-[9px] border border-[#E2E8E4] bg-[#F7F9F8] px-3.5 py-2.5">
        <summary className="cursor-pointer text-xs font-semibold text-[#344A3F]">
          Source material &amp; AI generation details (inspection)
        </summary>
        <div className="mt-2 space-y-2 text-xs leading-5 text-[#52645A]">
          <p>
            <strong className="text-[#0C241B]">Source URL:</strong>{" "}
            {draft.source_url ? (
              <a
                href={draft.source_url}
                target="_blank"
                rel="noreferrer noopener"
                className="break-all text-[#B84E10] underline underline-offset-2"
              >
                {draft.source_url}
              </a>
            ) : (
              "— not provided —"
            )}
          </p>
          <p>
            <strong className="text-[#0C241B]">Source material (verbatim):</strong>
          </p>
          <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-[7px] bg-white px-2.5 py-2 text-[11px] text-[#2E4237]">
            {draft.source_material}
          </pre>
          {draft.notes ? (
            <p>
              <strong className="text-[#0C241B]">Educator notes:</strong> {draft.notes}
            </p>
          ) : null}
          {draft.ai_generation_json ? (
            <GenerationSummary json={draft.ai_generation_json} />
          ) : null}
        </div>
      </details>

      {/* Per-language content */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {(["en", "sw"] as const).map((lang) => {
          const content = lang === "en" ? draft.en_content : draft.sw_content;
          const status = lang === "en" ? draft.en_status : draft.sw_status;
          return (
            <div key={lang} className="rounded-[10px] border border-[#E2E8E4] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#0C241B]">{LANG_LABELS[lang]} content</p>
                <StatusPill
                  tone={DRAFT_STATUS_TONES[status] ?? "muted"}
                  label={status}
                />
              </div>
              {content ? (
                <DraftContentPreview content={content} />
              ) : (
                <p className="mt-2 text-xs text-[#566B60]">No {LANG_LABELS[lang]} content on this draft.</p>
              )}
              {editing && canEdit && status !== "approved" && content ? (
                <DraftEditForm
                  token={token}
                  draft={draft}
                  lang={lang}
                  content={content}
                  onSaved={(updated) => {
                    setDraft(updated);
                    setEditing(false);
                    setActionNotice(`${LANG_LABELS[lang]} content saved.`);
                    onChanged();
                  }}
                  onError={(message) => setActionError(message)}
                />
              ) : null}
            </div>
          );
        })}
      </div>

      {/* ADMIN per-language decision — the core interaction */}
      {canDecide ? (
        <DecisionForm
          token={token}
          draft={draft}
          onDecided={(updated) => {
            setDraft(updated);
            onChanged();
          }}
          onError={(message) => setActionError(message)}
        />
      ) : null}
    </div>
  );
}

function GenerationSummary({ json }: { json: Record<string, unknown> }) {
  const provider = typeof json.provider === "string" ? json.provider : null;
  const model = typeof json.model === "string" ? json.model : null;
  const warnings = Array.isArray(json.warnings) ? (json.warnings as string[]) : [];
  const sufficient = json.sufficient_source === true;
  return (
    <div className="rounded-[7px] border border-[#E2E8E4] bg-white px-2.5 py-2">
      <p className="text-[11px] font-semibold text-[#0C241B]">AI generation</p>
      <p className="mt-1 text-[11px] text-[#52645A]">
        Sufficient source: {sufficient ? "yes" : "no"}
        {provider ? ` · Provider: ${provider}` : ""}
        {model ? ` · Model: ${model}` : ""}
      </p>
      {warnings.length > 0 ? (
        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-[#7A3109]">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function DraftContentPreview({ content }: { content: LanguageLessonContentData }) {
  return (
    <div className="mt-2 space-y-2 text-xs">
      <p className="text-[#0C241B]">
        <strong>{content.title}</strong>
      </p>
      <p className="leading-5 text-[#52645A]">
        <strong className="text-[#344A3F]">Objective:</strong> {content.learning_objective}
      </p>
      <details>
        <summary className="cursor-pointer font-medium text-[#344A3F]">
          Lesson body ({content.body_markdown.length} characters)
        </summary>
        <pre className="mt-1.5 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-[7px] bg-[#F7F9F8] px-2.5 py-2 text-[11px] leading-5 text-[#2E4237]">
          {content.body_markdown}
        </pre>
      </details>
      <p className="text-[11px] text-[#52645A]">
        {content.content_blocks.length} interactive block
        {content.content_blocks.length === 1 ? "" : "s"} · {content.assessment_questions.length}{" "}
        assessment questions · source: {content.source_citation}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Edit scalars of one language (blocks pass through unchanged)          */
/* ------------------------------------------------------------------ */

function DraftEditForm({
  token,
  draft,
  lang,
  content,
  onSaved,
  onError,
}: {
  token: string;
  draft: StudioDraftDetail;
  lang: "en" | "sw";
  content: LanguageLessonContentData;
  onSaved: (updated: StudioDraftDetail) => void;
  onError: (message: string) => void;
}) {
  const [form, setForm] = useState({
    title: content.title,
    learning_objective: content.learning_objective,
    body_markdown: content.body_markdown,
    source_url: content.source_url,
    source_citation: content.source_citation,
    reflection_prompt: content.reflection_prompt,
    misconception_claim: content.misconception_check.claim,
    misconception_correction: content.misconception_check.correction,
  });
  const [saving, setSaving] = useState(false);

  const set = (key: keyof typeof form) => (
    event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const save = async () => {
    setSaving(true);
    onError("");
    try {
      const payloadContent: LanguageLessonContentData = {
        ...content,
        title: form.title,
        learning_objective: form.learning_objective,
        body_markdown: form.body_markdown,
        source_url: form.source_url,
        source_citation: form.source_citation,
        reflection_prompt: form.reflection_prompt,
        misconception_check: {
          ...content.misconception_check,
          claim: form.misconception_claim,
          correction: form.misconception_correction,
        },
      };
      const updated = await updateStudioDraft(token, draft.id, {
        [lang === "en" ? "en_content" : "sw_content"]: payloadContent,
      });
      onSaved(updated);
    } catch (err) {
      onError(describeStudioError(err, "Could not save the draft."));
    } finally {
      setSaving(false);
    }
  };

  const fields: { key: keyof typeof form; label: string; multiline?: boolean }[] = [
    { key: "title", label: "Title" },
    { key: "learning_objective", label: "Learning objective" },
    { key: "body_markdown", label: "Body (markdown — rendered through the safe renderer)", multiline: true },
    { key: "source_url", label: "Source URL" },
    { key: "source_citation", label: "Source citation" },
    { key: "reflection_prompt", label: "Reflection prompt" },
    { key: "misconception_claim", label: "Misconception claim" },
    { key: "misconception_correction", label: "Misconception correction", multiline: true },
  ];

  return (
    <div className="mt-3 space-y-2.5 rounded-[9px] border border-[#DEC8B7] bg-[#FAF5F0] p-3">
      <p className="text-[11px] font-semibold text-[#7A3109]">
        Editing {LANG_LABELS[lang]} content. Interactive blocks and assessment questions pass
        through unchanged (they are strictly validated server-side).
      </p>
      {fields.map((field) => (
        <div key={field.key}>
          <label
            htmlFor={`studio-edit-${lang}-${field.key}`}
            className="block text-[11px] font-medium text-[#4A2E1F]"
          >
            {field.label}
          </label>
          {field.multiline ? (
            <textarea
              id={`studio-edit-${lang}-${field.key}`}
              rows={5}
              value={form[field.key]}
              onChange={set(field.key)}
              className="mt-1 w-full rounded-[7px] border border-[#DCE3DF] bg-white px-2.5 py-1.5 text-xs text-[#0C241B] focus:border-[#B84E10] focus:outline-none"
            />
          ) : (
            <input
              id={`studio-edit-${lang}-${field.key}`}
              value={form[field.key]}
              onChange={set(field.key)}
              className="mt-1 min-h-9 w-full rounded-[7px] border border-[#DCE3DF] bg-white px-2.5 text-xs text-[#0C241B] focus:border-[#B84E10] focus:outline-none"
            />
          )}
        </div>
      ))}
      <button
        type="button"
        onClick={() => void save()}
        disabled={saving}
        aria-busy={saving}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[#B84E10] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#9E3F0B] disabled:opacity-60"
      >
        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
        Save {LANG_LABELS[lang]} content
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* ADMIN per-language decision form                                     */
/* ------------------------------------------------------------------ */

const DECISION_OPTIONS: { value: StudioDecision; label: string; icon: typeof CheckCircle2 }[] = [
  { value: "approve", label: "Approve", icon: CheckCircle2 },
  { value: "reject", label: "Reject", icon: XCircle },
  { value: "skip", label: "Skip", icon: ClipboardList },
];

function DecisionForm({
  token,
  draft,
  onDecided,
  onError,
}: {
  token: string;
  draft: StudioDraftDetail;
  onDecided: (updated: StudioDraftDetail) => void;
  onError: (message: string) => void;
}) {
  const [enDecision, setEnDecision] = useState<StudioDecision>("skip");
  const [swDecision, setSwDecision] = useState<StudioDecision>("skip");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (enDecision === "skip" && swDecision === "skip") {
      onError("Choose a decision for at least one language (approve, reject, or skip).");
      return;
    }
    setBusy(true);
    onError("");
    try {
      const updated = await decideStudioDraft(token, draft.id, {
        en_decision: enDecision,
        sw_decision: swDecision,
        note: note.trim(),
      });
      onDecided(updated);
    } catch (err) {
      onError(describeStudioError(err, "The decision could not be recorded."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-[10px] border-2 border-[#B84E10]/50 bg-[#FFF9F4] p-4">
      <p className="text-sm font-bold text-[#3B2418]">Review decision (admin)</p>
      <p className="mt-0.5 text-[11px] leading-5 text-[#9E3F0B]">
        Decide each language separately. Approving materializes the published lesson, the approved
        translation, and (once per draft) the assessment. Already-approved translations are never
        overwritten — the backend refuses with a conflict.
      </p>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {(["en", "sw"] as const).map((lang) => {
          const value = lang === "en" ? enDecision : swDecision;
          const setter = lang === "en" ? setEnDecision : setSwDecision;
          const status = lang === "en" ? draft.en_status : draft.sw_status;
          return (
            <fieldset key={lang} className="rounded-[9px] border border-[#E5D6C8] bg-white p-3">
              <legend className="px-1 text-xs font-bold text-[#3B2418]">
                {LANG_LABELS[lang]} (currently: {status})
              </legend>
              <div className="mt-1.5 space-y-1.5">
                {DECISION_OPTIONS.map(({ value: option, label, icon: Icon }) => (
                  <label
                    key={option}
                    className={`flex min-h-9 cursor-pointer items-center gap-2.5 rounded-[7px] border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      value === option
                        ? "border-[#B84E10] bg-[#FFF4EB] text-[#7A3109]"
                        : "border-[#E2E8E4] bg-white text-[#344A3F] hover:border-[#B84E10]/50"
                    }`}
                  >
                    <input
                      type="radio"
                      name={`decision-${lang}-${draft.id}`}
                      checked={value === option}
                      onChange={() => setter(option)}
                      className="accent-[#B84E10]"
                    />
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          );
        })}
      </div>
      <div className="mt-3">
        <label htmlFor={`decision-note-${draft.id}`} className="block text-xs font-medium text-[#4A2E1F]">
          Note to the educator (optional, recorded on the draft)
        </label>
        <input
          id={`decision-note-${draft.id}`}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="e.g. Kiswahili version needs a simpler analogy in section 2"
          className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B] focus:border-[#B84E10] focus:outline-none"
        />
      </div>
      <button
        type="button"
        onClick={() => void submit()}
        disabled={busy}
        aria-busy={busy}
        className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-[8px] bg-[#B84E10] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
        Record decision
      </button>
    </div>
  );
}

/** Rendered when the studio has no topics available (honest empty state). */
export function LessonStudioUnavailable() {
  return (
    <EmptyDataState
      title="Lesson Studio unavailable"
      description="No curriculum topics exist yet, so drafts cannot be created. An administrator must seed the topic catalogue first."
    />
  );
}
