import { apiRequest } from "./client";

/* ------------------------------------------------------------------ */
/* Water & electricity monitoring (EcoLearn "resources" module).        */
/* Backend enforces: READ for facilities_staff/management/admin,        */
/* WRITE for facilities_staff/admin only. This module never returns     */
/* HTTP 503. All timestamps are stored UTC and displayed Africa/Nairobi.*/
/* ------------------------------------------------------------------ */

export type UtilityType = "water" | "electricity";
export type ReadingKind = "cumulative" | "interval_delta";
export type ReadingSourceType = "manual" | "iot" | "synthetic_demo";
export type ForecastStatus =
  | "insufficient_history"
  | "statistical_baseline"
  | "ml_ready";
export type AnomalyStatus =
  | "open_investigation"
  | "confirmed_issue"
  | "false_positive"
  | "resolved";

export interface Meter {
  id: string;
  building_id: string;
  code: string;
  label: string;
  utility_type: UtilityType;
  /** "m3" | "L" | "kWh" — constrained server-side by utility_type. */
  unit: string;
  reading_kind: ReadingKind;
  is_active: boolean;
}

export interface Building {
  id: string;
  code: string;
  name: string;
}

export interface MeterCreatePayload {
  building_id: string;
  code: string;
  label: string;
  utility_type: UtilityType;
  unit: string;
  reading_kind: ReadingKind;
}

/** 201 response on successful registration; the server uppercases the code. */
export interface MeterCreateResponse {
  id: string;
  code: string;
  unit: string;
}

export interface Reading {
  id: string;
  meter_id: string;
  recorded_at: string;
  value: number;
  /** Server-computed consumption since the previous reading; null when no
   *  prior reading exists (never fabricated client-side). */
  delta_value: number | null;
  source_type: ReadingSourceType;
  is_meter_reset: boolean;
  voided_at: string | null;
  void_reason: string | null;
  replaces_reading_id: string | null;
  recorded_by: string | null;
  created_at: string;
}

export interface ReadingCreatePayload {
  meter_id: string;
  /** ISO 8601 instant (UTC). */
  recorded_at: string;
  /** Cumulative register value or interval consumption; ≥ 0. */
  value: number;
  source_type: ReadingSourceType;
  /** Required for cumulative meters when the physical register was replaced. */
  is_meter_reset?: boolean;
  /** ≤ 120 chars; identical resubmissions return the original reading (200). */
  idempotency_key?: string;
}

/** POST /readings returns 201 for a new record and 200 with
 *  idempotent_replay: true when the same idempotency_key is resubmitted. */
export interface ReadingMutationResponse extends Reading {
  idempotent_replay?: boolean;
}

export interface ReadingQueryParams {
  meterId: string;
  /** Inclusive ISO lower bound; omit for full history. */
  startIso?: string;
  /** Inclusive ISO upper bound; omit for "up to now". */
  endIso?: string;
  order?: "asc" | "desc";
  /** 1–1000. */
  limit?: number;
}

/** Voided readings stay in the list (flagged) and are excluded from totals. */
export function fetchReadings(
  token: string,
  params: ReadingQueryParams
): Promise<Reading[]> {
  const query = new URLSearchParams({ meter_id: params.meterId });
  if (params.startIso) query.set("start", params.startIso);
  if (params.endIso) query.set("end", params.endIso);
  query.set("order", params.order ?? "desc");
  query.set("limit", String(params.limit ?? 1000));
  return apiRequest<Reading[]>(`/api/resources/readings?${query.toString()}`, {}, token);
}

export function createReading(
  token: string,
  payload: ReadingCreatePayload
): Promise<ReadingMutationResponse> {
  return apiRequest<ReadingMutationResponse>(
    "/api/resources/readings",
    { method: "POST", body: JSON.stringify(payload) },
    token
  );
}

export function voidReading(
  token: string,
  readingId: string,
  reason: string
): Promise<{ id: string; voided_at: string; reason: string }> {
  return apiRequest<{ id: string; voided_at: string; reason: string }>(
    `/api/resources/readings/${readingId}/void`,
    { method: "POST", body: JSON.stringify({ reason }) },
    token
  );
}

export function createMeter(
  token: string,
  payload: MeterCreatePayload
): Promise<MeterCreateResponse> {
  return apiRequest<MeterCreateResponse>(
    "/api/resources/meters",
    { method: "POST", body: JSON.stringify(payload) },
    token
  );
}

export function fetchMeters(token: string): Promise<Meter[]> {
  return apiRequest<Meter[]>("/api/resources/meters", {}, token);
}

export interface ForecastPoint {
  date: string;
  predicted: number;
  lower_95: number;
  upper_95: number;
  seasonal_naive: number;
}

/** Campus anomaly raised against a daily consumption bucket. The same shape
 *  appears inside the forecast response; investigation happens through the
 *  dedicated /anomalies endpoints below. */
export interface ResourceAnomaly {
  id: string;
  meter_id: string;
  meter_code: string;
  meter_label: string;
  bucket_date: string;
  observed_delta: number;
  expected_value: number;
  upper_bound: number;
  detector_method: string;
  /** 0–1. */
  severity_score: number;
  explanation: string;
  anomaly_status: AnomalyStatus;
  investigation_note: string | null;
  investigated_by: string | null;
  created_at: string;
}

export interface ForecastResponse {
  meter_id: string;
  status: ForecastStatus;
  tier: string;
  model_name: string;
  history_days: number;
  contains_synthetic_data: boolean;
  /** May be EMPTY — the UI must show `note` honestly instead of drawing a line. */
  forecast_points: ForecastPoint[];
  anomalies: ResourceAnomaly[];
  note: string;
}

export function fetchForecast(token: string, meterId: string): Promise<ForecastResponse> {
  const query = new URLSearchParams({ meter_id: meterId });
  return apiRequest<ForecastResponse>(`/api/resources/forecast?${query.toString()}`, {}, token);
}

export function fetchAnomalies(token: string): Promise<ResourceAnomaly[]> {
  return apiRequest<ResourceAnomaly[]>("/api/resources/anomalies", {}, token);
}

export type AnomalyOutcome = Extract<
  AnomalyStatus,
  "confirmed_issue" | "false_positive" | "resolved"
>;

export function investigateAnomaly(
  token: string,
  anomalyId: string,
  payload: { anomaly_status: AnomalyOutcome; investigation_note: string }
): Promise<{ id: string; anomaly_status: AnomalyStatus }> {
  return apiRequest<{ id: string; anomaly_status: AnomalyStatus }>(
    `/api/resources/anomalies/${anomalyId}/investigate`,
    { method: "POST", body: JSON.stringify(payload) },
    token
  );
}

/** Campus buildings for the register-meter form (org module, same token). */
export function fetchBuildings(token: string): Promise<Building[]> {
  return apiRequest<Building[]>("/api/org/buildings", {}, token);
}
