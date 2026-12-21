import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  AlertTriangle,
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronRight,
  Clock,
  GraduationCap,
  Library,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
} from "lucide-react";
import { ApiError } from "../api/client";
import {
  askAssistant,
  completeLesson,
  fetchAssessment,
  fetchCohortProgress,
  fetchLesson,
  fetchProgress,
  fetchTopicAssessments,
  fetchTopicLessons,
  fetchTopics,
  submitAssessment,
  type AssessmentDetail,
  type AssessmentSubmitResult,
  type AssessmentSummary,
  type AssistantResponse,
  type CohortProgress,
  type LessonDetail,
  type LessonSummary,
  type StudentProgress,
  type Topic,
} from "../api/education";
import { useAuth } from "../auth/AuthContext";
import { EmptyDataState, StatusPill } from "../components/ui";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const ASSESSMENT_KIND_LABELS: Record<string, string> = {
  quiz: "Quiz",
  pre_test: "Pre-test",
  post_test: "Post-test",
};

const SUGGESTED_QUESTIONS = [
  "Why is waste classification not recycling?",
  "How should a water meter anomaly be investigated?",
  "What makes Kenya's electricity grid renewable?",
];

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${value.toFixed(1)}%`;
}

function describeEducationError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 401) {
      return "Your session is invalid or expired. Sign in again to continue.";
    }
    if (err.status === 403) {
      return err.message || "Your role is not authorized for this resource.";
    }
    if (err.status === 404) {
      return err.message || "The requested item was not found or is no longer available.";
    }
    if (err.status === 422) {
      return "The API rejected some of these inputs. Check your values and try again.";
    }
    return err.message || `${fallback} (HTTP ${err.status})`;
  }
  if (err instanceof Error) {
    if (err.name === "AbortError") {
      return "The request took too long and was cancelled. No answer was generated.";
    }
    if (err.message === "Failed to fetch") {
      return "Could not reach the EcoLearn API. Check your connection and try again.";
    }
    return err.message || fallback;
  }
  return fallback;
}

/* ------------------------------------------------------------------ */
/* Generic authenticated resource loader                               */
/* ------------------------------------------------------------------ */

type ResourceState<T> = {
  status: "idle" | "loading" | "ready" | "error";
  data: T | null;
  error: string | null;
};

function useResource<T>(
  key: string | null,
  loader: (() => Promise<T>) | null
): ResourceState<T> & { reload: () => void } {
  const [state, setState] = useState<ResourceState<T>>({
    status: "idle",
    data: null,
    error: null,
  });
  const [reloadKey, setReloadKey] = useState(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  useEffect(() => {
    if (!key || !loaderRef.current) {
      setState({ status: "idle", data: null, error: null });
      return;
    }
    let cancelled = false;
    setState({ status: "loading", data: null, error: null });
    loaderRef
      .current()
      .then((data) => {
        if (!cancelled) setState({ status: "ready", data, error: null });
      })
      .catch((err) => {
        if (cancelled) return;
        setState({
          status: "error",
          data: null,
          error: describeEducationError(err, "Could not load data from the education API."),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [key, reloadKey]);

  const reload = useCallback(() => setReloadKey((value) => value + 1), []);
  return { ...state, reload };
}

/* ------------------------------------------------------------------ */
/* Small presentational helpers                                        */
/* ------------------------------------------------------------------ */

function LoadingBlock({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      className="flex items-center gap-2 rounded-[6px] border border-[#2B624A] bg-[#0C241B] px-3 py-3 text-xs text-[#B7CBC0]"
    >
      <Loader2 className="h-4 w-4 animate-spin text-[#E87A33]" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

function ErrorBlock({
  message,
  onRetry,
  retryLabel = "Retry",
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div
      role="alert"
      className="rounded-[6px] border border-[#E5884A] bg-[#3B2418] px-3 py-2.5 text-xs text-[#FFE3D1]"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E87A33]" aria-hidden="true" />
        <div className="flex-1">
          <p>{message}</p>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="mt-2 inline-flex items-center gap-1.5 rounded-[5px] border border-[#E5884A] bg-[#0C241B] px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-[#143628]"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              {retryLabel}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function SectionHeading({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 text-[#E87A33]" aria-hidden="true">
          {icon}
        </span>
        <div>
          <h3 className="font-display text-lg font-bold text-white">{title}</h3>
          <p className="mt-0.5 text-xs leading-relaxed text-[#B7CBC0]">{description}</p>
        </div>
      </div>
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Safe lightweight markdown renderer (no dangerouslySetInnerHTML)     */
/* ------------------------------------------------------------------ */

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.filter(Boolean).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={`${keyPrefix}-${index}`} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={`${keyPrefix}-${index}`}
          className="rounded bg-black/25 px-1 py-0.5 text-[11px] text-[#FFCAA5]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={`${keyPrefix}-${index}`}>{part}</span>;
  });
}

function LessonBody({ markdown }: { markdown: string }) {
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];
  let paragraph: string[] = [];

  const flushBullets = () => {
    if (bullets.length === 0) return;
    const key = `ul-${blocks.length}`;
    blocks.push(
      <ul key={key} className="my-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[#EADBD0]">
        {bullets.map((item, index) => (
          <li key={`${key}-${index}`}>{renderInline(item, `${key}-${index}`)}</li>
        ))}
      </ul>
    );
    bullets = [];
  };

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    const text = paragraph.join(" ").trim();
    if (text) {
      const key = `p-${blocks.length}`;
      blocks.push(
        <p key={key} className="my-2.5 text-sm leading-relaxed text-[#EADBD0]">
          {renderInline(text, key)}
        </p>
      );
    }
    paragraph = [];
  };

  for (const rawLine of markdown.replace(/\r\n/g, "\n").split("\n")) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      flushBullets();
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushBullets();
      const key = `h-${blocks.length}`;
      blocks.push(
        <h3 key={key} className="mt-4 font-display text-base font-bold text-white">
          {renderInline(heading[2], key)}
        </h3>
      );
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      flushParagraph();
      bullets.push(line.replace(/^[-*]\s+/, ""));
      continue;
    }
    paragraph.push(line);
  }
  flushParagraph();
  flushBullets();

  if (blocks.length === 0) {
    return <p className="text-sm leading-relaxed text-[#EADBD0]">{markdown}</p>;
  }
  return <div>{blocks}</div>;
}

/* ------------------------------------------------------------------ */
/* Lesson reader                                                       */
/* ------------------------------------------------------------------ */

function LessonReader({
  token,
  lessonId,
  completed,
  onCompleted,
}: {
  token: string;
  lessonId: string;
  completed: boolean;
  onCompleted: () => void;
}) {
  const lesson = useResource<LessonDetail>(`${token}:lesson:${lessonId}`, () =>
    fetchLesson(token, lessonId)
  );
  const [submitting, setSubmitting] = useState(false);
  const [completionError, setCompletionError] = useState<string | null>(null);
  const [completionNotice, setCompletionNotice] = useState<string | null>(null);
  const [locallyCompleted, setLocallyCompleted] = useState(false);
  const isCompleted = completed || locallyCompleted;

  const handleComplete = async () => {
    setSubmitting(true);
    setCompletionError(null);
    setCompletionNotice(null);
    try {
      await completeLesson(token, lessonId);
      setLocallyCompleted(true);
      setCompletionNotice("Lesson marked complete for your account.");
      onCompleted();
    } catch (err) {
      setCompletionError(describeEducationError(err, "Could not mark this lesson complete."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-3">
      {lesson.status === "loading" ? <LoadingBlock label="Loading approved lesson…" /> : null}
      {lesson.status === "error" && lesson.error ? (
        <ErrorBlock message={lesson.error} onRetry={lesson.reload} />
      ) : null}
      {lesson.status === "ready" && lesson.data ? (
        <article className="space-y-4">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusPill tone="forest" label="Approved lesson" />
              <StatusPill
                tone="coffee"
                label={`${lesson.data.estimated_minutes} min read`}
              />
              {isCompleted ? <StatusPill tone="forest" label="Completed by you" /> : null}
            </div>
            <h3 className="mt-3 font-display text-xl font-bold text-white">
              {lesson.data.title}
            </h3>
            <p className="mt-1 text-xs text-[#B7CBC0]">
              Source: <span className="text-[#EADBD0]">{lesson.data.source_ref}</span>
            </p>
          </div>

          <div className="rounded-[6px] border border-[#2B624A] bg-[#0C241B] p-4">
            <LessonBody markdown={lesson.data.body_markdown} />
          </div>

          {completionError ? <ErrorBlock message={completionError} /> : null}
          {completionNotice ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-[6px] border border-[#2B624A] bg-[#1B4332] px-3 py-2 text-xs text-white"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#FFCAA5]" aria-hidden="true" />
              <span>{completionNotice}</span>
            </div>
          ) : null}

          <button
            type="button"
            onClick={() => void handleComplete()}
            disabled={isCompleted || submitting}
            aria-busy={submitting}
            className="inline-flex items-center gap-2 rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Saving progress…
              </>
            ) : isCompleted ? (
              <>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Completed
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Mark lesson complete
              </>
            )}
          </button>
          <p className="text-[11px] text-[#9EB9AA]">
            Completion is recorded for your own account only. Lesson completion does not grant
            assessment credit or verified challenge points.
          </p>
        </article>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Assessment quiz                                                     */
/* ------------------------------------------------------------------ */

function QuizPanel({
  token,
  assessmentId,
  onSubmitted,
  onOpenLesson,
}: {
  token: string;
  assessmentId: string;
  onSubmitted: () => void;
  onOpenLesson: (lessonId: string) => void;
}) {
  const assessment = useResource<AssessmentDetail>(
    `${token}:assessment:${assessmentId}`,
    () => fetchAssessment(token, assessmentId)
  );
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [result, setResult] = useState<AssessmentSubmitResult | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!assessment.data || submitting) return;
    setSubmitError(null);
    setValidationError(null);

    const unanswered = assessment.data.questions.filter((question) => !answers[question.id]);
    if (unanswered.length > 0) {
      setValidationError(
        `Answer all ${assessment.data.questions.length} question${
          assessment.data.questions.length === 1 ? "" : "s"
        } before submitting.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const submission = await submitAssessment(token, assessmentId, answers);
      setResult(submission);
      onSubmitted();
    } catch (err) {
      setSubmitError(describeEducationError(err, "Could not submit the assessment."));
    } finally {
      setSubmitting(false);
    }
  };

  const retake = () => {
    setAnswers({});
    setResult(null);
    setSubmitError(null);
    setValidationError(null);
  };

  return (
    <div className="space-y-4">
      {assessment.status === "loading" ? (
        <LoadingBlock label="Loading assessment questions…" />
      ) : null}
      {assessment.status === "error" && assessment.error ? (
        <ErrorBlock message={assessment.error} onRetry={assessment.reload} />
      ) : null}
      {assessment.status === "ready" && assessment.data ? (
        <>
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusPill
                tone="coffee"
                label={ASSESSMENT_KIND_LABELS[assessment.data.assessment_kind] ?? assessment.data.assessment_kind}
              />
              <StatusPill
                tone="muted"
                label={`Pass mark ${assessment.data.pass_threshold_pct}%`}
              />
              <StatusPill
                tone="muted"
                label={`${assessment.data.questions.length} question${
                  assessment.data.questions.length === 1 ? "" : "s"
                }`}
              />
            </div>
            <h3 className="mt-3 font-display text-xl font-bold text-white">
              {assessment.data.title}
            </h3>
            <p className="mt-1 text-xs text-[#B7CBC0]">
              Answers are graded on the server. Answer keys and per-question correctness are never
              sent to the browser.
            </p>
          </div>

          {result ? (
            <div className="space-y-4 rounded-[8px] border border-[#E5884A] bg-[#29170E] p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#F6B384]">
                    Assessment result
                  </p>
                  <p className="mt-1 font-display text-3xl font-bold text-white tabular-nums">
                    {result.score_pct.toFixed(1)}%
                  </p>
                  <p className="mt-1 text-xs text-[#EADBD0]">
                    {result.correct_count} of {result.total_questions} correct · pass mark{" "}
                    {result.pass_threshold_pct}% · submitted {formatDateTime(result.submitted_at)}
                  </p>
                </div>
                {result.passed ? (
                  <StatusPill tone="forest" label="Passed" />
                ) : (
                  <StatusPill tone="burnt" label="Below pass mark" />
                )}
              </div>

              <div className="h-2 w-full overflow-hidden rounded bg-[#0C241B]">
                <div
                  className={`h-full rounded ${result.passed ? "bg-[#3E8E6E]" : "bg-[#E87A33]"}`}
                  style={{ width: `${Math.min(100, Math.max(0, result.score_pct))}%` }}
                />
              </div>

              {result.recommended_lessons.length > 0 ? (
                <div className="rounded-[6px] border border-[#6B4531] bg-[#3B2418] p-3">
                  <p className="text-xs font-semibold text-white">
                    Recommended learning pathway
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#EADBD0]">
                    Added to your pathway because this attempt scored below the pass mark.
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {result.recommended_lessons.map((lesson) => (
                      <li key={lesson.id}>
                        <button
                          type="button"
                          onClick={() => onOpenLesson(lesson.id)}
                          className="flex w-full items-center justify-between gap-2 rounded-[5px] border border-[#6B4531] bg-[#0C241B] px-3 py-2 text-left text-xs font-semibold text-white transition-colors hover:border-[#E87A33]"
                        >
                          <span className="flex items-center gap-2">
                            <BookOpen className="h-3.5 w-3.5 text-[#E87A33]" aria-hidden="true" />
                            {lesson.title}
                          </span>
                          <ChevronRight className="h-3.5 w-3.5 text-[#B7CBC0]" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : result.passed ? (
                <p className="text-xs text-[#B7CBC0]">
                  No remediation lessons were added for this attempt.
                </p>
              ) : (
                <p className="text-xs text-[#B7CBC0]">
                  No approved remediation lesson is configured for this topic yet.
                </p>
              )}

              <button
                type="button"
                onClick={retake}
                className="inline-flex items-center gap-2 rounded-[6px] border border-[#2B624A] bg-[#0C241B] px-4 py-2 text-sm font-semibold text-white transition-colors hover:border-[#E87A33]"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Retake assessment
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {assessment.data.questions.length === 0 ? (
                <EmptyDataState
                  title="This assessment has no questions yet"
                  description="The API returned an active assessment with zero questions. Submission is blocked until an administrator adds questions."
                />
              ) : (
                assessment.data.questions.map((question, index) => (
                  <fieldset
                    key={question.id}
                    className="rounded-[6px] border border-[#2B624A] bg-[#0C241B] p-4"
                  >
                    <legend className="px-1 text-sm font-semibold text-white">
                      {index + 1}. {question.prompt}
                    </legend>
                    <div className="mt-3 space-y-2">
                      {question.options.map((option) => {
                        const selected = answers[question.id] === option.id;
                        return (
                          <label
                            key={option.id}
                            className={`flex cursor-pointer items-start gap-2.5 rounded-[5px] border px-3 py-2 text-sm transition-colors ${
                              selected
                                ? "border-[#E5884A] bg-[#3B2418] text-white"
                                : "border-[#2B624A] bg-[#143628] text-[#EADBD0] hover:border-[#E5884A]"
                            }`}
                          >
                            <input
                              type="radio"
                              name={`question-${question.id}`}
                              value={option.id}
                              checked={selected}
                              onChange={() =>
                                setAnswers((previous) => ({
                                  ...previous,
                                  [question.id]: option.id,
                                }))
                              }
                              className="mt-0.5 accent-[#E87A33]"
                            />
                            <span>{option.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                ))
              )}

              {validationError ? <ErrorBlock message={validationError} /> : null}
              {submitError ? <ErrorBlock message={submitError} /> : null}

              <button
                type="submit"
                disabled={submitting || assessment.data.questions.length === 0}
                aria-busy={submitting}
                className="inline-flex items-center gap-2 rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Grading on server…
                  </>
                ) : (
                  <>
                    <Target className="h-4 w-4" aria-hidden="true" />
                    Submit assessment
                  </>
                )}
              </button>
            </form>
          )}
        </>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Progress panel                                                      */
/* ------------------------------------------------------------------ */

function ProgressPanel({
  progress,
  selectedTopic,
  topicLessons,
  completedSet,
  onReload,
  onOpenLesson,
}: {
  progress: ResourceState<StudentProgress> & { reload: () => void };
  selectedTopic: Topic | null;
  topicLessons: LessonSummary[];
  completedSet: Set<string>;
  onReload: () => void;
  onOpenLesson: (lessonId: string, topicId?: string) => void;
}) {
  const data = progress.data;
  const topicCompleted = selectedTopic
    ? topicLessons.filter((lesson) => completedSet.has(lesson.id)).length
    : 0;

  return (
    <section className="space-y-4 rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
      <SectionHeading
        icon={<GraduationCap className="h-4 w-4" />}
        title="Your learning progress"
        description="From GET /api/education/progress. Always scoped to your own account."
        action={
          <button
            type="button"
            onClick={onReload}
            className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-1.5 text-xs font-semibold text-[#EADBD0] transition-colors hover:border-[#E87A33] hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
        }
      />

      {progress.status === "loading" ? <LoadingBlock label="Loading your progress…" /> : null}
      {progress.status === "error" && progress.error ? (
        <ErrorBlock message={progress.error} onRetry={progress.reload} />
      ) : null}

      {progress.status === "ready" && data ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-[6px] border border-[#2B624A] bg-[#0C241B] p-3">
              <p className="text-[11px] uppercase tracking-wide text-[#B7CBC0]">Completed lessons</p>
              <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                {data.completed_lessons}
              </p>
            </div>
            <div className="rounded-[6px] border border-[#2B624A] bg-[#0C241B] p-3">
              <p className="text-[11px] uppercase tracking-wide text-[#B7CBC0]">Quiz attempts</p>
              <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                {data.attempts.length}
              </p>
            </div>
            <div className="rounded-[6px] border border-[#2B624A] bg-[#0C241B] p-3">
              <p className="text-[11px] uppercase tracking-wide text-[#B7CBC0]">Open pathway items</p>
              <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                {data.recommended_pathway.length}
              </p>
            </div>
          </div>

          {selectedTopic && topicLessons.length > 0 ? (
            <div className="rounded-[6px] border border-[#2B624A] bg-[#0C241B] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-white">
                  {selectedTopic.title} progress
                </span>
                <span className="tabular-nums text-[#B7CBC0]">
                  {topicCompleted} / {topicLessons.length} approved lessons complete
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded bg-[#143628]">
                <div
                  className="h-full rounded bg-[#3E8E6E]"
                  style={{
                    width: `${Math.round((topicCompleted / topicLessons.length) * 100)}%`,
                  }}
                />
              </div>
            </div>
          ) : null}

          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#EADBD0]">
              Recent attempts
            </p>
            {data.attempts.length === 0 ? (
              <p className="mt-2 rounded-[6px] border border-dashed border-[#6B4531] bg-[#29170E]/70 px-3 py-3 text-xs text-[#EADBD0]">
                No quiz attempts yet. Complete an assessment above to see your score history here.
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-[#2B624A]/75 rounded-[6px] border border-[#2B624A] bg-[#0C241B]">
                {data.attempts.map((attempt) => (
                  <li
                    key={attempt.id}
                    className="flex flex-wrap items-start justify-between gap-2 px-3 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-white">
                        {attempt.assessment_title ?? "Assessment"}
                      </p>
                      <p className="mt-0.5 text-[#B7CBC0]">
                        {formatDateTime(attempt.submitted_at)} · {attempt.correct_count}/
                        {attempt.total_questions} correct
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-white tabular-nums">
                        {attempt.score_pct.toFixed(1)}%
                      </span>
                      {attempt.passed ? (
                        <StatusPill tone="forest" label="Passed" />
                      ) : (
                        <StatusPill tone="burnt" label="Not passed" />
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#EADBD0]">
              Recommended learning pathway
            </p>
            {data.recommended_pathway.length === 0 ? (
              <p className="mt-2 rounded-[6px] border border-dashed border-[#6B4531] bg-[#29170E]/70 px-3 py-3 text-xs text-[#EADBD0]">
                No open recommendations. Recommendations appear when an assessment attempt scores
                below its pass mark.
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {data.recommended_pathway.map((item) => (
                  <li
                    key={`${item.lesson_id}-${item.reason_code}`}
                    className="rounded-[6px] border border-[#6B4531] bg-[#3B2418] p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-white">
                          {item.lesson_title ?? "Recommended lesson"}
                        </p>
                        <p className="mt-1 text-[#EADBD0]">{item.reason_text}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenLesson(item.lesson_id, item.topic_id)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-[5px] border border-[#E5884A] bg-[#0C241B] px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#143628]"
                      >
                        <BookOpen className="h-3 w-3" aria-hidden="true" />
                        Open lesson
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Educator cohort analytics                                           */
/* ------------------------------------------------------------------ */

function CohortPanel({
  cohort,
  onReload,
}: {
  cohort: ResourceState<CohortProgress> & { reload: () => void };
  onReload: () => void;
}) {
  const data = cohort.data;

  return (
    <section className="space-y-4 rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
      <SectionHeading
        icon={<Users className="h-4 w-4" />}
        title="Educator cohort overview"
        description="From GET /api/education/cohort-progress. Restricted to educators and administrators."
        action={
          <button
            type="button"
            onClick={onReload}
            className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-1.5 text-xs font-semibold text-[#EADBD0] transition-colors hover:border-[#E87A33] hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
        }
      />

      {cohort.status === "loading" ? <LoadingBlock label="Loading cohort analytics…" /> : null}
      {cohort.status === "error" && cohort.error ? (
        <ErrorBlock message={cohort.error} onRetry={cohort.reload} />
      ) : null}

      {cohort.status === "ready" && data ? (
        !data.institution_scoped || data.status === "no_institution_scope" ? (
          <div
            role="status"
            className="rounded-[6px] border border-[#E5884A] bg-[#3B2418] px-3 py-3 text-xs text-[#FFE3D1]"
          >
            <p className="font-semibold text-white">Institution scope required</p>
            <p className="mt-1">
              Your account is not attached to an institution. Cohort metrics are never aggregated
              across institutions, so no cohort data is shown here.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusPill tone="forest" label="Institution-scoped" />
              <StatusPill
                tone={data.status === "ok" ? "coffee" : "muted"}
                label={data.status === "ok" ? "Attempts recorded" : "No attempts yet"}
              />
            </div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-[6px] border border-[#2B624A] bg-[#0C241B] p-3">
                <p className="text-[11px] uppercase tracking-wide text-[#B7CBC0]">Attempts</p>
                <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                  {data.total_attempts}
                </p>
              </div>
              <div className="rounded-[6px] border border-[#2B624A] bg-[#0C241B] p-3">
                <p className="text-[11px] uppercase tracking-wide text-[#B7CBC0]">Learners</p>
                <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                  {data.learners_assessed}
                </p>
              </div>
              <div className="rounded-[6px] border border-[#2B624A] bg-[#0C241B] p-3">
                <p className="text-[11px] uppercase tracking-wide text-[#B7CBC0]">Average score</p>
                <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                  {formatPercent(data.average_score_pct)}
                </p>
              </div>
              <div className="rounded-[6px] border border-[#2B624A] bg-[#0C241B] p-3">
                <p className="text-[11px] uppercase tracking-wide text-[#B7CBC0]">Pass rate</p>
                <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                  {formatPercent(data.pass_rate_pct)}
                </p>
              </div>
            </div>
            {data.status !== "ok" ? (
              <p className="text-xs text-[#B7CBC0]">
                No assessment attempts exist for your institution yet. Metrics stay empty rather
                than showing fabricated zeros.
              </p>
            ) : (
              <p className="text-xs text-[#B7CBC0]">
                Aggregates include only accounts attached to your institution. Other institutions'
                data is excluded by the backend.
              </p>
            )}
          </div>
        )
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Grounded learning assistant                                         */
/* ------------------------------------------------------------------ */

type AssistantTurn = {
  id: string;
  question: string;
  status: "pending" | "done" | "error";
  slow?: boolean;
  response?: AssistantResponse;
  error?: string;
};

function assistantModeLabel(mode: string): string {
  if (mode === "grounded_llm") return "Grounded AI answer";
  if (mode === "extractive_fallback") return "Extractive fallback";
  if (mode === "declined_no_approved_source") return "Declined — no approved source";
  return mode;
}

function AssistantPanel({
  token,
  onOpenLesson,
}: {
  token: string;
  onOpenLesson: (lessonId: string) => void;
}) {
  const [turns, setTurns] = useState<AssistantTurn[]>([]);
  const [input, setInput] = useState("");
  const [asking, setAsking] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const askingRef = useRef(false);
  const turnCounter = useRef(0);

  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
    };
  }, []);

  const ask = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (question.length < 3) {
      setValidationError("Ask a question with at least 3 characters.");
      return;
    }
    if (question.length > 600) {
      setValidationError("Questions are limited to 600 characters.");
      return;
    }
    if (askingRef.current) return;

    askingRef.current = true;
    setValidationError(null);
    setInput("");
    turnCounter.current += 1;
    const turnId = `assistant-turn-${turnCounter.current}`;
    setTurns((previous) => [
      ...previous,
      { id: turnId, question, status: "pending", slow: false },
    ]);
    setAsking(true);

    const controller = new AbortController();
    controllerRef.current = controller;

    const slowTimer = window.setTimeout(() => {
      setTurns((previous) =>
        previous.map((turn) => (turn.id === turnId ? { ...turn, slow: true } : turn))
      );
    }, 8000);
    const abortTimer = window.setTimeout(() => controller.abort(), 100000);

    try {
      const response = await askAssistant(token, question, controller.signal);
      setTurns((previous) =>
        previous.map((turn) =>
          turn.id === turnId ? { ...turn, status: "done", response } : turn
        )
      );
    } catch (err) {
      const message = describeEducationError(err, "The learning assistant could not answer.");
      setTurns((previous) =>
        previous.map((turn) =>
          turn.id === turnId ? { ...turn, status: "error", error: message } : turn
        )
      );
    } finally {
      window.clearTimeout(slowTimer);
      window.clearTimeout(abortTimer);
      if (controllerRef.current === controller) controllerRef.current = null;
      askingRef.current = false;
      setAsking(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void ask(input);
  };

  return (
    <section className="space-y-4 rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
      <SectionHeading
        icon={<Bot className="h-4 w-4" />}
        title="Grounded learning assistant"
        description="Retrieves approved lessons first, then routes through the backend AI Gateway (Gemini, Groq, OpenRouter, NVIDIA). Unverified citations are stripped automatically."
        action={<StatusPill tone="coffee" label="Backend AI Gateway only" />}
      />

      <div className="rounded-[6px] border border-[#6B4531] bg-[#29170E] px-3 py-2.5 text-[11px] leading-relaxed text-[#EADBD0]">
        <strong className="text-white">Grounding rules:</strong> answers are restricted to
        retrieved approved lessons. If no provider is configured or every provider fails, the
        backend returns a deterministic extractive fallback. Provider API keys stay on the server
        and are never exposed to the browser.
      </div>

      {turns.length === 0 ? (
        <div className="space-y-3">
          <div className="flex items-start gap-2 rounded-[6px] border border-dashed border-[#6B4531] bg-[#29170E]/70 px-4 py-4 text-xs text-[#EADBD0]">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#E87A33]" aria-hidden="true" />
            <div>
              <p className="font-semibold text-white">Start with an approved-curriculum question</p>
              <p className="mt-1">
                The assistant will only answer from approved EcoLearn lessons and will decline
                topics with no approved source.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {SUGGESTED_QUESTIONS.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => void ask(suggestion)}
                disabled={asking}
                className="rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-1.5 text-left text-xs text-[#EADBD0] transition-colors hover:border-[#E87A33] hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <ol className="space-y-4">
          {turns.map((turn) => (
            <li key={turn.id} className="space-y-2">
              <div className="flex justify-end">
                <p className="max-w-[90%] rounded-[8px] border border-[#2B624A] bg-[#0C241B] px-3 py-2 text-sm text-white">
                  {turn.question}
                </p>
              </div>

              {turn.status === "pending" ? (
                <div
                  role="status"
                  aria-busy="true"
                  className="rounded-[8px] border border-[#E5884A] bg-[#3B2418] px-4 py-3 text-xs text-[#FFE3D1]"
                >
                  <div className="flex items-center gap-2 font-semibold text-white">
                    <Loader2 className="h-4 w-4 animate-spin text-[#E87A33]" aria-hidden="true" />
                    <span>Searching approved lessons and consulting configured AI providers…</span>
                  </div>
                  {turn.slow ? (
                    <p className="mt-2 text-[#FFE3D1]">
                      Still working. Slow provider responses can take up to the backend timeout;
                      the server may fall back to an extractive answer. No answer is shown until the
                      server responds.
                    </p>
                  ) : (
                    <p className="mt-1.5 text-[#EADBD0]">
                      Grounding and citation checks run on the server before any answer is returned.
                    </p>
                  )}
                </div>
              ) : null}

              {turn.status === "error" ? (
                <div className="space-y-2">
                  <ErrorBlock message={turn.error ?? "The assistant request failed."} />
                  <button
                    type="button"
                    onClick={() => void ask(turn.question)}
                    disabled={asking}
                    className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#E5884A] bg-[#0C241B] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#143628] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    Retry question
                  </button>
                </div>
              ) : null}

              {turn.status === "done" && turn.response ? (
                <div className="space-y-3 rounded-[8px] border border-[#2B624A] bg-[#0C241B] p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusPill
                      tone={
                        turn.response.mode === "grounded_llm"
                          ? "forest"
                          : turn.response.mode === "extractive_fallback"
                            ? "coffee"
                            : "burnt"
                      }
                      label={assistantModeLabel(turn.response.mode)}
                    />
                    <StatusPill
                      tone={turn.response.grounded ? "forest" : "burnt"}
                      label={turn.response.grounded ? "Grounded" : "Not grounded"}
                    />
                    {turn.response.provider ? (
                      <span className="text-[11px] text-[#B7CBC0]">
                        Provider: <strong className="text-white">{turn.response.provider}</strong>
                        {turn.response.model ? (
                          <>
                            {" "}
                            · Model: <strong className="text-white">{turn.response.model}</strong>
                          </>
                        ) : null}
                      </span>
                    ) : (
                      <span className="text-[11px] text-[#B7CBC0]">
                        No external AI provider used
                      </span>
                    )}
                  </div>

                  <p className="whitespace-pre-wrap leading-relaxed text-[#EADBD0]">
                    {turn.response.answer}
                  </p>

                  {turn.response.warnings && turn.response.warnings.length > 0 ? (
                    <ul className="list-disc space-y-1 rounded-[5px] border border-[#6B4531] bg-[#29170E] px-4 py-2 pl-7 text-[11px] text-[#FFE3D1]">
                      {turn.response.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  ) : null}

                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#B7CBC0]">
                      Citations
                    </p>
                    {turn.response.citations.length === 0 ? (
                      <p className="mt-1 text-[11px] text-[#9EB9AA]">
                        No citations were returned for this response.
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-1.5">
                        {turn.response.citations.map((citation) => (
                          <li key={citation.lesson_id}>
                            <button
                              type="button"
                              onClick={() => onOpenLesson(citation.lesson_id)}
                              className="flex w-full items-start justify-between gap-2 rounded-[5px] border border-[#2B624A] bg-[#143628] px-3 py-2 text-left text-xs transition-colors hover:border-[#E87A33]"
                            >
                              <span>
                                <span className="flex items-center gap-1.5 font-semibold text-white">
                                  <BookOpen
                                    className="h-3.5 w-3.5 shrink-0 text-[#E87A33]"
                                    aria-hidden="true"
                                  />
                                  {citation.title}
                                </span>
                                <span className="mt-0.5 block text-[11px] text-[#B7CBC0]">
                                  {citation.source_ref}
                                </span>
                              </span>
                              <ChevronRight
                                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B7CBC0]"
                                aria-hidden="true"
                              />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-2">
        <label htmlFor="education-assistant-question" className="sr-only">
          Ask the grounded learning assistant
        </label>
        <textarea
          id="education-assistant-question"
          rows={2}
          maxLength={600}
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            if (validationError) setValidationError(null);
          }}
          disabled={asking}
          placeholder="Ask about climate, waste, renewable energy, water, or biodiversity…"
          className="w-full rounded-[6px] border border-[#2B624A] bg-[#0C241B] px-3 py-2.5 text-sm text-white placeholder:text-[#7E9C8C] focus:border-[#E87A33] focus:outline-none disabled:opacity-60"
        />
        {validationError ? <ErrorBlock message={validationError} /> : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-[#9EB9AA] tabular-nums">
            {input.trim().length} / 600 characters
          </span>
          <button
            type="submit"
            disabled={asking || input.trim().length < 3}
            aria-busy={asking}
            className="inline-flex items-center gap-2 rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {asking ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Processing…
              </>
            ) : (
              <>
                <Send className="h-4 w-4" aria-hidden="true" />
                Ask assistant
              </>
            )}
          </button>
        </div>
      </form>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Main feature component                                              */
/* ------------------------------------------------------------------ */

export function EducationExperience() {
  const { user } = useAuth();
  const token = user?.token ?? null;
  const canViewCohort = user?.role === "educator" || user?.role === "admin";

  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [selectedAssessmentId, setSelectedAssessmentId] = useState<string | null>(null);

  const topics = useResource<Topic[]>(token ? `${token}:topics` : null, () =>
    fetchTopics(token as string)
  );
  const topicLessons = useResource<LessonSummary[]>(
    token && selectedTopicId ? `${token}:lessons:${selectedTopicId}` : null,
    () => fetchTopicLessons(token as string, selectedTopicId as string)
  );
  const topicAssessments = useResource<AssessmentSummary[]>(
    token && selectedTopicId ? `${token}:assessments:${selectedTopicId}` : null,
    () => fetchTopicAssessments(token as string, selectedTopicId as string)
  );
  const progress = useResource<StudentProgress>(token ? `${token}:progress` : null, () =>
    fetchProgress(token as string)
  );
  const cohort = useResource<CohortProgress>(
    token && canViewCohort ? `${token}:cohort` : null,
    () => fetchCohortProgress(token as string)
  );

  const selectedTopic = useMemo(
    () => topics.data?.find((topic) => topic.id === selectedTopicId) ?? null,
    [topics.data, selectedTopicId]
  );

  const completedSet = useMemo(
    () => new Set(progress.data?.completed_lesson_ids ?? []),
    [progress.data]
  );

  // Auto-select the first approved lesson/assessment when a topic loads.
  // Guard against stale cached data from the previously selected topic.
  useEffect(() => {
    if (topicLessons.status !== "ready" || !topicLessons.data) return;
    if (!selectedTopicId || selectedLessonId) return;
    const belongsToTopic = topicLessons.data.filter(
      (lesson) => lesson.topic_id === selectedTopicId
    );
    if (belongsToTopic.length > 0) {
      setSelectedLessonId(belongsToTopic[0].id);
    }
  }, [topicLessons.status, topicLessons.data, selectedTopicId, selectedLessonId]);

  useEffect(() => {
    if (topicAssessments.status !== "ready" || !topicAssessments.data) return;
    if (!selectedTopicId || selectedAssessmentId) return;
    const belongsToTopic = topicAssessments.data.filter(
      (assessment) => assessment.topic_id === selectedTopicId
    );
    if (belongsToTopic.length > 0) {
      setSelectedAssessmentId(belongsToTopic[0].id);
    }
  }, [
    topicAssessments.status,
    topicAssessments.data,
    selectedTopicId,
    selectedAssessmentId,
  ]);

  // Default to the first topic that actually has approved content so learners
  // land on something they can study immediately.
  useEffect(() => {
    if (topics.status !== "ready" || !topics.data) return;
    if (selectedTopicId) return;
    if (topics.data.length > 0) {
      const withContent = topics.data.find(
        (topic) => topic.lesson_count > 0 || topic.assessment_count > 0
      );
      setSelectedTopicId((withContent ?? topics.data[0]).id);
    }
  }, [topics.status, topics.data, selectedTopicId]);

  const selectTopic = (topicId: string) => {
    setSelectedTopicId(topicId);
    setSelectedLessonId(null);
    setSelectedAssessmentId(null);
  };

  const openLesson = (lessonId: string, topicId?: string) => {
    if (topicId) {
      if (topicId !== selectedTopicId) {
        setSelectedTopicId(topicId);
        setSelectedAssessmentId(null);
      }
      setSelectedLessonId(lessonId);
      return;
    }
    if (topicLessons.data?.some((lesson) => lesson.id === lessonId)) {
      setSelectedLessonId(lessonId);
      return;
    }
    setSelectedLessonId(lessonId);
    if (!token) return;
    // Cited/recommended lessons may belong to another topic: resolve its topic
    // so the sidebar and workspace stay consistent.
    void fetchLesson(token, lessonId)
      .then((detail) => {
        if (detail.topic_id !== selectedTopicId) {
          setSelectedTopicId(detail.topic_id);
          setSelectedAssessmentId(null);
        }
      })
      .catch(() => {
        // The lesson reader renders the authoritative error state.
      });
  };

  if (!user || !token) {
    return (
      <div className="space-y-4">
        <div className="border-b border-[#2B624A] pb-4">
          <h2 className="font-display text-2xl font-bold text-white">
            Sustainability education and assistant
          </h2>
          <p className="mt-1 text-sm text-[#B7CBC0]">
            Approved lessons, server-graded assessments, personal progress, and grounded AI
            explanations require an authenticated EcoLearn API session.
          </p>
        </div>
        <div
          role="status"
          className="rounded-[8px] border border-[#E5884A] bg-[#3B2418] p-5 text-sm text-[#FFE3D1]"
        >
          <p className="font-semibold text-white">Live authenticated session required</p>
          <p className="mt-2">
            {user?.previewOnly
              ? "Preview mode has no real access token, so education APIs cannot be called. Sign in with a real account to browse approved lessons, take assessments, track progress, and use the grounded assistant."
              : "Your session is missing an access token. Sign in again to use the education module."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B624A] pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            Sustainability education and assistant
          </h2>
          <p className="mt-1 text-sm text-[#B7CBC0]">
            Approved cited lessons, server-graded quizzes, personal progress, and grounded AI
            explanations from the EcoLearn backend.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusPill tone="forest" label="Answer keys stripped server-side" />
          <StatusPill tone="coffee" label="AI Gateway via backend" />
        </div>
      </header>

      {/* 1. Topic catalogue */}
      <section className="space-y-4">
        <SectionHeading
          icon={<Library className="h-4 w-4" />}
          title="Topic catalogue"
          description="From GET /api/education/topics. Counts include approved lessons and active assessments only."
          action={
            <button
              type="button"
              onClick={topics.reload}
              className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-1.5 text-xs font-semibold text-[#EADBD0] transition-colors hover:border-[#E87A33] hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </button>
          }
        />

        {topics.status === "loading" ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <div
                key={index}
                className="h-36 animate-pulse rounded-[8px] border border-[#2B624A] bg-[#143628]"
              />
            ))}
          </div>
        ) : null}

        {topics.status === "error" && topics.error ? (
          <ErrorBlock message={topics.error} onRetry={topics.reload} />
        ) : null}

        {topics.status === "ready" && topics.data ? (
          topics.data.length === 0 ? (
            <EmptyDataState
              title="No topics available yet"
              description="The education API returned no topics. An administrator must seed or create the curriculum before learners can browse lessons."
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {topics.data.map((topic) => {
                const active = topic.id === selectedTopicId;
                return (
                  <button
                    key={topic.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectTopic(topic.id)}
                    className={`group flex flex-col rounded-[8px] border p-4 text-left transition-colors ${
                      active
                        ? "border-[#E5884A] bg-gradient-to-br from-[#B84E10] to-[#9E3F0B] text-white"
                        : "border-[#2B624A] bg-[#143628] text-white hover:border-[#E87A33]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="flex items-center gap-2 font-display text-base font-bold text-white">
                        <BookOpen
                          className={`h-4 w-4 shrink-0 ${
                            active ? "text-[#FFE3D1]" : "text-[#E87A33]"
                          }`}
                          aria-hidden="true"
                        />
                        {topic.title}
                      </span>
                      {active ? <StatusPill tone="coffee" label="Selected" /> : null}
                    </div>
                    <p
                      className={`mt-1.5 flex-1 text-xs leading-relaxed ${
                        active ? "text-[#FFF0E5]" : "text-[#B7CBC0]"
                      }`}
                    >
                      {topic.description}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      {topic.sdg_tags.map((tag) => (
                        <span
                          key={tag}
                          className={`rounded-[4px] border px-2 py-0.5 text-[10px] font-semibold ${
                            active
                              ? "border-white/35 bg-black/20 text-[#FFE3D1]"
                              : "border-[#6B4531] bg-[#3B2418] text-[#F6B384]"
                          }`}
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                    <div
                      className={`mt-3 flex flex-wrap items-center gap-3 border-t pt-2.5 text-[11px] ${
                        active
                          ? "border-white/25 text-[#FFE3D1]"
                          : "border-[#2B624A] text-[#B7CBC0]"
                      }`}
                    >
                      <span className="inline-flex items-center gap-1">
                        <BookOpen className="h-3 w-3" aria-hidden="true" />
                        {topic.lesson_count} approved lesson
                        {topic.lesson_count === 1 ? "" : "s"}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Target className="h-3 w-3" aria-hidden="true" />
                        {topic.assessment_count} active assessment
                        {topic.assessment_count === 1 ? "" : "s"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )
        ) : null}
      </section>

      {/* 2. Learning workspace for selected topic */}
      {selectedTopic ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2B624A] pb-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[#F6B384]">
                Learning workspace
              </p>
              <h3 className="font-display text-xl font-bold text-white">
                {selectedTopic.title}
              </h3>
            </div>
            <StatusPill
              tone="muted"
              label={`${selectedTopic.lesson_count} lessons · ${selectedTopic.assessment_count} assessments`}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
            {/* Sidebar: lessons + assessments */}
            <div className="space-y-5 lg:col-span-5">
              <div className="overflow-hidden rounded-[8px] border border-[#2B624A] bg-[#143628]">
                <div className="flex items-center gap-2 border-b border-[#2B624A] px-4 py-3 text-sm font-semibold text-white">
                  <BookOpen className="h-4 w-4 text-[#E87A33]" aria-hidden="true" />
                  <span>Approved lessons</span>
                </div>
                <div className="p-3">
                  {topicLessons.status === "loading" ? (
                    <LoadingBlock label="Loading approved lessons…" />
                  ) : null}
                  {topicLessons.status === "error" && topicLessons.error ? (
                    <ErrorBlock message={topicLessons.error} onRetry={topicLessons.reload} />
                  ) : null}
                  {topicLessons.status === "ready" && topicLessons.data ? (
                    topicLessons.data.length === 0 ? (
                      <p className="rounded-[6px] border border-dashed border-[#6B4531] bg-[#29170E]/70 px-3 py-4 text-xs text-[#EADBD0]">
                        No approved lessons for this topic yet. Unapproved drafts are never shown to
                        learners.
                      </p>
                    ) : (
                      <ul className="space-y-1.5">
                        {topicLessons.data.map((lesson) => {
                          const active = lesson.id === selectedLessonId;
                          const done = completedSet.has(lesson.id);
                          return (
                            <li key={lesson.id}>
                              <button
                                type="button"
                                aria-pressed={active}
                                onClick={() => setSelectedLessonId(lesson.id)}
                                className={`flex w-full items-start justify-between gap-2 rounded-[6px] border px-3 py-2.5 text-left text-xs transition-colors ${
                                  active
                                    ? "border-[#E5884A] bg-[#3B2418]"
                                    : "border-[#2B624A] bg-[#0C241B] hover:border-[#E87A33]"
                                }`}
                              >
                                <span>
                                  <span className="block font-semibold text-white">
                                    {lesson.title}
                                  </span>
                                  <span className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#B7CBC0]">
                                    <span className="inline-flex items-center gap-1">
                                      <Clock className="h-3 w-3" aria-hidden="true" />
                                      {lesson.estimated_minutes} min
                                    </span>
                                    {done ? (
                                      <span className="inline-flex items-center gap-1 text-[#9FE0BF]">
                                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                        Completed
                                      </span>
                                    ) : null}
                                  </span>
                                </span>
                                <ChevronRight
                                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B7CBC0]"
                                  aria-hidden="true"
                                />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )
                  ) : null}
                </div>
              </div>

              <div className="overflow-hidden rounded-[8px] border border-[#2B624A] bg-[#143628]">
                <div className="flex items-center gap-2 border-b border-[#2B624A] px-4 py-3 text-sm font-semibold text-white">
                  <Target className="h-4 w-4 text-[#E87A33]" aria-hidden="true" />
                  <span>Active assessments</span>
                </div>
                <div className="p-3">
                  {topicAssessments.status === "loading" ? (
                    <LoadingBlock label="Loading active assessments…" />
                  ) : null}
                  {topicAssessments.status === "error" && topicAssessments.error ? (
                    <ErrorBlock
                      message={topicAssessments.error}
                      onRetry={topicAssessments.reload}
                    />
                  ) : null}
                  {topicAssessments.status === "ready" && topicAssessments.data ? (
                    topicAssessments.data.length === 0 ? (
                      <p className="rounded-[6px] border border-dashed border-[#6B4531] bg-[#29170E]/70 px-3 py-4 text-xs text-[#EADBD0]">
                        No active assessments for this topic yet. Inactive assessments are never
                        listed.
                      </p>
                    ) : (
                      <ul className="space-y-1.5">
                        {topicAssessments.data.map((assessment) => {
                          const active = assessment.id === selectedAssessmentId;
                          return (
                            <li key={assessment.id}>
                              <button
                                type="button"
                                aria-pressed={active}
                                onClick={() => setSelectedAssessmentId(assessment.id)}
                                className={`flex w-full items-start justify-between gap-2 rounded-[6px] border px-3 py-2.5 text-left text-xs transition-colors ${
                                  active
                                    ? "border-[#E5884A] bg-[#3B2418]"
                                    : "border-[#2B624A] bg-[#0C241B] hover:border-[#E87A33]"
                                }`}
                              >
                                <span>
                                  <span className="block font-semibold text-white">
                                    {assessment.title}
                                  </span>
                                  <span className="mt-1 block text-[11px] text-[#B7CBC0]">
                                    {ASSESSMENT_KIND_LABELS[assessment.assessment_kind] ??
                                      assessment.assessment_kind}{" "}
                                    · {assessment.question_count} question
                                    {assessment.question_count === 1 ? "" : "s"} · pass{" "}
                                    {assessment.pass_threshold_pct}%
                                  </span>
                                </span>
                                <ChevronRight
                                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B7CBC0]"
                                  aria-hidden="true"
                                />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )
                  ) : null}
                </div>
              </div>
            </div>

            {/* Main content: lesson reader + quiz */}
            <div className="space-y-5 lg:col-span-7">
              <div className="rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
                <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
                  <BookOpen className="h-4 w-4 text-[#E87A33]" aria-hidden="true" />
                  <span>Lesson reader</span>
                </div>
                {selectedLessonId ? (
                  <LessonReader
                    key={selectedLessonId}
                    token={token}
                    lessonId={selectedLessonId}
                    completed={completedSet.has(selectedLessonId)}
                    onCompleted={progress.reload}
                  />
                ) : (
                  <p className="rounded-[6px] border border-dashed border-[#6B4531] bg-[#29170E]/70 px-3 py-4 text-xs text-[#EADBD0]">
                    Select an approved lesson from the list to start reading.
                  </p>
                )}
              </div>

              <div className="rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
                <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
                  <Target className="h-4 w-4 text-[#E87A33]" aria-hidden="true" />
                  <span>Assessment</span>
                </div>
                {selectedAssessmentId ? (
                  <QuizPanel
                    key={selectedAssessmentId}
                    token={token}
                    assessmentId={selectedAssessmentId}
                    onSubmitted={progress.reload}
                    onOpenLesson={(lessonId) => openLesson(lessonId)}
                  />
                ) : (
                  <p className="rounded-[6px] border border-dashed border-[#6B4531] bg-[#29170E]/70 px-3 py-4 text-xs text-[#EADBD0]">
                    Select an active assessment from the list to begin a server-graded quiz.
                  </p>
                )}
              </div>
            </div>
          </div>
        </section>
      ) : (
        <EmptyDataState
          title="Choose a topic to begin"
          description="Select a topic card above to discover its approved lessons, read them, and take active assessments. No lesson or assessment content is invented in the browser."
        />
      )}

      {/* 3. Progress + educator cohort */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
        <div className={canViewCohort ? "xl:col-span-7" : "xl:col-span-12"}>
          <ProgressPanel
            progress={progress}
            selectedTopic={selectedTopic}
            topicLessons={topicLessons.data ?? []}
            completedSet={completedSet}
            onReload={progress.reload}
            onOpenLesson={openLesson}
          />
        </div>
        {canViewCohort ? (
          <div className="xl:col-span-5">
            <CohortPanel cohort={cohort} onReload={cohort.reload} />
          </div>
        ) : null}
      </div>

      {/* 4. Grounded assistant */}
      <AssistantPanel token={token} onOpenLesson={(lessonId) => openLesson(lessonId)} />

      <div className="flex items-start gap-2 rounded-[8px] border border-[#6B4531] bg-[#29170E]/70 px-4 py-3 text-xs text-[#EADBD0]">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E87A33]" aria-hidden="true" />
        <p>
          <strong className="text-white">Security &amp; honesty:</strong> lesson completion and
          progress are scoped to your own account; assessment answer keys are never sent to the
          browser; educator cohort metrics are scoped to your institution; assistant answers are
          grounded in approved lessons and fall back to extractive citations when no AI provider is
          available.
        </p>
      </div>
    </div>
  );
}

export default EducationExperience;
