export type UserRole =
  | "student"
  | "educator"
  | "waste_staff"
  | "facilities_staff"
  | "admin"
  | "management";

export interface HealthResponse {
  status: "ok" | "degraded";
  env: string;
  demo_mode: boolean;
  db: { ok: boolean; detail: string };
  storage: { image_backend: string; document_backend: string };
  ai_gateway_enabled: boolean;
  active_ai_routes: Record<string, string[]>;
  waste_model_status: string;
  forecast_model_status: string;
}

export interface KpiEnvelope {
  key: string;
  value: number | null;
  unit: string;
  status: string;
  data_source: string;
  period: string;
  calculation_method: string;
  contains_synthetic_data: boolean;
}

export interface DashboardResponse {
  contains_synthetic_data: boolean;
  include_synthetic_applied: boolean;
  kpis: KpiEnvelope[];
}

export interface DisposalRule {
  category_key: string;
  display_name: string;
  bin_label: string;
  bin_color_hint: string;
  instructions: string;
  collector_note: string;
  recyclable: boolean;
  requires_special_handling: boolean;
}

export interface CarbonResultDto {
  id?: string;
  formula_version: string;
  total_kg_co2e: number;
  breakdown_kg_co2e: Record<string, number>;
  largest_category: string;
  assumptions: string[];
  recommendations: string[];
  source_mode: "api" | "client_preview";
}

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL as string | undefined
)?.replace(/\/+$/, "") || "http://localhost:8000";

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type") && options.body && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      message = err.message || err.detail || message;
    } catch {
      // Keep HTTP fallback message
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export function fetchHealth(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>("/api/health");
}
