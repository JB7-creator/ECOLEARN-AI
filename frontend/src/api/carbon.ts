import { apiRequest } from "./client";

export type CarbonScope = "individual" | "institutional";

export type CarbonCategory = "transport" | "electricity" | "waste" | "diet";

export interface EmissionFactor {
  id: string;
  category: CarbonCategory | string;
  factor_key: string;
  label: string;
  region: string;
  value: number;
  unit: string;
  factor_version: string;
  source_citation: string;
  verification_status: string;
}

export interface FactorSnapshot {
  category: string;
  factor_key: string;
  factor_version: string;
  value: string;
  unit: string;
  source_citation: string;
  verification_status: string;
}

export interface CarbonCalculateRequest {
  scope: CarbonScope;
  building_id?: string | null;
  period_label?: string;
  days_in_period: number;
  transport_mode_key: string;
  transport_km_per_day: number;
  electricity_kwh: number;
  electricity_factor_key: string;
  waste_kg: number;
  recycled_fraction: number;
  diet_key?: string | null;
}

export interface CarbonCalculationResult {
  id: string;
  scope: CarbonScope;
  formula_version: string;
  total_kg_co2e: number;
  breakdown_kg_co2e: Record<string, number>;
  largest_category: string;
  factors_snapshot: FactorSnapshot[];
  assumptions: string[];
  recommendations: string[];
  created_at: string;
  provisional: boolean;
}

export interface CarbonHistoryItem {
  id: string;
  scope: CarbonScope;
  period_label: string;
  formula_version: string;
  total_kg_co2e: number;
  largest_category: string;
  breakdown_kg_co2e: Record<string, number>;
  factors_snapshot: FactorSnapshot[];
  provisional: boolean;
  created_at: string;
}

/** Authenticated emission factor catalogue (all append-only versions). */
export function fetchCarbonFactors(token: string): Promise<EmissionFactor[]> {
  return apiRequest<EmissionFactor[]>("/api/carbon/factors", {}, token);
}

/** Deterministic backend calculation; the API response is the source of truth. */
export function calculateCarbonFootprint(
  token: string,
  payload: CarbonCalculateRequest
): Promise<CarbonCalculationResult> {
  return apiRequest<CarbonCalculationResult>(
    "/api/carbon/calculate",
    { method: "POST", body: JSON.stringify(payload) },
    token
  );
}

/** Saved calculations for the authenticated user (individual) or institution. */
export function fetchCarbonHistory(
  token: string,
  scope: CarbonScope
): Promise<CarbonHistoryItem[]> {
  return apiRequest<CarbonHistoryItem[]>(
    `/api/carbon/history?scope=${encodeURIComponent(scope)}`,
    {},
    token
  );
}
