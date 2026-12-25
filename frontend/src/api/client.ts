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

/** Error carrying the HTTP status so callers can distinguish
 *  401 (session invalid) from 403 (role not permitted) from 5xx (server down).
 *  `code` is the backend envelope code (e.g. "RATE_LIMITED") and `body` keeps the
 *  raw parsed envelope so feature code can inspect structured fields (e.g. the
 *  429 quota payload) without re-fetching. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly body: unknown;

  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body ?? null;
    this.code =
      typeof body === "object" && body !== null && "code" in body
        ? String((body as { code: unknown }).code)
        : null;
  }
}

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
    let body: unknown = null;
    try {
      body = await res.json();
      const envelope = body as { message?: unknown; detail?: unknown } | null;
      if (typeof envelope?.message === "string" && envelope.message) {
        message = envelope.message;
      } else if (typeof envelope?.detail === "string" && envelope.detail) {
        // Non-string details (objects) are kept in `body` — never stringified
        // into the display message ("[object Object]" would be dishonest noise).
        message = envelope.detail;
      }
    } catch {
      // Keep HTTP fallback message
    }
    throw new ApiError(message, res.status, body ?? undefined);
  }
  return (await res.json()) as T;
}

export function fetchHealth(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>("/api/health");
}

/** Institutional sustainability dashboard. Backend enforces MANAGEMENT/ADMIN
 *  only (HTTP 403 otherwise) and returns null values — never fabricated zeros —
 *  for indicators without verified records. */
export function fetchDashboard(
  token: string,
  includeSynthetic: boolean = false
): Promise<DashboardResponse> {
  const query = includeSynthetic ? "?include_synthetic=true" : "";
  return apiRequest<DashboardResponse>(`/api/analytics/dashboard${query}`, {}, token);
}

/* ------------------------------------------------------------------ */
/* Admin user & role management (ADMIN only on the backend, audit-logged) */
/* ------------------------------------------------------------------ */

export interface AdminUserRow {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  auth_provider: string;
}

export interface AdminUsersPage {
  page: number;
  page_size: number;
  total: number;
  items: AdminUserRow[];
}

export function fetchAdminUsers(token: string, page: number = 1, pageSize: number = 25): Promise<AdminUsersPage> {
  return apiRequest<AdminUsersPage>(`/api/admin/users?page=${page}&page_size=${pageSize}`, {}, token);
}

export interface UserRoleUpdate {
  role?: UserRole;
  is_active?: boolean;
  reason?: string;
}

export interface AdminUserUpdateResponse {
  id: string;
  email: string;
  role: UserRole;
  is_active: boolean;
}

export function updateUserAccess(
  token: string,
  userId: string,
  update: UserRoleUpdate
): Promise<AdminUserUpdateResponse> {
  return apiRequest<AdminUserUpdateResponse>(
    `/api/admin/users/${userId}`,
    { method: "PATCH", body: JSON.stringify(update) },
    token
  );
}

/* ------------------------------------------------------------------ */
/* Onboarding workspace-role selection (one-time, non-privileged)      */
/* ------------------------------------------------------------------ */

/** Roles a person may choose for their own account during onboarding.
 *  'admin' is deliberately absent: the backend rejects it (HTTP 403) because
 *  administrator accounts are provisioned by the institution, never self-service. */
export type SelfSelectableRole = Exclude<UserRole, "admin">;

export const SELF_SELECTABLE_ROLES: SelfSelectableRole[] = [
  "student",
  "educator",
  "waste_staff",
  "facilities_staff",
  "management",
];

export interface WorkspaceRoleResponse {
  id: string;
  email: string;
  role: UserRole;
  is_active: boolean;
  role_selection_pending: boolean;
}

/** One-time server-validated role choice for newly provisioned accounts.
 *  Repeats are rejected (409); admin attempts are rejected (403). */
export function selectWorkspaceRole(
  token: string,
  role: SelfSelectableRole
): Promise<WorkspaceRoleResponse> {
  return apiRequest<WorkspaceRoleResponse>(
    "/api/auth/select-role",
    { method: "POST", body: JSON.stringify({ role }) },
    token
  );
}
