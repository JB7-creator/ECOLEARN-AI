import { CheckCircle2, Lightbulb, Loader2, RefreshCw, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  decideInsight,
  fetchInsights,
  refreshInsights,
  extractRateLimitInfo,
  type AIRecommendation,
  type InsightsResponse,
  type RateLimitInfo,
} from "../../api/ai";
import { ApiError } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import { AiStateCard, MissingDataNote, StatusPill } from "../../components/ui";

type PanelState =
  | { status: "loading" }
  | { status: "ready"; data: InsightsResponse }
  | { status: "limited"; rateLimit: RateLimitInfo | null; message: string }
  | { status: "error"; message: string };

/** Management AI insights (accept / dismiss). The backend computes
 *  recommendations from the institutional KPI envelopes only — every piece of
 *  evidence, priority, and owner label shown here comes from the API response,
 *  never computed in the browser. Missing-data flags are rendered explicitly. */

const STATUS_TONES: Record<string, "forest" | "coffee" | "burnt" | "muted"> = {
  proposed: "coffee",
  accepted: "forest",
  dismissed: "muted",
};

function evidenceLines(evidence: unknown): string[] {
  if (typeof evidence === "string") {
    return evidence.trim() ? [evidence] : [];
  }
  if (Array.isArray(evidence)) {
    return evidence.map((item) => String(item));
  }
  if (typeof evidence === "object" && evidence !== null) {
    return Object.entries(evidence as Record<string, unknown>).map(
      ([key, value]) => `${key.replace(/_/g, " ")}: ${String(value)}`
    );
  }
  return [];
}

