import { CalendarClock, ChevronRight, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import {
  fetchCoachReviews,
  type CoachRecommendation,
} from "../../api/education";
import { ApiError } from "../../api/client";
import { StatusPill } from "../../components/ui";

/** Deterministic personal coach (NO AI, no quota): shows the next best action's
 *  kind + concrete evidence, plus all due spaced reviews. Data comes only from
 *  GET /api/education/coach/next (passed in by the workspace) and
 *  GET /api/education/coach/reviews for the signed-in learner. */

const KIND_LABELS: Record<string, string> = {
  review_quiz: "Review a quiz",
  start_lesson: "Start a lesson",
};

function formatEvidenceValue(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return null;
}

function EvidenceList({ evidence }: { evidence: Record<string, unknown> | undefined }) {
  const entries = Object.entries(evidence ?? {});
  if (entries.length === 0) return null;
  return (
    <dl className="mt-2 space-y-1">
      {entries.map(([key, value]) => {
        const text = formatEvidenceValue(value);
        return (
          <div key={key} className="flex flex-wrap justify-between gap-2 text-[11px]">
            <dt className="text-[#566B60]">{key.replace(/_/g, " ")}</dt>
            <dd className="font-semibold text-[#0C241B] tabular-nums">
              {text ?? "structured data"}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function CoachCard({
  token,
  recommendation,
  onOpenLesson,
  onOpenAssessment,
}: {
  token: string;
  recommendation: CoachRecommendation | null;
  onOpenLesson: (lessonId: string, topicId?: string) => void;
  onOpenAssessment: (assessmentId: string, topicId?: string) => void;
}) {
  const [reviews, setReviews] = useState<CoachRecommendation[] | null>(null);
  const [reviewsError, setReviewsError] = useState<string | null>(null);
  const [reviewsLoading, setReviewsLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setReviewsLoading(true);
    setReviewsError(null);
    fetchCoachReviews(token)
      .then((data) => {
        if (!cancelled) setReviews(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setReviewsError(
            err instanceof ApiError ? err.message : "Could not load due reviews."
          );
        }
      })
      .finally(() => {
        if (!cancelled) setReviewsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <section className="eco-card p-5">
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#E8F3EC] text-[#1B4332]">
          <Sparkles className="h-4 w-4" aria-hidden="true" />
        </span>
        <div>
          <p className="text-sm font-bold text-[#0C241B]">Your study coach</p>
          <p className="text-[11px] text-[#566B60]">
            Deterministic recommendations from your own progress — no AI, no quota.
          </p>
        </div>
      </div>

      {recommendation ? (
        <div className="mt-3 rounded-[10px] border border-[#C2DACB] bg-[#F3F8F5] p-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusPill tone="forest" label={KIND_LABELS[recommendation.kind] ?? recommendation.kind} />
            <StatusPill tone="muted" label={recommendation.reason_code} />
          </div>
          <p className="mt-2 text-sm font-bold text-[#0C241B]">{recommendation.title}</p>
          <p className="mt-1 text-xs leading-5 text-[#52645A]">{recommendation.reason_text}</p>
          <EvidenceList evidence={recommendation.evidence ?? recommendation.basis} />
          <div className="mt-3 flex flex-wrap gap-2">
            {recommendation.kind === "review_quiz" && recommendation.assessment_id ? (
              <button
                type="button"
                onClick={() =>
                  onOpenAssessment(recommendation.assessment_id!, recommendation.topic_id)
                }
                className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[#B84E10] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#9E3F0B]"
              >
                Open the quiz
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : recommendation.lesson_id ? (
              <button
                type="button"
                onClick={() => onOpenLesson(recommendation.lesson_id!, recommendation.topic_id)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[#B84E10] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#9E3F0B]"
              >
                Open the lesson
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <p className="mt-3 rounded-[10px] border border-dashed border-[#CFD9D2] bg-[#F7FAF8] px-4 py-3 text-xs leading-5 text-[#566B60]">
          No recommendation right now. Complete a lesson or a quiz and the coach will suggest a
          concrete next step based on your own results.
        </p>
      )}

      <div className="mt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#52645A]">
          Due reviews (spaced repetition)
        </p>
        {reviewsLoading ? (
          <p className="mt-2 text-xs text-[#566B60]">Checking your review schedule…</p>
        ) : reviewsError ? (
          <p role="alert" className="mt-2 text-xs text-[#9E3F0B]">
            {reviewsError}
          </p>
        ) : (reviews ?? []).length === 0 ? (
          <p className="mt-2 rounded-[9px] border border-dashed border-[#CFD9D2] bg-[#F7FAF8] px-3.5 py-2.5 text-xs leading-5 text-[#566B60]">
            No quizzes are due for review. Reviews appear a few days after each attempt — retaking
            a quiz at the right time strengthens recall.
          </p>
        ) : (
          <ul className="mt-2 space-y-2">
            {(reviews ?? []).map((review) => (
              <li
                key={`${review.assessment_id}-${review.reason_code}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-[#E2E8E4] bg-white px-3.5 py-2.5"
              >
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[#0C241B]">
                    <CalendarClock className="h-3.5 w-3.5 text-[#B84E10]" aria-hidden="true" />
                    {review.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#566B60]">{review.reason_text}</p>
                </div>
                {review.assessment_id ? (
                  <button
                    type="button"
                    onClick={() => onOpenAssessment(review.assessment_id!, review.topic_id)}
                    className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-[7px] border border-[#DCE3DF] bg-white px-2.5 text-[11px] font-semibold text-[#1B4332] transition-colors hover:border-[#B84E10]"
                  >
                    Review now
                    <ChevronRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
