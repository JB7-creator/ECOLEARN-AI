import { AlertTriangle, ClipboardCheck, Lightbulb, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  fetchAnomalyAIExplanation,
  extractRateLimitInfo,
  type AnomalyAIExplanation,
  type RateLimitInfo,
} from "../../api/ai";
import { ApiError } from "../../api/client";
import { AiStateCard } from "../../components/ui";

type ExplainerState =
  | { status: "loading" }
  | { status: "ready"; data: AnomalyAIExplanation }
  | { status: "limited"; rateLimit: RateLimitInfo | null }
  | { status: "error"; message: string };

/** "Explain with AI" panel for one open anomaly. Grounded on the anomaly's own
 *  recorded facts plus approved lessons. The API's fixed disclaimer is ALWAYS
 *  shown as a banner: an AI explanation is an investigation indication, never
 *  a confirmed fault. The deterministic fallback (source field) is labelled. */
export function AnomalyAIExplainer({
  token,
  anomalyId,
  onClose,
}: {
  token: string;
  anomalyId: string;
  onClose: () => void;
}) {
  const [state, setState] = useState<ExplainerState>({ status: "loading" });

  const load = () => {
    setState({ status: "loading" });
    fetchAnomalyAIExplanation(token, anomalyId)
      .then((data) => setState({ status: "ready", data }))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 429) {
          setState({ status: "limited", rateLimit: extractRateLimitInfo(err) });
          return;
        }
        setState({
          status: "error",
          message:
            err instanceof ApiError
              ? err.message
              : "Could not fetch the AI explanation right now.",
        });
      });
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, anomalyId]);

  return (
    <div className="mt-3 rounded-[10px] border border-[#C2DACB] bg-[#F3F8F5] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-bold text-[#0C241B]">
          <Lightbulb className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
          Explain with AI
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close AI explanation"
          className="inline-flex min-h-8 items-center gap-1 rounded-[7px] border border-[#DCE3DF] bg-white px-2.5 text-xs font-semibold text-[#344A3F] transition-colors hover:border-[#B84E10]"
        >
          <X className="h-3 w-3" aria-hidden="true" />
          Close
        </button>
      </div>

      {state.status === "loading" ? (
        <div className="mt-3">
          <AiStateCard state="loading" label="explanation" loadingLabel="Grounding the explanation on this anomaly's recorded facts…" />
        </div>
      ) : null}

      {state.status === "limited" ? (
        <div className="mt-3">
          <AiStateCard state="limited" label="explanation" rateLimit={state.rateLimit} onRetry={load} />
        </div>
      ) : null}

      {state.status === "error" ? (
        <div className="mt-3">
          <AiStateCard state="unavailable" label="explanation" unavailableMessage={state.message} onRetry={load} />
        </div>
      ) : null}

      {state.status === "ready" ? (
        <div className="mt-3 space-y-3">
          {/* Fixed disclaimer from the API — always a banner, never buried. */}
          <p className="flex items-start gap-2 rounded-[9px] border border-[#F0C29E] bg-[#FFF4EB] px-3 py-2.5 text-xs leading-5 text-[#7A3109]">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B84E10]" aria-hidden="true" />
            <span>{state.data.disclaimer}</span>
          </p>

          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                state.data.source === "ai"
                  ? "border-[#C2DACB] bg-[#E8F3EC] text-[#143628]"
                  : "border-[#DEC8B7] bg-[#FAF5F0] text-[#4A2E1F]"
              }`}
            >
              {state.data.source === "ai"
                ? "AI-generated explanation"
                : "Deterministic fallback (AI unavailable)"}
            </span>
            {state.data.status && state.data.status !== "ok" ? (
              <span className="inline-flex items-center rounded-full border border-[#DEC8B7] bg-[#FAF5F0] px-2.5 py-0.5 text-[11px] font-semibold text-[#4A2E1F]">
                Status: {state.data.status}
              </span>
            ) : null}
          </div>

          {state.data.possible_causes.length > 0 ? (
            <div>
              <p className="text-xs font-semibold text-[#344A3F]">Possible causes to investigate</p>
              <ul className="mt-1.5 space-y-1">
                {state.data.possible_causes.map((cause, index) => (
                  <li key={index} className="flex items-start gap-2 text-xs leading-5 text-[#2E4237]">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#B84E10]" aria-hidden="true" />
                    {cause}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-xs text-[#566B60]">
              The API returned no possible causes for this anomaly — none are invented here.
            </p>
          )}

          {state.data.inspection_checklist.length > 0 ? (
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[#344A3F]">
                <ClipboardCheck className="h-3.5 w-3.5 text-[#B84E10]" aria-hidden="true" />
                Suggested inspection checklist
              </p>
              <ol className="mt-1.5 space-y-1">
                {state.data.inspection_checklist.map((step, index) => (
                  <li key={index} className="flex items-start gap-2 text-xs leading-5 text-[#2E4237]">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#1B4332] text-[10px] font-bold text-white">
                      {index + 1}
                    </span>
                    {step}
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <p className="text-xs text-[#566B60]">
              The API returned no inspection checklist for this anomaly — none are invented here.
            </p>
          )}

          <p className="text-[11px] leading-5 text-[#566B60]">
            Record your actual field finding with the Update button — the investigation outcome, not
            this explanation, becomes the official record.
          </p>
        </div>
      ) : null}
    </div>
  );
}
