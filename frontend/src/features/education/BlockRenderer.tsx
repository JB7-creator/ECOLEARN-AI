import { CircleHelp } from "lucide-react";
import type { LessonBlockData } from "../../api/education";
import { CalculationBlock } from "./blocks/Calculation";
import { DragSortBlock } from "./blocks/DragSort";
import {
  ExplanationCardBlock,
  MisconceptionCheckBlock,
  MissionLinkBlock,
  ReflectionBlock,
  VisualCardBlock,
} from "./blocks/InfoCards";
import { PracticeQuizBlock } from "./blocks/PracticeQuiz";
import { PredictRevealBlock } from "./blocks/PredictReveal";
import { ScenarioDecisionBlock } from "./blocks/ScenarioDecision";
import { BlockShell } from "./blocks/shared";

/** Allow-listed renderer for structured lesson content blocks. Every block type
 *  renders through a typed React component — AI/seed content NEVER becomes
 *  HTML (no dangerouslySetInnerHTML, no eval, no dynamic script injection, ever).
 *  Unknown block types fall through to a neutral, honestly-labelled card. */
export function BlockRenderer({
  blocks,
  token,
}: {
  blocks: LessonBlockData[];
  token: string;
}) {
  if (blocks.length === 0) return null;
  return (
    <div className="space-y-5">
      {blocks.map((block, index) => (
        <BlockRendererItem key={`${block.type}-${index}`} block={block} token={token} />
      ))}
    </div>
  );
}

function BlockRendererItem({ block, token }: { block: LessonBlockData; token: string }) {
  switch (block.type) {
    case "scenario_decision":
      return <ScenarioDecisionBlock block={block} />;
    case "explanation_card":
      return <ExplanationCardBlock block={block} />;
    case "visual_card":
      return <VisualCardBlock block={block} />;
    case "drag_sort":
      return <DragSortBlock block={block} />;
    case "predict_reveal":
      return <PredictRevealBlock block={block} />;
    case "calculation":
      return <CalculationBlock block={block} token={token} />;
    case "quiz":
      return <PracticeQuizBlock block={block} />;
    case "misconception_check":
      return <MisconceptionCheckBlock block={block} />;
    case "reflection":
      return <ReflectionBlock block={block} />;
    case "mission_link":
      return <MissionLinkBlock block={block} />;
    default:
      // Neutral fallback: show that content exists rather than silently
      // dropping it, without guessing at its schema.
      return (
        <BlockShell typeLabel="Interactive content" tone="coffee">
          <p className="flex items-start gap-2 text-xs leading-5 text-[#566B60]">
            <CircleHelp className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B84E10]" aria-hidden="true" />
            <span>
              This lesson contains a content block of type{" "}
              <code className="rounded bg-[#EFF3F0] px-1 py-0.5 font-medium text-[#1B4332]">
                {(block as { type?: string }).type ?? "unknown"}
              </code>{" "}
              that this app version cannot render yet. Nothing is shown beyond this notice — no
              assumptions are made about its contents.
            </span>
          </p>
        </BlockShell>
      );
  }
}