export function AIInsightsPanel() {
  const { user } = useAuth();
  const token = user?.token ?? null;
  const [state, setState] = useState<PanelState>({ status: "loading" });
  const [refreshing, setRefreshing] = useState(false);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [decideError, setDecideError] = useState<string | null>(null);
  const [emptyNotice, setEmptyNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setState({ status: "loading" });
    setEmptyNotice(null);
    try {
      // Committed GET /insights returns a bare list (no envelope).
      const list = await fetchInsights(token);
      setState({ status: "ready", data: { status: "ok", recommendations: list } });
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setState({
          status: "limited",
          rateLimit: extractRateLimitInfo(err),
          message: err.message,
        });
        return;
      }
      setState({
        status: "error",
        message:
          err instanceof ApiError
            ? err.message
            : "Could not load AI insights right now.",
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRefresh = async () => {
    if (!token) return;
    setRefreshing(true);
    setDecideError(null);
    setEmptyNotice(null);
    try {
      const data = await refreshInsights(token);
      setState({ status: "ready", data });
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setState({
          status: "limited",
          rateLimit: extractRateLimitInfo(err),
          message: err.message,
        });
      } else {
        setDecideError(
          err instanceof ApiError
            ? err.message
            : "Could not refresh insights — the AI layer may be unavailable. The saved list below stays untouched."
        );
        // Re-list so an existing saved set is not hidden behind a refresh failure.
        try {
          const list = await fetchInsights(token);
          setState({ status: "ready", data: { status: "ok", recommendations: list } });
        } catch {
          // Keep previous state; the error message explains honestly.
        }
      }
    } finally {
      setRefreshing(false);
    }
  };

  const handleDecision = async (recommendation: AIRecommendation, action: "accept" | "dismiss") => {
    setDecidingId(recommendation.id);
    setDecideError(null);
    if (!token) return;
    try {
      const updated = await decideInsight(token, recommendation.id, action);
      setState((prev) => {
        if (prev.status !== "ready") return prev;
        return {
          ...prev,
          data: {
            ...prev.data,
            recommendations: prev.data.recommendations.map((item) =>
              item.id === updated.id ? { ...item, ...updated } : item
            ),
          },
        };
      });
    } catch (err) {
      setDecideError(
        err instanceof ApiError && err.status === 429
          ? "Daily AI-related action limit reached — try again after the Africa/Nairobi reset."
          : err instanceof ApiError
            ? err.message
            : "Could not record the decision."
      );
    } finally {
      setDecidingId(null);
    }
  };

  return (
    <section className="eco-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FAF5F0] text-[#9E3F0B]">
            <Lightbulb className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-bold text-[#0C241B]">AI recommendations</p>
            <p className="text-[11px] text-[#566B60]">
              Generated strictly from the verified KPI envelopes above — accept or dismiss each one.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          aria-busy={refreshing}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[#B84E10] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {refreshing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          Refresh with AI
        </button>
      </div>

      {decideError ? (
        <p role="alert" className="mt-3 rounded-[8px] border border-[#F0C29E] bg-[#FFF4EB] px-3 py-2 text-xs text-[#7A3109]">
          {decideError}
        </p>
      ) : null}

      {state.status === "loading" ? <AiStateCard state="loading" label="insights" loadingLabel="Loading saved recommendations…" /> : null}

      {state.status === "limited" ? (
        <div className="mt-3">
          <AiStateCard state="limited" label="insights" rateLimit={state.rateLimit} onRetry={() => void load()} retryLabel="Reload list" />
        </div>
      ) : null}

      {state.status === "error" ? (
        <div className="mt-3">
          <AiStateCard state="unavailable" label="insights" unavailableMessage={state.message} onRetry={() => void load()} retryLabel="Reload list" />
        </div>
      ) : null}

      {state.status === "ready" ? (
        <>
          {state.data.status === "unavailable" ? (
            <p className="mt-3 rounded-[9px] border border-[#DEC8B7] bg-[#FAF5F0] px-3.5 py-2.5 text-xs leading-5 text-[#7A3109]">
              {state.data.message ??
                "AI insight generation is unavailable right now. Any recommendations below were saved earlier — nothing is invented to fill the gap."}
            </p>
          ) : null}

          {state.data.recommendations.length === 0 ? (
            <p className="mt-3 rounded-[10px] border border-dashed border-[#CFD9D2] bg-[#F7FAF8] px-4 py-4 text-sm leading-6 text-[#566B60]">
              {emptyNotice ??
                (state.data.status === "unavailable"
                  ? "No saved recommendations exist yet."
                  : "No recommendations right now. Refresh with AI to generate a new set from the current verified indicators — if data is insufficient, the backend says so instead of guessing.")}
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {state.data.recommendations.map((recommendation) => {
                const lines = evidenceLines(recommendation.evidence);
                const deciding = decidingId === recommendation.id;
                return (
                  <li key={recommendation.id} className="rounded-[10px] border border-[#E2E8E4] bg-white p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusPill
                            tone={STATUS_TONES[recommendation.status] ?? "muted"}
                            label={recommendation.status}
                          />
                          {recommendation.suggested_owner_role ? (
                            <StatusPill tone="muted" label={`Owner: ${recommendation.suggested_owner_role}`} />
                          ) : null}
                          {recommendation.period_label ? (
                            <StatusPill tone="coffee" label={recommendation.period_label} />
                          ) : null}
                          {recommendation.is_synthetic ? (
                            <StatusPill tone="burnt" label="Contains synthetic data" />
                          ) : null}
                        </div>
                        <p className="mt-2 text-sm font-bold text-[#0C241B]">{recommendation.title}</p>
                        <p className="mt-1 text-sm leading-6 text-[#2E4237]">{recommendation.body}</p>
                        {lines.length > 0 ? (
                          <div className="mt-2 rounded-[8px] border border-[#E2E8E4] bg-[#F7F9F8] px-3 py-2">
                            <p className="text-[11px] font-semibold text-[#344A3F]">Evidence (from KPI envelopes)</p>
                            <ul className="mt-1 space-y-0.5">
                              {lines.map((line, index) => (
                                <li key={index} className="text-[11px] leading-5 text-[#52645A]">
                                  · {line}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : (
                          <MissingDataNote note="The API returned no structured evidence for this recommendation." />
                        )}
                        {recommendation.missing_data_note ? (
                          <MissingDataNote note={recommendation.missing_data_note} />
                        ) : null}
                        {recommendation.created_at ? (
                          <p className="mt-2 text-[11px] text-[#687C71]">
                            Generated {new Date(recommendation.created_at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}
                          </p>
                        ) : null}
                      </div>
                      {recommendation.status === "proposed" ? (
                        <div className="flex shrink-0 gap-2">
                          <button
                            type="button"
                            disabled={deciding}
                            onClick={() => void handleDecision(recommendation, "accept")}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[#1B4332] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#143628] disabled:opacity-60"
                          >
                            {deciding ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            Accept
                          </button>
                          <button
                            type="button"
                            disabled={deciding}
                            onClick={() => void handleDecision(recommendation, "dismiss")}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-xs font-semibold text-[#344A3F] transition-colors hover:border-[#B84E10] disabled:opacity-60"
                          >
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            Dismiss
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : null}
    </section>
  );
}
