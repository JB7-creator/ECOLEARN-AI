import { Compass, Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  fetchMissionCoach,
  extractRateLimitInfo,
  type MissionCoachResponse,
  type RateLimitInfo,
} from "../../api/ai";
import { ApiError } from "../../api/client";
import { AiStateCard, StatusPill } from "../../components/ui";

type SuggestionState =
  | { status: "loading" }
  | { status: "ready"; data: MissionCoachResponse }
  | { status: "limited"; rateLimit: RateLimitInfo | null }
  | { status: "error"; message: string };

/** AI mission suggestions — RECOMMEND-ONLY. The coach never mutates challenges,
 *  points, or submissions; it ranks active missions against the learner's own
 *  lesson progress. `reason` and `basis` come from the API; nothing is computed
 *  in the browser. Insufficient data is shown as an explicit labelled state. */

function basisText(basis: unknown): string[] {
  if (typeof basis === "string") return basis.trim() ? [basis] : [];
  if (Array.isArray(basis)) return basis.map((item) => String(item));
  if (typeof basis === "object" && basis !== null) {
    return Object.entries(basis as Record<string, unknown>).map(
      ([key, value]) => `${key.replace(/_/g, " ")}: ${String(value)}`
    );
  }
  return [];
}

export function AIMissionSuggestions({ token }: { token: string }) {
  const [state, setState] = useState<SuggestionState>({ status: "loading" });

  const load = useCallback(() => {
    setState({ status: "loading" });
    fetchMissionCoach(token)
      .then((data) => setState({ status: "ready", data }))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 429) {
          setState({ status: "limited", rateLimit: extractRateLimitInfo(err) });
          return;
        }
        setState({
          status: "error",
          message:
            err instanceof ApiError ? err.message : "Could not load mission suggestions right now.",
        });
      });
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <aside className="eco-card h-fit p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#E8F3EC] text-[#1B4332]">
            <Compass className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-bold text-[#0C241B]">Suggested missions</p>
            <p className="text-[11px] text-[#566B60]">
              Ranked for you from your lesson progress — recommendations only, points always
              require verified participation.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-[7px] border border-[#DCE3DF] bg-white px-2.5 text-xs font-semibold text-[#344A3F] transition-colors hover:border-[#B84E10]"
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          Refresh
        </button>
      </div>

      {state.status === "loading" ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-[#566B60]">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B84E10]" aria-hidden="true" />
          Ranking missions for your progress…
        </p>
      ) : null}

      {state.status === "limited" ? (
        <div className="mt-3">
          <AiStateCard state="limited" label="mission coach" rateLimit={state.rateLimit} onRetry={load} />
        </div>
      ) : null}

      {state.status === "error" ? (
        <div className="mt-3">
          <AiStateCard state="unavailable" label="mission coach" unavailableMessage={state.message} onRetry={load} />
        </div>
      ) : null}

      {state.status === "ready" ? (
        state.data.status === "insufficient_data" || state.data.suggestions.length === 0 ? (
          <p className="mt-3 rounded-[10px] border border-dashed border-[#CFD9D2] bg-[#F7FAF8] px-3.5 py-3 text-xs leading-5 text-[#566B60]">
            {state.data.message ??
              "Not enough data yet to suggest missions. Complete a few lessons or assessments and the coach can rank active missions against your progress."}
            {state.data.status === "insufficient_data" ? (
              <span className="mt-1.5 block">
                <StatusPill tone="muted" label="insufficient_data" />
              </span>
            ) : null}
          </p>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {state.data.suggestions.map((suggestion) => {
              const basis = basisText(suggestion.basis);
              return (
                <li key={suggestion.mission_id} className="rounded-[9px] border border-[#E2E8E4] bg-white p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusPill tone="coffee" label="Suggested for you" />
                  </div>
                  <p className="mt-1.5 text-xs leading-5 text-[#2E4237]">{suggestion.reason}</p>
                  {basis.length > 0 ? (
                    <p className="mt-1 text-[11px] leading-5 text-[#687C71]">
                      Basis: {basis.join(" · ")}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )
      ) : null}
    </aside>
  );
}
