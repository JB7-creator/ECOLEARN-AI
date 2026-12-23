import { apiRequest, ApiError } from "./client";
import { fetchCarbonFactors, type EmissionFactor } from "./carbon";

/* ------------------------------------------------------------------ */
/* AI governance: personal quota (GET /api/ai/usage/me)                 */
/* ------------------------------------------------------------------ */

/** Quota snapshot for the CURRENT user only. Days and reset times are computed
 *  in Africa/Nairobi server-side; `reset_at` is a tz-aware ISO instant. */
export interface AIUsageSnapshot {
  date: string;
  used: number;
  limit: number;
  remaining: number;
  reset_at: string;
  timezone: string;
  rate_limits_enabled: boolean;
}

export function fetchMyAIUsage(token: string): Promise<AIUsageSnapshot> {
  return apiRequest<AIUsageSnapshot>("/api/ai/usage/me", {}, token);
}

/* ------------------------------------------------------------------ */
/* 429 (RATE_LIMITED) structured detail recovery                        */
/*                                                                      */
/* KNOWN BACKEND BEHAVIOUR (verified against committed code): endpoints */
/* raise HTTPException(429, detail={limit, used, reset_at, timezone}),  */
/* and main.py's HTTPException handler serializes that dict into the    */
/* envelope `message` string with detail=None. The extractor below      */
/* reads the structured `detail` when present, then tolerantly parses   */
/* the stringified message, and returns null when nothing parses —      */
/* callers then show the generic limit state without inventing numbers. */
/* ------------------------------------------------------------------ */

export interface RateLimitInfo {
  limit: number;
  used: number;
  reset_at: string;
  timezone: string;
}

function asRateLimitInfo(value: unknown): RateLimitInfo | null {
  if (typeof value !== "object" || value === null) return null;
  const candidate = value as { limit?: unknown; used?: unknown; reset_at?: unknown; timezone?: unknown };
  if (typeof candidate.limit !== "number" || typeof candidate.used !== "number") return null;
  return {
    limit: candidate.limit,
    used: candidate.used,
    reset_at: typeof candidate.reset_at === "string" ? candidate.reset_at : "",
    timezone: typeof candidate.timezone === "string" ? candidate.timezone : "Africa/Nairobi",
  };
}

