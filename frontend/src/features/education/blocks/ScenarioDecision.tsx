import { CheckCircle2, XCircle } from "lucide-react";
import { useState } from "react";
import type { ScenarioDecisionBlockData } from "../../../api/education";
import { BlockButton, BlockFeedback, BlockShell } from "./shared";

/** Learner picks one option; per-option feedback and the teaching note come
 *  straight from the approved content — nothing computed or invented here. */
export function ScenarioDecisionBlock({ block }: { block: ScenarioDecisionBlockData }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected = block.options.find((option) => option.id === selectedId) ?? null;
  const isBest = selectedId !== null && selectedId === block.best_option_id;

  return (
    <BlockShell typeLabel="Scenario decision" title="Choose your action">
      <p className="text-[15px] leading-7 text-[#2E4237]">{block.situation}</p>
      <fieldset className="space-y-2">
        <legend className="sr-only">Scenario options</legend>
        {block.options.map((option) => {
          const isSelected = selectedId === option.id;
          return (
            <label
              key={option.id}
              className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-[9px] border px-3.5 py-2.5 text-sm transition-all ${
                isSelected
                  ? "border-[#B84E10] bg-[#FFF4EB] font-medium text-[#0C241B] shadow-sm"
                  : "border-[#E2E8E4] bg-white text-[#344A3F] hover:border-[#C2D0C7]"
              }`}
            >
              <input
                type="radio"
                name={`scenario-${block.situation.slice(0, 16)}`}
                checked={isSelected}
                onChange={() => setSelectedId(option.id)}
                className="mt-1 accent-[#B84E10]"
              />
              <span>{option.label}</span>
            </label>
          );
        })}
      </fieldset>

      {selected ? (
        <BlockFeedback tone={isBest ? "correct" : "info"}>
          <p className="flex items-start gap-1.5">
            {isBest ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1B4332]" aria-hidden="true" />
            ) : (
              <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B84E10]" aria-hidden="true" />
            )}
            <span>{selected.feedback}</span>
          </p>
        </BlockFeedback>
      ) : null}

      {selectedId !== null ? (
        <BlockFeedback tone={isBest ? "correct" : "info"}>
          <p className="font-semibold">Teaching note</p>
          <p className="mt-1">{block.teaching_note}</p>
        </BlockFeedback>
      ) : null}

      {selectedId !== null ? (
        <BlockButton variant="secondary" onClick={() => setSelectedId(null)}>
          Try again
        </BlockButton>
      ) : null}
    </BlockShell>
  );
}
