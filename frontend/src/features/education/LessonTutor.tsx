import { BookOpen, Loader2, Send, Sparkles } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  askTutor,
  type AssistantResponse,
  type TutorAction,
} from "../../api/education";
import { extractRateLimitInfo, type RateLimitInfo } from "../../api/ai";
import { AiStateCard } from "../../components/ui";

/** In-lesson tutor panel. Anchored to the lesson being read (lesson_id is sent
 *  with every action) and rendered INSIDE the lesson reader — never as a
 *  standalone chatbot page. Declines ("outside approved knowledge") are shown
 *  honestly, citations are rendered when present, and the daily-limit (429)
 *  state is dedicated UI, never a generic error. */

const QUICK_ACTIONS: { action: TutorAction; label: string; prompt: string }[] = [
  { action: "hint", label: "Hint", prompt: "Give me a hint for understanding this lesson." },
  { action: "explain_simply", label: "Explain simply", prompt: "Explain this lesson simply." },
  { action: "example", label: "Campus example", prompt: "Give one concrete campus example from this lesson." },
  { action: "quiz_me", label: "Quiz me", prompt: "Quiz me with a practice question from this lesson." },
  { action: "swahili", label: "Kiswahili", prompt: "Eleza somo hili kwa Kiswahili." },
];

type TutorTurn = {
  id: string;
  question: string;
  action: TutorAction;
  status: "pending" | "done" | "error" | "limited";
  response?: AssistantResponse;
  error?: string;
  rateLimit?: RateLimitInfo | null;
};

function tutorModeLabel(mode: string): string {
  if (mode === "grounded_llm") return "Grounded answer";
  if (mode === "extractive_fallback") return "Extractive fallback (no AI provider)";
  if (mode === "declined_outside_approved_knowledge") return "Declined — outside approved knowledge";
  if (mode === "declined_no_approved_source") return "Declined — no approved source";
  return mode;
}

