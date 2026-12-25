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
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  Globe2,
  GraduationCap,
  HelpCircle,
  Lightbulb,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Send,
  Sparkles,
  Target,
  Users,
} from "lucide-react";
import { ApiError } from "../api/client";
import {
  askTutor,
  completeLesson,
  fetchAssessment,
  fetchCoachNext,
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
  type CoachNextResponse,
  type CohortProgress,
  type LessonDetail,
  type LessonSummary,
  type StudentProgress,
  type Topic,
  type TutorAction,
} from "../api/education";
import { useAuth } from "../auth/AuthContext";
import { EmptyDataState, PageBanner, StatusPill } from "../components/ui";
import { getTopicVisual, sdgBadgeClass, SUSTAINABILITY_TOPICS } from "../lib/topics";
import { BlockRenderer } from "./education/BlockRenderer";
import { LessonTutor } from "./education/LessonTutor";
import { AIUsagePanel } from "./education/AIUsagePanel";
import { CoachCard } from "./education/CoachCard";
import { LessonStudio } from "./education/LessonStudio";
import type { WorkspaceView } from "./RoleOverview";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

type StudyTab = "lessons" | "quiz" | "coach" | "cohort";

const ASSESSMENT_KIND_LABELS: Record<string, string> = {
  quiz: "Quiz",
  pre_test: "Pre-test",
  post_test: "Post-test",
};

const TUTOR_QUICK_ACTIONS: {
  action: TutorAction;
  label: string;
  prompt: string;
  icon: typeof Lightbulb;
}[] = [
  {
    action: "explain_simply",
    label: "Explain simply",
    prompt: "Explain the key idea of this lesson simply.",
    icon: Lightbulb,
  },
  {
    action: "hint",
    label: "Give me a hint",
    prompt: "Give me a guiding hint to think through this topic.",
    icon: HelpCircle,
  },
  {
    action: "example",
    label: "Campus example",
    prompt: "Give one practical Kenyan campus example from this lesson.",
    icon: Sparkles,
  },
  {
    action: "quiz_me",
    label: "Practice question",
    prompt: "Ask me a short practice question from this lesson.",
    icon: Target,
  },
  {
    action: "swahili",
    label: "Kiswahili",
    prompt: "Eleza wazo kuu la somo hili kwa Kiswahili.",
    icon: Globe2,
  },
];

const GENERAL_STARTER_PROMPTS = [
  "Why does sorting waste not automatically mean it is recycled?",
  "How can students help reduce campus electricity waste?",
  "What steps help investigate an unusual water reading?",
];