export function extractRateLimitInfo(err: unknown): RateLimitInfo | null {
  if (!(err instanceof ApiError) || err.status !== 429) return null;
  const body = (err.body ?? null) as { detail?: unknown; message?: unknown } | null;
  if (!body || typeof body !== "object") return null;

  const structured = asRateLimitInfo(body.detail);
  if (structured) return structured;

  if (typeof body.message === "string") {
    const message = body.message;
    // Python str(dict) uses single quotes; convert then attempt strict JSON.
    try {
      const parsed: unknown = JSON.parse(message.replace(/'/g, '"'));
      const fromJson = asRateLimitInfo(parsed);
      if (fromJson) return fromJson;
    } catch {
      // Fall through to targeted regex extraction.
    }
    const limit = /['"]?limit['"]?\s*[:=]\s*(\d+)/.exec(message);
    const used = /['"]?used['"]?\s*[:=]\s*(\d+)/.exec(message);
    const resetAt = /['"]?reset_at['"]?\s*[:=]\s*['"]([^'"]+)['"]/.exec(message);
    const timezone = /['"]?timezone['"]?\s*[:=]\s*['"]([^'"]+)['"]/.exec(message);
    if (limit && used) {
      return {
        limit: Number(limit[1]),
        used: Number(used[1]),
        reset_at: resetAt?.[1] ?? "",
        timezone: timezone?.[1] ?? "Africa/Nairobi",
      };
    }
  }
  return null;
}

/** True when a request failure is the dedicated daily-AI-limit state. */
export function isRateLimited(err: unknown): boolean {
  return err instanceof ApiError && err.status === 429;
}

/* ------------------------------------------------------------------ */
/* Management insights (/api/analytics/insights)                        */
/*                                                                      */
/* VERIFIED against the committed analytics router (2026-12-24):        */
/*   POST /insights/refresh → {status:"ok"|"unavailable", message?,     */
/*                             recommendations: [...]}                  */
/*   GET  /insights           → BARE LIST of recommendation payloads    */
/*   POST /insights/{id}/decision {action:"accept"|"dismiss"}           */
/*                            → updated recommendation payload          */
/* Recommendation payload (verified): {id, kind, status, title, body,   */
/*   evidence, suggested_owner_role, period_label, is_synthetic,        */
/*   missing_data_note, provider, model, created_at, decided_at,        */
/*   decided_by} — note body (not description), suggested_owner_role    */
/*   (not suggested_owner), and NO priority field.                      */
/* ------------------------------------------------------------------ */

export interface AIRecommendation {
  id: string;
  kind: string;
  status: "proposed" | "accepted" | "dismissed" | string;
  title: string;
  body: string;
  /** Sanitized KPI evidence — copied from official envelopes server-side. */
  evidence: unknown;
  suggested_owner_role: string | null;
  period_label: string | null;
  is_synthetic: boolean;
  missing_data_note: string | null;
  provider: string | null;
  model: string | null;
  created_at: string | null;
  decided_at: string | null;
  decided_by: string | null;
}

export interface InsightsResponse {
  status: "ok" | "unavailable" | string;
  message?: string | null;
  recommendations: AIRecommendation[];
}

export function refreshInsights(token: string): Promise<InsightsResponse> {
  return apiRequest<InsightsResponse>("/api/analytics/insights/refresh", { method: "POST" }, token);
}

/** Stored recommendations (newest first) — the committed endpoint returns a
 *  bare array, not an envelope. */
export function fetchInsights(token: string): Promise<AIRecommendation[]> {
  return apiRequest<AIRecommendation[]>("/api/analytics/insights", {}, token);
}

export function decideInsight(
  token: string,
  recommendationId: string,
  action: "accept" | "dismiss"
): Promise<AIRecommendation> {
  return apiRequest<AIRecommendation>(
    `/api/analytics/insights/${encodeURIComponent(recommendationId)}/decision`,
    { method: "POST", body: JSON.stringify({ action }) },
    token
  );
}

/* ------------------------------------------------------------------ */
/* Facilities anomaly AI explanation                                    */
/* POST /api/resources/anomalies/{id}/ai-explanation                    */
/* Indication, never confirmation — the API's own disclaimer is shown.  */
/* ------------------------------------------------------------------ */

export interface AnomalyAIExplanation {
  status: string;
  source: "ai" | "deterministic_fallback" | string;
  possible_causes: string[];
  inspection_checklist: string[];
  /** Fixed disclaimer from the API — always rendered as a banner. */
  disclaimer: string;
}

export function fetchAnomalyAIExplanation(
  token: string,
  anomalyId: string
): Promise<AnomalyAIExplanation> {
  return apiRequest<AnomalyAIExplanation>(
    `/api/resources/anomalies/${encodeURIComponent(anomalyId)}/ai-explanation`,
    { method: "POST" },
    token
  );
}

/* ------------------------------------------------------------------ */
/* Mission coach (recommend-only)                                       */
/* GET /api/challenges/ai-mission-coach — never mutates challenges,     */
/* points, or submissions.                                              */
/* ------------------------------------------------------------------ */

export interface MissionSuggestion {
  mission_id: string;
  campaign_id: string | null;
  reason: string;
  basis: unknown;
}

export interface MissionCoachResponse {
  status: "ok" | "insufficient_data" | string;
  /** "ai" on generated responses; the deterministic fallback omits the field. */
  source?: "ai" | string;
  message?: string | null;
  suggestions: MissionSuggestion[];
}

export function fetchMissionCoach(token: string): Promise<MissionCoachResponse> {
  return apiRequest<MissionCoachResponse>("/api/challenges/ai-mission-coach", {}, token);
}

/* ------------------------------------------------------------------ */
/* Calculation block support: the lesson block's CO2e estimate needs    */
/* the institution's versioned grid emission factor. The factor comes   */
/* from the live API (labelled with version + verification status) —    */
/* never hardcoded in the browser.                                      */
/* ------------------------------------------------------------------ */

export async function fetchLatestGridEmissionFactor(
  token: string
): Promise<EmissionFactor | null> {
  const factors = await fetchCarbonFactors(token);
  const grid = factors.filter(
    (factor) => factor.category === "electricity" && factor.factor_key === "grid_ke"
  );
  // Router orders newest first; the first row is the current version.
  return grid[0] ?? null;
}

/* ------------------------------------------------------------------ */
/* Single AI-layer import surface: the education-domain AI clients      */
/* (tutor actions, coach, studio) live in education.ts next to the      */
/* other /api/education contracts; re-exported here so feature code     */
/* can import the whole AI layer from one module.                       */
/* ------------------------------------------------------------------ */

export {
  askTutor,
  fetchCoachNext,
  fetchCoachReviews,
  fetchStudioDrafts,
  fetchStudioDraft,
  createStudioDraft,
  updateStudioDraft,
  submitStudioDraft,
  decideStudioDraft,
  type TutorAction,
  type TutorQueryPayload,
  type CoachRecommendation,
  type CoachNextResponse,
  type StudioDecision,
  type StudioDraftSummary,
  type StudioDraftDetail,
  type StudioDraftCreatePayload,
  type StudioDraftUpdatePayload,
  type StudioDecisionPayload,
} from "./education";
