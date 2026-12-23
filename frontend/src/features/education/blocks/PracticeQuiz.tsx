import { CheckCircle2, XCircle } from "lucide-react";
import { useState } from "react";
import type { QuizBlockData } from "../../../api/education";
import { BlockButton, BlockFeedback, BlockShell } from "./shared";

/** Embedded practice quiz from approved lesson content. Deliberate honesty
 *  contract: this is practice — NEVER graded, NEVER written to
 *  assessment_attempts, and visibly framed as such. The `is_correct` flags are
 *  part of the approved content payload for practice blocks only. */
export function PracticeQuizBlock({ block }: { block: QuizBlockData }) {
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [checked, setChecked] = useState(false);

  const answeredAll = block.questions.every(
    (_, index) => answers[index] !== undefined
  );
  const correctCount = checked
    ? block.questions.filter(
        (question, index) => question.options[answers[index]]?.is_correct
      ).length
    : 0;

  return (
    <BlockShell typeLabel="Practice — not graded" title={block.title} tone="forest">
      <p className="rounded-[8px] border border-[#C2DACB] bg-[#E8F3EC] px-3 py-2 text-xs font-semibold text-[#143628]">
        Practice — not graded. These questions do not affect your assessment record.
      </p>

      <ol className="space-y-4">
        {block.questions.map((question, questionIndex) => {
          const chosen = answers[questionIndex];
          return (
            <li key={questionIndex} className="space-y-2">
              <p className="text-sm font-semibold leading-6 text-[#0C241B]">
                {questionIndex + 1}. {question.prompt}
              </p>
              <div className="space-y-1.5">
                {question.options.map((option, optionIndex) => {
                  const isSelected = chosen === optionIndex;
                  const showState = checked && isSelected;
                  return (
                    <label
                      key={optionIndex}
                      className={`flex min-h-10 cursor-pointer items-center gap-2.5 rounded-[8px] border px-3 py-2 text-sm transition-all ${
                        showState
                          ? option.is_correct
                            ? "border-[#C2DACB] bg-[#E8F3EC] font-medium text-[#143628]"
                            : "border-[#F0C29E] bg-[#FFF4EB] text-[#7A3109]"
                          : isSelected
                            ? "border-[#B84E10] bg-[#FFF4EB] font-medium text-[#0C241B]"
                            : "border-[#E2E8E4] bg-white text-[#344A3F] hover:border-[#C2D0C7]"
                      }`}
                    >
                      <input
                        type="radio"
                        name={`practice-${block.title.slice(0, 16)}-${questionIndex}`}
                        checked={isSelected}
                        onChange={() => {
                          setAnswers((prev) => ({ ...prev, [questionIndex]: optionIndex }));
                          setChecked(false);
                        }}
                        className="accent-[#B84E10]"
                      />
                      <span className="flex-1">{option.label}</span>
                      {showState ? (
                        option.is_correct ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1B4332]" aria-hidden="true" />
                        ) : (
                          <XCircle className="h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
                        )
                      ) : null}
                    </label>
                  );
                })}
              </div>
              {checked && chosen !== undefined ? (
                <BlockFeedback
                  tone={question.options[chosen]?.is_correct ? "correct" : "info"}
                >
                  <p>{question.explanation}</p>
                </BlockFeedback>
              ) : null}
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-center gap-2.5">
        {!checked ? (
          <BlockButton onClick={() => setChecked(true)} disabled={!answeredAll}>
            Check my answers
          </BlockButton>
        ) : (
          <>
            <span className="text-xs font-semibold tabular-nums text-[#344A3F]">
              {correctCount} of {block.questions.length} correct — practice only.
            </span>
            <BlockButton
              variant="secondary"
              onClick={() => {
                setAnswers({});
                setChecked(false);
              }}
            >
              Try again
            </BlockButton>
          </>
        )}
      </div>
    </BlockShell>
  );
}