export function LessonTutor({
  token,
  lessonId,
  lessonTitle,
  onOpenLesson,
}: {
  token: string;
  lessonId: string;
  lessonTitle: string;
  onOpenLesson?: (lessonId: string) => void;
}) {
  const [turns, setTurns] = useState<TutorTurn[]>([]);
  const [input, setInput] = useState("");
  const [asking, setAsking] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const askingRef = useRef(false);
  const turnCounter = useRef(0);
  const listRef = useRef<HTMLOListElement | null>(null);

  useEffect(() => {
    return () => controllerRef.current?.abort();
  }, []);

  const ask = async (rawQuestion: string, action: TutorAction) => {
    const question = rawQuestion.trim();
    if (question.length < 3) {
      setValidationError("Write a question with at least 3 characters.");
      return;
    }
    if (question.length > 600) {
      setValidationError("Questions are limited to 600 characters.");
      return;
    }
    if (askingRef.current) return;

    askingRef.current = true;
    setValidationError(null);
    if (action === "ask") setInput("");
    turnCounter.current += 1;
    const turnId = `tutor-turn-${turnCounter.current}`;
    setTurns((prev) => [...prev, { id: turnId, question, action, status: "pending" }]);
    setAsking(true);

    const controller = new AbortController();
    controllerRef.current = controller;
    const abortTimer = window.setTimeout(() => controller.abort(), 90000);

    try {
      const response = await askTutor(token, { question, action, lesson_id: lessonId }, controller.signal);
      setTurns((prev) =>
        prev.map((turn) => (turn.id === turnId ? { ...turn, status: "done", response } : turn))
      );
    } catch (err) {
      const limited = extractRateLimitInfo(err) !== null;
      setTurns((prev) =>
        prev.map((turn) =>
          turn.id === turnId
            ? {
                ...turn,
                status: limited ? "limited" : "error",
                rateLimit: limited ? extractRateLimitInfo(err) : null,
                error: limited
                  ? "Daily AI limit reached."
                  : err instanceof Error
                    ? err.message
                    : "The tutor could not answer right now.",
              }
            : turn
        )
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
    void ask(input, "ask");
  };

  return (
    <section
      aria-label={`Tutor for ${lessonTitle}`}
      className="rounded-[12px] border border-[#C2DACB] bg-[#F3F8F5] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#1B4332] text-white">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-bold text-[#0C241B]">Lesson tutor</p>
            <p className="text-[11px] text-[#566B60]">
              Answers only from this approved lesson and its citations.
            </p>
          </div>
        </div>
        <span className="rounded-full border border-[#C2DACB] bg-[#E8F3EC] px-2.5 py-0.5 text-[11px] font-semibold text-[#1B4332]">
          Anchored to this lesson
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {QUICK_ACTIONS.map(({ action, label, prompt }) => (
          <button
            key={action}
            type="button"
            disabled={asking}
            onClick={() => void ask(prompt, action)}
            className="inline-flex min-h-8 items-center rounded-full border border-[#DCE3DF] bg-white px-3 py-1 text-xs font-semibold text-[#1B4332] transition-colors hover:border-[#B84E10] hover:bg-[#FFF4EB] hover:text-[#B84E10] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {label}
          </button>
        ))}
      </div>

      {turns.length > 0 ? (
        <ol ref={listRef} className="mt-4 space-y-3">
          {turns.map((turn) => (
            <li key={turn.id} className="space-y-2">
              <div className="flex justify-end">
                <p className="max-w-[88%] rounded-[12px] rounded-tr-[4px] bg-[#1B4332] px-3.5 py-2 text-xs leading-relaxed text-white">
                  {turn.question}
                </p>
              </div>

              {turn.status === "pending" ? (
                <div
                  role="status"
                  aria-busy="true"
                  className="flex items-center gap-2 rounded-[10px] border border-[#E2E8E4] bg-white px-3.5 py-2.5 text-xs text-[#566B60]"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B84E10]" aria-hidden="true" />
                  <span>Reading this lesson and thinking…</span>
                </div>
              ) : null}

              {turn.status === "limited" ? (
                <AiStateCard state="limited" label="tutor" rateLimit={turn.rateLimit} />
              ) : null}

              {turn.status === "error" ? (
                <div
                  role="alert"
                  className="rounded-[10px] border border-[#F0C29E] bg-[#FFF4EB] px-3.5 py-2.5 text-xs text-[#7A3109]"
                >
                  {turn.error ?? "The tutor could not answer right now."}
                </div>
              ) : null}

              {turn.status === "done" && turn.response ? (
                <div className="space-y-2.5 rounded-[12px] rounded-tl-[4px] border border-[#E2E8E4] bg-white p-3.5 shadow-sm">
                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      turn.response.mode === "grounded_llm"
                        ? "border-[#C2DACB] bg-[#E8F3EC] text-[#143628]"
                        : turn.response.mode.startsWith("declined")
                          ? "border-[#F0C29E] bg-[#FFF4EB] text-[#9E3F0B]"
                          : "border-[#DEC8B7] bg-[#FAF5F0] text-[#4A2E1F]"
                    }`}
                  >
                    {tutorModeLabel(turn.response.mode)}
                  </span>
                  <p className="whitespace-pre-wrap text-sm leading-6 text-[#2E4237]">
                    {turn.response.answer}
                  </p>

                  {turn.response.citations.length > 0 ? (
                    <div className="border-t border-[#EDF1EE] pt-2.5">
                      <p className="mb-1.5 text-[11px] font-semibold text-[#566B60]">Citations</p>
                      <div className="flex flex-wrap gap-1.5">
                        {turn.response.citations.map((citation) =>
                          onOpenLesson && citation.lesson_id !== lessonId ? (
                            <button
                              key={citation.lesson_id}
                              type="button"
                              onClick={() => onOpenLesson(citation.lesson_id)}
                              className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#DCE3DF] bg-[#F7F9F8] px-2.5 py-1 text-[11px] font-medium text-[#1B4332] transition-colors hover:border-[#B84E10] hover:text-[#B84E10]"
                            >
                              <BookOpen className="h-3 w-3" aria-hidden="true" />
                              {citation.title}
                            </button>
                          ) : (
                            <span
                              key={citation.lesson_id}
                              className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#DCE3DF] bg-[#F7F9F8] px-2.5 py-1 text-[11px] font-medium text-[#1B4332]"
                            >
                              <BookOpen className="h-3 w-3" aria-hidden="true" />
                              {citation.title}
                            </span>
                          )
                        )}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="mt-3 space-y-2 border-t border-[#D3E2D8] pt-3">
        <label htmlFor={`lesson-tutor-input-${lessonId}`} className="sr-only">
          Ask the lesson tutor about this lesson
        </label>
        <div className="flex gap-2">
          <input
            id={`lesson-tutor-input-${lessonId}`}
            type="text"
            maxLength={600}
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
              if (validationError) setValidationError(null);
            }}
            disabled={asking}
            placeholder="Ask about this lesson…"
            className="min-h-10 flex-1 rounded-[8px] border border-[#DCE3DF] bg-white px-3.5 text-sm text-[#0C241B] placeholder:text-[#7D8F85] focus:border-[#B84E10] focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={asking || input.trim().length < 3}
            aria-busy={asking}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-[8px] bg-[#B84E10] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {asking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Ask
          </button>
        </div>
        {validationError ? (
          <p role="alert" className="text-[11px] font-medium text-[#9E3F0B]">
            {validationError}
          </p>
        ) : null}
        <p className="text-[11px] leading-5 text-[#687C71]">
          Practice questions here are never graded and never saved to your assessment record. If a
          question goes beyond the approved lesson, the tutor says so instead of improvising.
        </p>
      </form>
    </section>
  );
}
