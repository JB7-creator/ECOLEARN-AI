import { apiRequest } from "./client";

export type UtilityType = "water" | "electricity";
export type ReadingUnit = "m3" | "L" | "kWh";
export type ReadingKind = "cumulative" | "interval_delta";
export type ReadingSourceType = "manual" | "iot" | "synthetic_demo";
export type AnomalyStatus =
  | "open_investigation"
  | "confirmed_issue"
  | "false_positive"
  | "resolved";
export type InvestigationDecision = Exclude<AnomalyStatus, "open_investigation">;

export interface Meter {
  id: string;
  building_id: string;
  code: string;
  label: string;
  utility_type: UtilityType;
  unit: ReadingUnit;
  reading_kind: ReadingKind;
  is_active: boolean;
}

export interface ResourceReading {
  id: string;
  meter_id: string;
  recorded_at: string;
  value: number;
  delta_value: number | null;
  source_type: ReadingSourceType;
  is_meter_reset: boolean;
  voided_at: string | null;
  void_reason: string | null;
  replaces_reading_id: string | null;
  recorded_by: string;
  created_at: string;
  idempotent_replay?: boolean;
}

export interface ReadingCreatePayload {
  meter_id: string;
  recorded_at: string;
  value: number;
  source_type?: ReadingSourceType;
  is_meter_reset?: boolean;
  idempotency_key?: string;
  replaces_reading_id?: string | null;
}

export interface ForecastPoint {
  bucket_date?: string;
  ds?: string;
  mean?: number;
  y_hat?: number;
  lo_95?: number;
  hi_95?: number;
  [key: string]: unknown;
}

export interface ForecastAnomalyPreview {
  bucket_date: string;
  observed_delta: number;
  expected_value: number;
  upper_bound: number;
  detector_method: string;
  severity_score: number;
  explanation: string;
  status: string;
}

export interface MeterForecastResponse {
  meter_id: string;
  status: string;
  tier: string;
  model_name: string | null;
  history_days: number;
  contains_synthetic_data: boolean;
  forecast_points: ForecastPoint[];
  anomalies: ForecastAnomalyPreview[];
  note: string;
}

export interface ResourceAnomaly {
  id: string;
  meter_id: string;
  meter_code: string;
  meter_label: string;
  bucket_date: string;
  observed_delta: number;
  expected_value: number | null;
  upper_bound: number | null;
  detector_method: string;
  severity_score: number;
  explanation: string;
  anomaly_status: AnomalyStatus;
  investigation_note: string | null;
  investigated_by: string | null;
  created_at: string;
}

export function fetchMeters(token: string): Promise<Meter[]> {
  return apiRequest<Meter[]>("/api/resources/meters", {}, token);
}

export function fetchMeterReadings(
  token: string,
  meterId: string,
  limit: number = 100
): Promise<ResourceReading[]> {
  const params = new URLSearchParams({
    meter_id: meterId,
    order: "desc",
    limit: String(limit),
  });
  return apiRequest<ResourceReading[]>(`/api/resources/readings?${params.toString()}`, {}, token);
}

export function logMeterReading(
  token: string,
  payload: ReadingCreatePayload
): Promise<ResourceReading> {
  return apiRequest<ResourceReading>(
    "/api/resources/readings",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    token
  );
}

export function voidMeterReading(
  token: string,
  readingId: string,
  reason: string
): Promise<{ id: string; voided_at: string; reason: string }> {
  return apiRequest(
    `/api/resources/readings/${encodeURIComponent(readingId)}/void`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    },
    token
  );
}

export function fetchMeterForecast(
  token: string,
  meterId: string
): Promise<MeterForecastResponse> {
  return apiRequest<MeterForecastResponse>(
    `/api/resources/forecast?meter_id=${encodeURIComponent(meterId)}`,
    {},
    token
  );
}

export function fetchResourceAnomalies(token: string): Promise<ResourceAnomaly[]> {
  return apiRequest<ResourceAnomaly[]>("/api/resources/anomalies", {}, token);
}

export function investigateResourceAnomaly(
  token: string,
  anomalyId: string,
  anomalyStatus: InvestigationDecision,
  investigationNote: string
): Promise<{ id: string; anomaly_status: AnomalyStatus }> {
  return apiRequest(
    `/api/resources/anomalies/${encodeURIComponent(anomalyId)}/investigate`,
    {
      method: "POST",
      body: JSON.stringify({
        anomaly_status: anomalyStatus,
        investigation_note: investigationNote,
      }),
    },
    token
  );
}
