import { API_BASE_URL, apiRequest } from "./client";

/* ------------------------------------------------------------------ */
/* Module 6: Authorized CSV Report Export & Admin Audit / AI Logs      */
/* ------------------------------------------------------------------ */

export interface ReportSummary {
  id: string;
  report_format: string;
  period_start: string;
  period_end: string;
  period: string;
  timezone: string;
  include_synthetic: boolean;
  include_synthetic_applied: boolean;
  contains_synthetic_data: boolean;
  row_count: number | null;
  storage_backend: string;
  filename: string;
  generated_by: string;
  generated_by_name: string | null;
  created_at: string;
}

export interface ReportExportPayload {
  period_start: string;
  period_end: string;
  include_synthetic: boolean;
}

export interface AuditLogItem {
  id: string;
  actor_user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  request_id: string | null;
  created_at: string;
}

export interface AuditLogsPage {
  page: number;
  page_size: number;
  total: number;
  items: AuditLogItem[];
}

export interface AIStatusSummary {
  enabled: boolean;
  pii_redaction: boolean;
  providers: Record<
    string,
    {
      configured: boolean;
      prototype_only: boolean;
      allowed_in_env: boolean;
      circuit_open: boolean;
      models_configured: Record<string, boolean>;
    }
  >;
  active_routes: Record<string, string[]>;
}

export interface AIUsageEventRow {
  id: string;
  user_id: string | null;
  role: string;
  task: string;
  provider: string;
  model: string;
  status: string;
  attempt: number;
  latency_ms: number | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  error_type: string | null;
  created_at: string | null;
}

export interface AIUsagePage {
  total: number;
  page: number;
  page_size: number;
  events: AIUsageEventRow[];
}

export function fetchReports(token: string): Promise<ReportSummary[]> {
  return apiRequest<ReportSummary[]>("/api/reports", {}, token);
}

export function exportCsvReport(
  token: string,
  payload: ReportExportPayload
): Promise<ReportSummary> {
  return apiRequest<ReportSummary>(
    "/api/reports/export",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function downloadCsvReport(
  token: string,
  reportId: string,
  fallbackFilename: string
): Promise<void> {
  const res = await fetch(
    `${API_BASE_URL}/api/reports/${encodeURIComponent(reportId)}/download`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    throw new Error(`Could not download report (HTTP ${res.status}).`);
  }
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const data = (await res.json()) as { download_url?: string };
    if (data.download_url) {
      window.open(data.download_url, "_blank", "noopener,noreferrer");
      return;
    }
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fallbackFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function fetchAuditLogs(
  token: string,
  page = 1,
  pageSize = 30
): Promise<AuditLogsPage> {
  return apiRequest<AuditLogsPage>(
    `/api/admin/audit-logs?page=${page}&page_size=${pageSize}`,
    {},
    token
  );
}

export function fetchAIStatus(token: string): Promise<AIStatusSummary> {
  return apiRequest<AIStatusSummary>("/api/ai/status", {}, token);
}

export function fetchAIUsageAdmin(
  token: string,
  page = 1,
  pageSize = 25
): Promise<AIUsagePage> {
  return apiRequest<AIUsagePage>(
    `/api/ai/usage?page=${page}&page_size=${pageSize}`,
    {},
    token
  );
}
