import { useState } from "react";
import type { PredictRevealBlockData } from "../../../api/education";
import { BlockButton, BlockFeedback, BlockShell } from "./shared";

/** Learner commits a prediction (free text, stays in the browser), then reveals
 *  the approved answer and its explanation. */
export function PredictRevealBlock({ block }: { block: PredictRevealBlockData }) {
  const [prediction, setPrediction] = useState("");
  const [revealed, setRevealed] = useState(false);

  return (
    <BlockShell typeLabel="Predict, then reveal">
      <p className="text-[15px] leading-7 text-[#2E4237]">{block.prompt}</p>
      <div>
        <label htmlFor={`predict-${block.prompt.slice(0, 12)}`} className="sr-only">
          Your prediction
        </label>
        <input
          id={`predict-${block.prompt.slice(0, 12)}`}
          type="text"
          value={prediction}
          onChange={(event) => setPrediction(event.target.value)}
          disabled={revealed}
          placeholder="Write your prediction…"
          className="min-h-11 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3.5 text-sm text-[#0C241B] placeholder:text-[#7D8F85] focus:border-[#B84E10] focus:outline-none disabled:opacity-60"
        />
        <p className="mt-1 text-[11px] text-[#687C71]">
          Your prediction stays in your browser — only you see it.
        </p>
      </div>

      {!revealed ? (
        <BlockButton onClick={() => setRevealed(true)} disabled={prediction.trim().length === 0}>
          Reveal the answer
        </BlockButton>
      ) : (
        <>
          <BlockFeedback tone="info">
            <p>
              <span className="font-semibold text-[#3B2418]">Your prediction:</span>{" "}
              {prediction.trim()}
            </p>
          </BlockFeedback>
          <BlockFeedback tone="correct">
            <p>
              <span className="font-semibold">Answer:</span> {block.reveal}
            </p>
            <p className="mt-1.5">{block.explanation}</p>
          </BlockFeedback>
          <BlockButton
            variant="secondary"
            onClick={() => {
              setPrediction("");
              setRevealed(false);
            }}
          >
            Predict again
          </BlockButton>
        </>
      )}
    </BlockShell>
  );
}