function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${value.toFixed(1)}%`;
}

function describeEducationError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 401) {
      return "Your session has expired. Please sign in again to continue.";
    }
    if (err.status === 403) {
      return err.message || "You do not have permission to open this item.";
    }
    if (err.status === 404) {
      return err.message || "This item could not be found.";
    }
    if (err.status === 429) {
      return "You have reached today's study coach limit. You can still read lessons and take quizzes normally.";
    }
    return err.message || fallback;
  }
  if (err instanceof Error) {
    if (err.name === "AbortError") {
      return "The request took too long and was cancelled. Try asking again.";
    }
    if (err.message === "Failed to fetch") {
      return "Could not connect right now. Check your internet connection and retry.";
    }
    return err.message || fallback;
  }
  return fallback;
}

/* ------------------------------------------------------------------ */
/* Generic authenticated loader                                        */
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
          error: describeEducationError(err, "Could not load this content."),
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
/* Shared light-theme UI helpers                                       */
/* ------------------------------------------------------------------ */

function LoadingBlock({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      className="flex items-center gap-2.5 rounded-[10px] border border-[#E2E8E4] bg-[#F7F9F8] px-4 py-4 text-sm text-[#566B60]"
    >
      <Loader2 className="h-4 w-4 animate-spin text-[#B84E10]" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

function ErrorBlock({
  message,
  onRetry,
  retryLabel = "Try again",
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div
      role="alert"
      className="rounded-[10px] border border-[#F0C29E] bg-[#FFF4EB] px-4 py-3 text-sm text-[#7A3109]"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
        <div className="flex-1">
          <p>{message}</p>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="mt-2.5 inline-flex min-h-8 items-center gap-1.5 rounded-[7px] border border-[#F0C29E] bg-white px-3 py-1 text-xs font-semibold text-[#9E3F0B] transition-colors hover:bg-[#FFF8F2]"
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

/* ------------------------------------------------------------------ */
/* Safe lightweight markdown renderer                                  */
/* ------------------------------------------------------------------ */

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.filter(Boolean).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={`${keyPrefix}-${index}`} className="font-semibold text-[#0C241B]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={`${keyPrefix}-${index}`}
          className="rounded bg-[#EFF3F0] px-1.5 py-0.5 text-[12px] font-medium text-[#1B4332]"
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
      <ul
        key={key}
        className="my-3 list-disc space-y-2 pl-5 text-[15px] leading-7 text-[#2E4237]"
      >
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
        <p key={key} className="my-3 text-[15px] leading-7 text-[#2E4237]">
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
        <h3 key={key} className="mt-6 font-display text-lg font-bold text-[#0C241B]">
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
    return <p className="text-[15px] leading-7 text-[#2E4237]">{markdown}</p>;
  }
  return <div className="max-w-[68ch]">{blocks}</div>;
}

/* ------------------------------------------------------------------ */
/* Lesson reader                                                       */
/* ------------------------------------------------------------------ */

function LessonReader({
  token,
  lessonId,
  completed,
  onCompleted,
  onAskCoach,
  onTakeQuiz,
  hasQuiz,
  onOpenLesson,
}: {
  token: string;
  lessonId: string;
  completed: boolean;
  onCompleted: () => void;
  onAskCoach: (title: string) => void;
  onTakeQuiz: () => void;
  hasQuiz: boolean;
  onOpenLesson?: (lessonId: string) => void;
}) {
  const [language, setLanguage] = useState<"en" | "sw">("en");
  const lesson = useResource<LessonDetail>(`${token}:lesson:${lessonId}:${language}`, () =>
    fetchLesson(token, lessonId, language)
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
      setCompletionNotice("Lesson saved as complete.");
      onCompleted();
    } catch (err) {
      setCompletionError(describeEducationError(err, "Could not mark this lesson complete."));
    } finally {
      setSubmitting(false);
    }
  };

  if (lesson.status === "loading") return <LoadingBlock label="Opening lesson…" />;
  if (lesson.status === "error" && lesson.error) {
    return <ErrorBlock message={lesson.error} onRetry={lesson.reload} />;
  }
  if (!lesson.data) return null;

  return (
    <article className="space-y-6">
      <div className="border-b border-[#EDF1EE] pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill tone="forest" label={`${lesson.data.estimated_minutes} min read`} />
          {isCompleted ? <StatusPill tone="forest" label="Completed" /> : null}
          {language === "sw" && lesson.data.language_source === "master_fallback" ? (
            <StatusPill tone="coffee" label="English master (no approved Kiswahili version yet)" />
          ) : null}
        </div>
        <h2 className="mt-3 font-display text-2xl font-bold leading-snug text-[#0C241B]">
          {lesson.data.title}
        </h2>
        <p className="mt-1.5 text-xs text-[#566B60]">
          Reference: {lesson.data.source_ref}
        </p>
        {/* EN/SW switch driven by available_languages from the API — the backend
            only advertises APPROVED translations, so unapproved ones never show. */}
        {(lesson.data.available_languages ?? ["en"]).length > 1 ? (
          <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Lesson language">
            <span className="text-[11px] font-semibold text-[#566B60]">Language:</span>
            {(lesson.data.available_languages ?? ["en"]).map((code) => {
              const active = code === language;
              return (
                <button
                  key={code}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setLanguage(code === "sw" ? "sw" : "en")}
                  className={`min-h-8 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                    active
                      ? "bg-[#1B4332] text-white"
                      : "border border-[#DCE3DF] bg-white text-[#344A3F] hover:border-[#B84E10]"
                  }`}
                >
                  {code === "sw" ? "Kiswahili" : "English"}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      <LessonBody markdown={lesson.data.body_markdown} />

      {/* Structured interactive blocks — typed components only, never raw HTML. */}
      {(lesson.data.content_blocks ?? []).length > 0 ? (
        <BlockRenderer blocks={lesson.data.content_blocks ?? []} token={token} />
      ) : null}

      {/* In-lesson tutor panel — anchored to THIS lesson, never a separate page. */}
      <LessonTutor
        token={token}
        lessonId={lessonId}
        lessonTitle={lesson.data.title}
        onOpenLesson={onOpenLesson}
      />

      {lesson.data.unapproved_translation_preview ? (
        <details className="rounded-[12px] border border-[#F0C29E] bg-[#FFF4EB] p-4">
          <summary className="cursor-pointer text-sm font-semibold text-[#7A3109]">
            Admin only: unapproved Kiswahili translation preview (not shown to learners)
          </summary>
          <div className="mt-3 space-y-2 border-t border-[#F0C29E] pt-3">
            <p className="text-sm font-bold text-[#0C241B]">
              {lesson.data.unapproved_translation_preview.title}
            </p>
            <p className="text-xs text-[#7A3109]">
              Status: unapproved · version {lesson.data.unapproved_translation_preview.version}
              {lesson.data.unapproved_translation_preview.rejection_note
                ? ` · rejection note: ${lesson.data.unapproved_translation_preview.rejection_note}`
                : ""}
            </p>
            <LessonBody markdown={lesson.data.unapproved_translation_preview.body_markdown} />
          </div>
        </details>
      ) : null}

      {completionError ? <ErrorBlock message={completionError} /> : null}
      {completionNotice ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[10px] border border-[#C2DACB] bg-[#E8F3EC] px-4 py-2.5 text-sm font-medium text-[#143628]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1B4332]" aria-hidden="true" />
          <span>{completionNotice}</span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 border-t border-[#EDF1EE] pt-5">
        <button
          type="button"
          onClick={() => void handleComplete()}
          disabled={isCompleted || submitting}
          aria-busy={submitting}
          className="inline-flex min-h-11 items-center gap-2 rounded-[10px] bg-[#B84E10] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:bg-[#E8F3EC] disabled:text-[#1B4332] disabled:shadow-none"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Saving…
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

        <button
          type="button"
          onClick={() => onAskCoach(lesson.data!.title)}
          className="inline-flex min-h-11 items-center gap-2 rounded-[10px] border border-[#DCE3DF] bg-white px-4 py-2.5 text-sm font-semibold text-[#1B4332] transition-colors hover:border-[#1B4332] hover:bg-[#F5F9F6]"
        >
          <Sparkles className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
          Ask Study Coach
        </button>

        {hasQuiz ? (
          <button
            type="button"
            onClick={onTakeQuiz}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] px-3 py-2.5 text-sm font-semibold text-[#52645A] transition-colors hover:text-[#B84E10]"
          >
            Take topic quiz
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </article>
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
      setSubmitError(describeEducationError(err, "Could not submit your quiz."));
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

  if (assessment.status === "loading") return <LoadingBlock label="Loading quiz…" />;
  if (assessment.status === "error" && assessment.error) {
    return <ErrorBlock message={assessment.error} onRetry={assessment.reload} />;
  }
  if (!assessment.data) return null;

  return (
    <div className="space-y-6">
      <div className="border-b border-[#EDF1EE] pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill
            tone="coffee"
            label={
              ASSESSMENT_KIND_LABELS[assessment.data.assessment_kind] ??
              assessment.data.assessment_kind
            }
          />
          <StatusPill tone="muted" label={`Pass mark ${assessment.data.pass_threshold_pct}%`} />
          <StatusPill
            tone="muted"
            label={`${assessment.data.questions.length} question${
              assessment.data.questions.length === 1 ? "" : "s"
            }`}
          />
        </div>
        <h2 className="mt-3 font-display text-2xl font-bold text-[#0C241B]">
          {assessment.data.title}
        </h2>
      </div>

      {result ? (
        <div className="space-y-5 rounded-[14px] border border-[#E2E8E4] bg-[#FAFBFB] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#566B60]">Your score</p>
              <p className="mt-1 font-display text-4xl font-bold text-[#0C241B] tabular-nums">
                {result.score_pct.toFixed(0)}%
              </p>
              <p className="mt-1 text-sm text-[#344A3F]">
                {result.correct_count} of {result.total_questions} correct · Pass mark{" "}
                {result.pass_threshold_pct}%
              </p>
            </div>
            {result.passed ? (
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill tone="forest" label="Passed" />
                {(result.points_awarded ?? 0) > 0 ? (
                  <StatusPill tone="burnt" label={`+${result.points_awarded} quiz pts`} />
                ) : null}
              </div>
            ) : (
              <StatusPill tone="burnt" label="Keep practicing" />
            )}
          </div>
          {(result.newly_earned_badges?.length ?? 0) > 0 ||
          (result.newly_issued_certificates?.length ?? 0) > 0 ? (
            <div className="rounded-[10px] border border-[#C2DACB] bg-[#E8F3EC] px-4 py-3 text-xs text-[#143628]">
              <p className="font-semibold">New awards unlocked!</p>
              {result.newly_earned_badges?.length ? (
                <p className="mt-1">Badges: {result.newly_earned_badges.join(", ")}</p>
              ) : null}
              {result.newly_issued_certificates?.length ? (
                <p className="mt-1">Certificates: {result.newly_issued_certificates.join(", ")}</p>
              ) : null}
            </div>
          ) : null}

          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#E6ECE8]">
            <div
              className={`h-full rounded-full transition-all duration-700 ease-out ${
                result.passed ? "bg-[#1B4332]" : "bg-[#B84E10]"
              }`}
              style={{ width: `${Math.min(100, Math.max(0, result.score_pct))}%` }}
            />
          </div>

          {result.recommended_lessons.length > 0 ? (
            <div className="space-y-2.5 rounded-[12px] border border-[#E5D6C8] bg-[#FAF5F0] p-4">
              <p className="text-sm font-semibold text-[#3B2418]">
                Recommended next to review
              </p>
              <ul className="space-y-2">
                {result.recommended_lessons.map((lesson) => (
                  <li key={lesson.id}>
                    <button
                      type="button"
                      onClick={() => onOpenLesson(lesson.id)}
                      className="flex min-h-11 w-full items-center justify-between gap-3 rounded-[9px] border border-[#E2E8E4] bg-white px-4 py-2 text-left text-sm font-medium text-[#0C241B] transition-colors hover:border-[#B84E10]"
                    >
                      <span className="flex items-center gap-2.5">
                        <BookOpen className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
                        {lesson.title}
                      </span>
                      <ChevronRight className="h-4 w-4 text-[#566B60]" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <button
            type="button"
            onClick={retake}
            className="inline-flex min-h-10 items-center gap-2 rounded-[9px] border border-[#DCE3DF] bg-white px-4 py-2 text-sm font-semibold text-[#0C241B] transition-colors hover:border-[#B84E10]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retake quiz
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          {assessment.data.questions.length === 0 ? (
            <EmptyDataState
              title="No questions ready yet"
              description="This quiz does not have any published questions yet. Check back soon."
            />
          ) : (
            assessment.data.questions.map((question, index) => (
              <fieldset
                key={question.id}
                className="rounded-[12px] border border-[#E2E8E4] bg-[#FAFBFB] p-5"
              >
                <legend className="px-1 font-display text-[15px] font-semibold text-[#0C241B]">
                  {index + 1}. {question.prompt}
                </legend>
                <div className="mt-3 space-y-2">
                  {question.options.map((option) => {
                    const selected = answers[question.id] === option.id;
                    return (
                      <label
                        key={option.id}
                        className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-[9px] border px-3.5 py-2.5 text-sm transition-all ${
                          selected
                            ? "border-[#B84E10] bg-[#FFF4EB] font-medium text-[#0C241B] shadow-sm"
                            : "border-[#E2E8E4] bg-white text-[#344A3F] hover:border-[#C2D0C7]"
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
                          className="mt-1 accent-[#B84E10]"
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
            className="inline-flex min-h-11 items-center gap-2 rounded-[10px] bg-[#B84E10] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Checking answers…
              </>
            ) : (
              <>
                <Target className="h-4 w-4" aria-hidden="true" />
                Submit quiz
              </>
            )}
          </button>
        </form>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Educator cohort panel (educator & admin only)                       */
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
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold text-[#0C241B]">
            Learner cohort summary
          </h2>
          <p className="text-xs text-[#566B60]">
            Aggregated metrics scoped to your institution.
          </p>
        </div>
        <button
          type="button"
          onClick={onReload}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-xs font-semibold text-[#344A3F] hover:border-[#B84E10]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Refresh
        </button>
      </div>

      {cohort.status === "loading" ? <LoadingBlock label="Loading cohort summary…" /> : null}
      {cohort.status === "error" && cohort.error ? (
        <ErrorBlock message={cohort.error} onRetry={cohort.reload} />
      ) : null}

      {cohort.status === "ready" && data ? (
        !data.institution_scoped || data.status === "no_institution_scope" ? (
          <EmptyDataState
            title="Institution scope required"
            description="Your account is not linked to an institution yet, so cohort metrics cannot be displayed."
          />
        ) : (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="eco-card p-4">
              <p className="text-xs text-[#566B60]">Attempts</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#0C241B] tabular-nums">
                {data.total_attempts}
              </p>
            </div>
            <div className="eco-card p-4">
              <p className="text-xs text-[#566B60]">Learners</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#0C241B] tabular-nums">
                {data.learners_assessed}
              </p>
            </div>
            <div className="eco-card p-4">
              <p className="text-xs text-[#566B60]">Average score</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#0C241B] tabular-nums">
                {formatPercent(data.average_score_pct)}
              </p>
            </div>
            <div className="eco-card p-4">
              <p className="text-xs text-[#566B60]">Pass rate</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#1B4332] tabular-nums">
                {formatPercent(data.pass_rate_pct)}
              </p>
            </div>
          </div>
        )
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Study Coach (growth & impact tutor anchored to active lesson)       */
/* ------------------------------------------------------------------ */

type AssistantTurn = {
  id: string;
  question: string;
  action: TutorAction;
  status: "pending" | "done" | "error";
  response?: AssistantResponse;
  error?: string;
};

function StudyCoachPanel({
  token,
  activeLesson,
  onOpenLesson,
}: {
  token: string;
  activeLesson: LessonSummary | null;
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

  const sendPrompt = async (rawQuestion: string, action: TutorAction = "ask") => {
    const question = rawQuestion.trim();
    if (question.length < 3) {
      setValidationError("Write a short question (at least 3 characters).");
      return;
    }
    if (question.length > 600) {
      setValidationError("Please keep your question under 600 characters.");
      return;
    }
    if (askingRef.current) return;

    askingRef.current = true;
    setValidationError(null);
    if (action === "ask") setInput("");
    turnCounter.current += 1;
    const turnId = `coach-turn-${turnCounter.current}`;
    setTurns((prev) => [...prev, { id: turnId, question, action, status: "pending" }]);
    setAsking(true);

    const controller = new AbortController();
    controllerRef.current = controller;
    const abortTimer = window.setTimeout(() => controller.abort(), 90000);

    try {
      const response = await askTutor(
        token,
        {
          question,
          action,
          lesson_id: activeLesson?.id ?? null,
        },
        controller.signal
      );
      setTurns((prev) =>
        prev.map((turn) => (turn.id === turnId ? { ...turn, status: "done", response } : turn))
      );
    } catch (err) {
      const message = describeEducationError(err, "The study coach could not respond right now.");
      setTurns((prev) =>
        prev.map((turn) => (turn.id === turnId ? { ...turn, status: "error", error: message } : turn))
      );
    } finally {
      window.clearTimeout(abortTimer);
      if (controllerRef.current === controller) controllerRef.current = null;
      askingRef.current = false;
      setAsking(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void sendPrompt(input, "ask");
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EDF1EE] pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0C241B]">Study Coach</h2>
          <p className="mt-1 text-sm text-[#566B60]">
            Ask questions, get simple explanations, practice ideas, or real campus examples grounded in approved lessons.
          </p>
        </div>
        {activeLesson ? (
          <StatusPill tone="forest" label={`Lesson: ${activeLesson.title}`} />
        ) : null}
      </div>

      {/* One-click growth actions */}
      <div className="flex flex-wrap gap-2">
        {TUTOR_QUICK_ACTIONS.map(({ action, label, prompt, icon: Icon }) => (
          <button
            key={action}
            type="button"
            disabled={asking}
            onClick={() => void sendPrompt(prompt, action)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#DCE3DF] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1B4332] transition-all hover:border-[#B84E10] hover:bg-[#FFF4EB] hover:text-[#B84E10] disabled:opacity-50"
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      {/* Conversation area */}
      <div className="space-y-4">
        {turns.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-[#CFD9D2] bg-[#F7FAF8] p-6">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E8F3EC] text-[#1B4332]">
                <MessageSquareText className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="space-y-3">
                <div>
                  <p className="font-display text-sm font-bold text-[#0C241B]">
                    What would you like to understand better?
                  </p>
                  <p className="mt-1 text-xs leading-5 text-[#566B60]">
                    Use any button above for instant study help, or pick a starter question below.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {GENERAL_STARTER_PROMPTS.map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      disabled={asking}
                      onClick={() => void sendPrompt(starter, "ask")}
                      className="rounded-[8px] border border-[#DCE3DF] bg-white px-3 py-2 text-left text-xs text-[#344A3F] transition-colors hover:border-[#B84E10] hover:text-[#0C241B]"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <ol className="space-y-4">
            {turns.map((turn) => (
              <li key={turn.id} className="space-y-2.5">
                <div className="flex justify-end">
                  <p className="max-w-[85%] rounded-[14px] rounded-tr-[4px] bg-[#1B4332] px-4 py-2.5 text-sm leading-relaxed text-white">
                    {turn.question}
                  </p>
                </div>

                {turn.status === "pending" ? (
                  <div
                    role="status"
                    aria-busy="true"
                    className="flex items-center gap-2.5 rounded-[14px] rounded-tl-[4px] border border-[#E2E8E4] bg-[#F7F9F8] px-4 py-3 text-sm text-[#566B60]"
                  >
                    <Loader2 className="h-4 w-4 animate-spin text-[#B84E10]" aria-hidden="true" />
                    <span>Thinking from your approved lessons…</span>
                  </div>
                ) : null}

                {turn.status === "error" ? (
                  <ErrorBlock
                    message={turn.error ?? "Could not answer that question."}
                    onRetry={() => void sendPrompt(turn.question, turn.action)}
                  />
                ) : null}

                {turn.status === "done" && turn.response ? (
                  <div className="space-y-3 rounded-[14px] rounded-tl-[4px] border border-[#E2E8E4] bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill
                        tone={turn.response.grounded ? "forest" : "coffee"}
                        label={
                          turn.response.grounded
                            ? "Grounded in curriculum"
                            : "Outside lesson scope"
                        }
                      />
                    </div>
                    <p className="whitespace-pre-wrap text-sm leading-7 text-[#2E4237]">
                      {turn.response.answer}
                    </p>
                    {turn.response.citations.length > 0 ? (
                      <div className="border-t border-[#EDF1EE] pt-3">
                        <p className="mb-2 text-[11px] font-semibold text-[#566B60]">
                          Source lessons
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {turn.response.citations.map((citation) => (
                            <button
                              key={citation.lesson_id}
                              type="button"
                              onClick={() => onOpenLesson(citation.lesson_id)}
                              className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#DCE3DF] bg-[#F7F9F8] px-3 py-1.5 text-xs font-medium text-[#1B4332] transition-colors hover:border-[#B84E10] hover:text-[#B84E10]"
                            >
                              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                              {citation.title}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </div>

      {/* Input form */}
      <form onSubmit={handleSubmit} noValidate className="space-y-2 border-t border-[#EDF1EE] pt-4">
        <label htmlFor="study-coach-input" className="sr-only">
          Ask your Study Coach
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="study-coach-input"
            type="text"
            maxLength={600}
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
              if (validationError) setValidationError(null);
            }}
            disabled={asking}
            placeholder="Ask a question about sustainability or this lesson…"
            className="min-h-11 flex-1 rounded-[10px] border border-[#DCE3DF] bg-white px-4 text-sm text-[#0C241B] placeholder:text-[#7D8F85] transition-colors focus:border-[#B84E10] focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={asking || input.trim().length < 3}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] bg-[#B84E10] px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {asking ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Ask</span>
          </button>
        </div>
        {validationError ? <ErrorBlock message={validationError} /> : null}
        <p className="text-[11px] text-[#687C71]">
          Practice hints never affect your official quiz grades.
        </p>
      </form>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main Education Experience                                           */
/* ------------------------------------------------------------------ */

export function EducationExperience({
  initialTopicSlug,
  onClearInitialTopic,
  onNavigate,
}: {
  initialTopicSlug?: string | null;
  onClearInitialTopic?: () => void;
  onNavigate?: (view: WorkspaceView, topicSlug?: string) => void;
} = {}) {
  const { user } = useAuth();
  const token = user?.token ?? null;
  const canViewCohort = user?.role === "educator" || user?.role === "admin";

  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [selectedAssessmentId, setSelectedAssessmentId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<StudyTab>("lessons");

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
  const coach = useResource<CoachNextResponse>(
    token && !canViewCohort ? `${token}:coach-next` : null,
    () => fetchCoachNext(token as string)
  );
  const cohort = useResource<CohortProgress>(
    token && canViewCohort ? `${token}:cohort` : null,
    () => fetchCohortProgress(token as string)
  );

  const selectedTopic = useMemo(
    () => topics.data?.find((topic) => topic.id === selectedTopicId) ?? null,
    [topics.data, selectedTopicId]
  );

  const activeLesson = useMemo(
    () => topicLessons.data?.find((lesson) => lesson.id === selectedLessonId) ?? null,
    [topicLessons.data, selectedLessonId]
  );

  const completedSet = useMemo(
    () => new Set(progress.data?.completed_lesson_ids ?? []),
    [progress.data]
  );

  useEffect(() => {
    if (topicLessons.status !== "ready" || !topicLessons.data) return;
    if (!selectedTopicId || selectedLessonId) return;
    const belongs = topicLessons.data.filter((l) => l.topic_id === selectedTopicId);
    if (belongs.length > 0) setSelectedLessonId(belongs[0].id);
  }, [topicLessons.status, topicLessons.data, selectedTopicId, selectedLessonId]);

  useEffect(() => {
    if (topicAssessments.status !== "ready" || !topicAssessments.data) return;
    if (!selectedTopicId || selectedAssessmentId) return;
    const belongs = topicAssessments.data.filter((a) => a.topic_id === selectedTopicId);
    if (belongs.length > 0) setSelectedAssessmentId(belongs[0].id);
  }, [topicAssessments.status, topicAssessments.data, selectedTopicId, selectedAssessmentId]);

  // Honor deep-links from Overview / My Progress
  useEffect(() => {
    if (topics.status !== "ready" || !topics.data || !initialTopicSlug) return;
    const match = topics.data.find((topic) => topic.slug === initialTopicSlug);
    if (match) {
      setSelectedTopicId(match.id);
      setSelectedLessonId(null);
      setSelectedAssessmentId(null);
      setActiveTab("lessons");
    }
    onClearInitialTopic?.();
  }, [topics.status, topics.data, initialTopicSlug, onClearInitialTopic]);

  const selectTopic = (topicId: string) => {
    setSelectedTopicId(topicId);
    setSelectedLessonId(null);
    setSelectedAssessmentId(null);
    setActiveTab("lessons");
  };

  const openLesson = (lessonId: string, topicId?: string) => {
    setActiveTab("lessons");
    if (topicId) {
      if (topicId !== selectedTopicId) {
        setSelectedTopicId(topicId);
        setSelectedAssessmentId(null);
      }
      setSelectedLessonId(lessonId);
      return;
    }
    if (topicLessons.data?.some((l) => l.id === lessonId)) {
      setSelectedLessonId(lessonId);
      return;
    }
    setSelectedLessonId(lessonId);
    if (!token) return;
    void fetchLesson(token, lessonId)
      .then((detail) => {
        if (detail.topic_id !== selectedTopicId) {
          setSelectedTopicId(detail.topic_id);
          setSelectedAssessmentId(null);
        }
      })
      .catch(() => {
        // LessonReader shows authoritative error state.
      });
  };

  // Coach review links need topic + assessment selection together.
  const openAssessment = (assessmentId: string, topicId?: string) => {
    if (topicId) {
      setSelectedTopicId(topicId);
      setSelectedLessonId(null);
    }
    setSelectedAssessmentId(assessmentId);
    setActiveTab("quiz");
  };

  const isEducatorOrAdmin = user?.role === "educator" || user?.role === "admin";

  // Preview mode: crisp photographic topic catalogue with clear sign-in notice
  if (!user || !token) {
    return (
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-3 border-b border-[#E3E9E4] pb-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#0C241B]">
              Sustainability learning library
            </h1>
            <p className="mt-1 text-sm text-[#566B60]">
              Seven SDG-aligned topics designed to turn sustainability knowledge into campus action.
            </p>
          </div>
          <StatusPill tone="coffee" label="Preview catalogue" />
        </header>

        <div className="rounded-[10px] border border-[#E6C7AE] bg-[#FAF3ED] px-4 py-3 text-sm text-[#4A2E1F]">
          <span className="font-semibold text-[#3B2418]">Sign in to start learning.</span>{" "}
          Approved lessons, quizzes, progress tracking, and the Study Coach open as soon as you sign in.
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {SUSTAINABILITY_TOPICS.map((topic) => {
            const Icon = topic.icon;
            return (
              <article key={topic.slug} className="eco-card-interactive flex flex-col overflow-hidden">
                <div className="relative h-36 w-full overflow-hidden bg-[#E8F1EC]">
                  <img
                    src={topic.image}
                    alt={topic.imageAlt}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                  <span
                    className={`absolute left-3 top-3 flex h-9 w-9 items-center justify-center rounded-full shadow-md ${topic.accentBg} ${topic.accentText}`}
                  >
                    <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                  </span>
                </div>
                <div className="flex flex-1 flex-col p-4">
                  <h2 className="font-display text-[15px] font-bold text-[#0C241B]">{topic.title}</h2>
                  <p className="mt-1.5 flex-1 text-xs leading-5 text-[#566B60]">{topic.description}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {topic.sdgTags.map((tag) => (
                      <span
                        key={tag}
                        className={`rounded-[5px] border px-2 py-0.5 text-[10.5px] font-semibold ${sdgBadgeClass(tag)}`}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    );
  }

  // Focused Study Workspace when a topic is opened
  if (selectedTopic) {
    const visual = getTopicVisual(selectedTopic.slug, selectedTopic.title);
    const topicLessonsList = topicLessons.data ?? [];
    const topicAssessmentsList = topicAssessments.data ?? [];
    const topicCompletedCount = topicLessonsList.filter((l) => completedSet.has(l.id)).length;

    const tabs: { key: StudyTab; label: string; icon: typeof BookOpen }[] = [
      { key: "lessons", label: `Lessons (${topicLessonsList.length})`, icon: BookOpen },
      { key: "quiz", label: `Quiz (${topicAssessmentsList.length})`, icon: Target },
      { key: "coach", label: "Study Coach", icon: Sparkles },
      ...(canViewCohort ? [{ key: "cohort" as const, label: "Cohort", icon: Users }] : []),
    ];

    return (
      <div className="space-y-5">
        {/* Back button + quick topic banner */}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedTopicId(null);
              setSelectedLessonId(null);
              setSelectedAssessmentId(null);
            }}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[9px] border border-[#DCE3DF] bg-white px-3.5 text-xs font-semibold text-[#344A3F] transition-colors hover:border-[#B84E10] hover:text-[#B84E10]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            All topics
          </button>

          {onNavigate && !canViewCohort ? (
            <button
              type="button"
              onClick={() => onNavigate("progress")}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B4332] hover:text-[#B84E10]"
            >
              <GraduationCap className="h-4 w-4" aria-hidden="true" />
              View my progress
            </button>
          ) : null}
        </div>

        <PageBanner
          eyebrow="Sustainability topic"
          title={selectedTopic.title}
          description={selectedTopic.description}
          imageSrc={visual.image}
          imageAlt={visual.imageAlt}
          caption={
            topicLessonsList.length > 0
              ? `${topicCompletedCount} of ${topicLessonsList.length} lessons completed`
              : undefined
          }
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedTopic.sdg_tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-white/25 bg-[#0B1F17]/55 px-2.5 py-0.5 text-[11px] font-semibold text-[#E8F3EC] backdrop-blur-sm"
              >
                {tag}
              </span>
            ))}
          </div>
        </PageBanner>

        {/* Focused 3-Tab Study Switcher */}
        <div
          role="tablist"
          aria-label="Study workspace sections"
          className="flex flex-wrap gap-2 border-b border-[#E3E9E4] pb-3"
        >
          {tabs.map(({ key, label, icon: Icon }) => {
            const selected = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(key)}
                className={`inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-all ${
                  selected
                    ? "bg-[#B84E10] text-white shadow-sm"
                    : "border border-[#DCE3DF] bg-white text-[#344A3F] hover:border-[#B84E10]/60 hover:text-[#0C241B]"
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>

        {/* Tab 1: Lessons */}
        {activeTab === "lessons" ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
            <aside className="eco-card overflow-hidden lg:col-span-4">
              <div className="border-b border-[#EDF1EE] px-4 py-3 text-xs font-semibold text-[#52645A]">
                Lessons in this topic
              </div>
              <div className="p-3">
                {topicLessons.status === "loading" ? (
                  <LoadingBlock label="Loading lessons…" />
                ) : topicLessons.status === "error" && topicLessons.error ? (
                  <ErrorBlock message={topicLessons.error} onRetry={topicLessons.reload} />
                ) : topicLessonsList.length === 0 ? (
                  <p className="px-2 py-4 text-sm text-[#566B60]">
                    No approved lessons are published for this topic yet.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {topicLessonsList.map((lesson, index) => {
                      const active = lesson.id === selectedLessonId;
                      const done = completedSet.has(lesson.id);
                      return (
                        <li key={lesson.id}>
                          <button
                            type="button"
                            aria-pressed={active}
                            onClick={() => setSelectedLessonId(lesson.id)}
                            className={`flex w-full items-start gap-3 rounded-[10px] border px-3 py-3 text-left transition-all ${
                              active
                                ? "border-[#B84E10] bg-[#FFF4EB]"
                                : "border-transparent hover:bg-[#F5F8F6]"
                            }`}
                          >
                            <span
                              className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                                done
                                  ? "bg-[#1B4332] text-white"
                                  : active
                                    ? "bg-[#B84E10] text-white"
                                    : "bg-[#E6ECE8] text-[#344A3F]"
                              }`}
                            >
                              {done ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : index + 1}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-semibold leading-snug text-[#0C241B]">
                                {lesson.title}
                              </span>
                              <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#566B60]">
                                <Clock className="h-3 w-3" aria-hidden="true" />
                                {lesson.estimated_minutes} min
                              </span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </aside>

            <section className="eco-card p-6 sm:p-8 lg:col-span-8">
              {selectedLessonId ? (
                <LessonReader
                  key={selectedLessonId}
                  token={token}
                  lessonId={selectedLessonId}
                  completed={completedSet.has(selectedLessonId)}
                  onCompleted={progress.reload}
                  onAskCoach={() => setActiveTab("coach")}
                  onTakeQuiz={() => setActiveTab("quiz")}
                  hasQuiz={topicAssessmentsList.length > 0}
                  onOpenLesson={(lessonId) => openLesson(lessonId)}
                />
              ) : (
                <EmptyDataState
                  title="Select a lesson"
                  description="Choose any lesson from the list to start reading."
                />
              )}
            </section>
          </div>
        ) : null}

        {/* Tab 2: Quiz */}
        {activeTab === "quiz" ? (
          <section className="eco-card mx-auto max-w-3xl p-6 sm:p-8">
            {topicAssessments.status === "loading" ? (
              <LoadingBlock label="Loading quizzes…" />
            ) : topicAssessments.status === "error" && topicAssessments.error ? (
              <ErrorBlock message={topicAssessments.error} onRetry={topicAssessments.reload} />
            ) : topicAssessmentsList.length === 0 ? (
              <EmptyDataState
                title="No quiz available for this topic yet"
                description="Read the lessons or practice with the Study Coach while quizzes are being prepared."
              />
            ) : (
              <div className="space-y-6">
                {topicAssessmentsList.length > 1 ? (
                  <div className="flex flex-wrap gap-2">
                    {topicAssessmentsList.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setSelectedAssessmentId(a.id)}
                        className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                          a.id === selectedAssessmentId
                            ? "bg-[#1B4332] text-white"
                            : "border border-[#DCE3DF] bg-[#F7F9F8] text-[#344A3F]"
                        }`}
                      >
                        {a.title}
                      </button>
                    ))}
                  </div>
                ) : null}
                {selectedAssessmentId ? (
                  <QuizPanel
                    key={selectedAssessmentId}
                    token={token}
                    assessmentId={selectedAssessmentId}
                    onSubmitted={progress.reload}
                    onOpenLesson={(lessonId) => openLesson(lessonId)}
                  />
                ) : null}
              </div>
            )}
          </section>
        ) : null}

        {/* Tab 3: Study Coach */}
        {activeTab === "coach" ? (
          <section className="eco-card mx-auto max-w-3xl p-6 sm:p-8">
            <StudyCoachPanel
              token={token}
              activeLesson={activeLesson}
              onOpenLesson={(lessonId) => openLesson(lessonId)}
            />
          </section>
        ) : null}

        {/* Tab 4 (Educators / Admins only): Cohort */}
        {activeTab === "cohort" && canViewCohort ? (
          <div className="eco-card p-6">
            <CohortPanel cohort={cohort} onReload={cohort.reload} />
          </div>
        ) : null}
      </div>
    );
  }

  // Default clean Topic Library landing view
  const coachRec = coach.data?.recommendation ?? null;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-[#E3E9E4] pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0C241B]">
            Learning <span className="text-[#1B4332]">library</span>
          </h1>
          <p className="mt-1 text-sm text-[#566B60]">
            Choose a topic to read approved lessons, check your understanding, and study with the coach.
          </p>
        </div>
        <button
          type="button"
          onClick={topics.reload}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-[9px] border border-[#DCE3DF] bg-white px-3.5 text-xs font-semibold text-[#344A3F] transition-colors hover:border-[#B84E10] hover:text-[#B84E10]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Refresh
        </button>
      </header>

      {/* Deterministic Personal Coach: next best action (kind + evidence) + due reviews */}
      <CoachCard
        token={token}
        recommendation={coachRec}
        onOpenLesson={openLesson}
        onOpenAssessment={openAssessment}
      />

      {/* Photographic Topic Cards */}
      {topics.status === "loading" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5, 6].map((index) => (
            <div key={index} className="eco-card h-72 animate-pulse bg-[#EFF3F0]" />
          ))}
        </div>
      ) : null}

      {topics.status === "error" && topics.error ? (
        <ErrorBlock message={topics.error} onRetry={topics.reload} />
      ) : null}

      {topics.status === "ready" && topics.data ? (
        topics.data.length === 0 ? (
          <EmptyDataState
            title="No topics published yet"
            description="Sustainability topics will appear here once approved lessons are added."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {topics.data.map((topic) => {
              const visual = getTopicVisual(topic.slug, topic.title);
              const Icon = visual.icon;
              return (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => selectTopic(topic.id)}
                  className="eco-card-interactive group flex flex-col overflow-hidden text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B84E10]"
                >
                  <div className="relative h-36 w-full overflow-hidden bg-[#E8F1EC]">
                    <img
                      src={visual.image}
                      alt={visual.imageAlt}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.06]"
                    />
                    <span
                      className={`absolute left-3 top-3 flex h-9 w-9 items-center justify-center rounded-full shadow-md ${visual.accentBg} ${visual.accentText}`}
                    >
                      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <h2 className="font-display text-[15px] font-bold leading-snug text-[#0C241B] transition-colors group-hover:text-[#B84E10]">
                      {topic.title}
                    </h2>
                    <p className="mt-1.5 flex-1 text-xs leading-5 text-[#566B60]">
                      {topic.description}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {topic.sdg_tags.map((tag) => (
                        <span
                          key={tag}
                          className={`rounded-[5px] border px-2 py-0.5 text-[10.5px] font-semibold ${sdgBadgeClass(tag)}`}
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                    <div className="mt-3.5 flex items-center justify-between border-t border-[#EDF1EE] pt-3 text-xs">
                      <span className="inline-flex items-center gap-1 font-semibold text-[#1B4332] group-hover:text-[#B84E10]">
                        Open topic
                        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                      </span>
                      <span className="text-[#566B60] tabular-nums">
                        {topic.lesson_count} lesson{topic.lesson_count === 1 ? "" : "s"}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )
      ) : null}

      {/* Lesson Studio: educators draft + submit; admins review per language */}
      {isEducatorOrAdmin && topics.data && topics.data.length > 0 ? (
        <LessonStudio
          token={token}
          role={user?.role === "admin" ? "admin" : "educator"}
          topics={topics.data}
          onOpenLesson={openLesson}
        />
      ) : null}

      {/* Personal AI quota (own usage only, Africa/Nairobi reset) */}
      <AIUsagePanel />

      {/* Educator cohort section (hidden from students) */}
      {canViewCohort ? (
        <div className="eco-card p-6">
          <CohortPanel cohort={cohort} onReload={cohort.reload} />
        </div>
      ) : onNavigate ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#E2E8E4] bg-white px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E8F3EC] text-[#1B4332]">
              <GraduationCap className="h-4 w-4" aria-hidden="true" />
            </span>
            <p className="text-sm text-[#344A3F]">
              Review completed lessons, quiz scores, and your learning history in <strong className="text-[#0C241B]">My progress</strong>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("progress")}
            className="inline-flex items-center gap-1 text-sm font-semibold text-[#B84E10] hover:text-[#9E3F0B]"
          >
            Open My progress
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  );
}

export default EducationExperience;
