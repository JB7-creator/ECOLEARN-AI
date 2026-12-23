import { Gauge, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { fetchMyAIUsage, type AIUsageSnapshot } from "../../api/ai";
import { ApiError } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import { formatNairobiDateTime } from "../../lib/nairobi";

type UsageState =
  | { status: "loading" }
  | { status: "ready"; data: AIUsageSnapshot }
  | { status: "error"; message: string };

/** Personal AI usage snapshot from GET /api/ai/usage/me (own quota only).
 *  Every number is exactly what the API returned — days and reset times are
 *  Africa/Nairobi server-side and are rendered in that timezone. */
export function AIUsagePanel() {
  const { user } = useAuth();
  const token = user?.token ?? null;
  const isPreview = user?.previewOnly === true;
  const [state, setState] = useState<UsageState>({ status: "loading" });

  const load = useCallback(async () => {
    if (!token) return;
    setState({ status: "loading" });
    try {
      const data = await fetchMyAIUsage(token);
      setState({ status: "ready", data });
    } catch (err) {
      setState({
        status: "error",
        message:
          err instanceof ApiError
            ? err.message
            : "Could not load your AI usage right now.",
      });
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  if (isPreview || !token) {
    return (
      <section className="eco-card p-5">
        <UsageHeader />
        <p className="mt-3 text-sm text-[#566B60]">
          Sign in to see your personal daily AI request quota. Preview workspaces have no campus
          identity, so no quota is shown.
        </p>
      </section>
    );
  }

  return (
    <section className="eco-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <UsageHeader />
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-[7px] border border-[#DCE3DF] bg-white px-2.5 text-xs font-semibold text-[#344A3F] transition-colors hover:border-[#B84E10]"
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          Refresh
        </button>
      </div>

      {state.status === "loading" ? (
        <p className="mt-3 text-sm text-[#566B60]">Loading your AI usage…</p>
      ) : null}

      {state.status === "error" ? (
        <p role="alert" className="mt-3 text-sm text-[#9E3F0B]">
          {state.message}
        </p>
      ) : null}

      {state.status === "ready" ? (
        <>
          <div className="mt-3 grid grid-cols-3 gap-3">
            <div className="rounded-[9px] border border-[#E2E8E4] bg-[#F7F9F8] px-3 py-2.5">
              <p className="text-[11px] text-[#566B60]">Used today</p>
              <p className="mt-0.5 font-display text-xl font-bold text-[#0C241B] tabular-nums">
                {state.data.used}
              </p>
            </div>
            <div className="rounded-[9px] border border-[#E2E8E4] bg-[#F7F9F8] px-3 py-2.5">
              <p className="text-[11px] text-[#566B60]">Daily limit</p>
              <p className="mt-0.5 font-display text-xl font-bold text-[#0C241B] tabular-nums">
                {state.data.limit}
              </p>
            </div>
            <div className="rounded-[9px] border border-[#E2E8E4] bg-[#F7F9F8] px-3 py-2.5">
              <p className="text-[11px] text-[#566B60]">Remaining</p>
              <p className="mt-0.5 font-display text-xl font-bold text-[#1B4332] tabular-nums">
                {state.data.remaining}
              </p>
            </div>
          </div>
          <p className="mt-3 text-xs leading-5 text-[#566B60]">
            Resets {formatNairobiDateTime(state.data.reset_at)} (Africa/Nairobi
            {state.data.timezone !== "Africa/Nairobi" ? ` · API reports ${state.data.timezone}` : ""}
            ).{" "}
            {state.data.rate_limits_enabled
              ? "Cached AI answers do not consume quota."
              : "Rate limits are currently disabled server-side."}
          </p>
        </>
      ) : null}
    </section>
  );
}

function UsageHeader() {
  return (
    <div className="flex items-center gap-2">
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#E8F3EC] text-[#1B4332]">
        <Gauge className="h-4 w-4" aria-hidden="true" />
      </span>
      <div>
        <p className="text-sm font-bold text-[#0C241B]">Your AI usage today</p>
        <p className="text-[11px] text-[#566B60]">From GET /api/ai/usage/me — your quota only.</p>
      </div>
    </div>
  );
}
