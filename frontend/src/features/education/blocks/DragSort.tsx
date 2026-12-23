import { CheckCircle2, RotateCcw, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import type { DragSortBlockData } from "../../../api/education";
import { BlockButton, BlockShell } from "./shared";

/** Sort items into categories. Pick an item, then place it into a category —
 *  plain buttons, so it works with keyboard and screen readers (no drag
 *  library dependency). Correct categories and per-item explanations come from
 *  the approved lesson content only. */
export function DragSortBlock({ block }: { block: DragSortBlockData }) {
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);

  const unassigned = useMemo(
    () => block.items.filter((item) => !assignments[item.id]),
    [block.items, assignments]
  );
  const allAssigned = unassigned.length === 0;

  const place = (itemId: string, categoryId: string) => {
    setAssignments((prev) => ({ ...prev, [itemId]: categoryId }));
    setPicked(null);
    setChecked(false);
  };

  const removeFrom = (itemId: string) => {
    setAssignments((prev) => {
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
    setChecked(false);
  };

  const check = () => setChecked(true);

  const reset = () => {
    setAssignments({});
    setPicked(null);
    setChecked(false);
  };

  const correctCount = checked
    ? block.items.filter((item) => assignments[item.id] === item.correct_category_id).length
    : 0;

  return (
    <BlockShell typeLabel="Sort it out" title={block.instruction}>
      <p className="text-[11px] leading-5 text-[#566B60]">
        Tap an item to pick it up, then tap a category to place it. Practice only — never graded.
      </p>

      {unassigned.length > 0 ? (
        <div className="flex flex-wrap gap-2 rounded-[10px] border border-dashed border-[#C2D0C7] bg-[#F7FAF8] p-3">
          {unassigned.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={picked === item.id}
              onClick={() => setPicked(picked === item.id ? null : item.id)}
              className={`rounded-[8px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                picked === item.id
                  ? "border-[#B84E10] bg-[#FFF4EB] text-[#7A3109]"
                  : "border-[#DCE3DF] bg-white text-[#0C241B] hover:border-[#B84E10]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-[11px] text-[#566B60]">
          All items placed — check your answers below.
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {block.categories.map((category) => {
          const inCategory = block.items.filter((item) => assignments[item.id] === category.id);
          const isTarget = picked !== null;
          return (
            <div
              key={category.id}
              className="rounded-[10px] border border-[#E2E8E4] bg-[#F7FAF8] p-3"
            >
              <p className="text-xs font-bold uppercase tracking-wide text-[#1B4332]">
                {category.label}
              </p>
              {isTarget ? (
                <button
                  type="button"
                  onClick={() => place(picked!, category.id)}
                  className="mt-2 w-full rounded-[7px] border border-dashed border-[#B84E10] bg-[#FFF9F4] px-2.5 py-1.5 text-[11px] font-semibold text-[#9E3F0B] transition-colors hover:bg-[#FFF4EB]"
                >
                  Place “{block.items.find((item) => item.id === picked)?.label}” here
                </button>
              ) : null}
              <div className="mt-2 space-y-1.5">
                {inCategory.length === 0 && !isTarget ? (
                  <p className="text-[11px] italic text-[#7D8F85]">
                    Nothing placed here yet
                  </p>
                ) : null}
                {inCategory.map((item) => {
                  const isCorrect = item.correct_category_id === category.id;
                  return (
                    <div key={item.id} className="space-y-1">
                      <button
                        type="button"
                        onClick={() => removeFrom(item.id)}
                        title="Remove from this category"
                        className={`flex w-full items-center justify-between gap-2 rounded-[7px] border px-2.5 py-1.5 text-left text-xs font-semibold transition-colors ${
                          checked
                            ? isCorrect
                              ? "border-[#C2DACB] bg-[#E8F3EC] text-[#143628]"
                              : "border-[#F0C29E] bg-[#FFF4EB] text-[#7A3109]"
                            : "border-[#DCE3DF] bg-white text-[#0C241B] hover:border-[#B84E10]"
                        }`}
                      >
                        <span>{item.label}</span>
                        {checked ? (
                          isCorrect ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#1B4332]" aria-hidden="true" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 shrink-0 text-[#B84E10]" aria-hidden="true" />
                          )
                        ) : (
                          <span className="text-[10px] font-medium text-[#7D8F85]">remove</span>
                        )}
                      </button>
                      {checked && !isCorrect ? (
                        <p className="rounded-[6px] bg-[#FFF8F2] px-2 py-1 text-[11px] leading-5 text-[#7A3109]">
                          {item.explanation}
                        </p>
                      ) : null}
                      {checked && isCorrect ? (
                        <p className="rounded-[6px] bg-[#F3F8F5] px-2 py-1 text-[11px] leading-5 text-[#344A3F]">
                          {item.explanation}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <BlockButton onClick={check} disabled={!allAssigned || checked}>
          Check answers
        </BlockButton>
        {checked || assignments && Object.keys(assignments).length > 0 ? (
          <BlockButton variant="secondary" onClick={reset}>
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Reset
          </BlockButton>
        ) : null}
        {checked ? (
          <span className="text-xs font-semibold tabular-nums text-[#344A3F]">
            {correctCount} of {block.items.length} placed correctly — practice only, never graded.
          </span>
        ) : null}
      </div>
    </BlockShell>
  );
}
