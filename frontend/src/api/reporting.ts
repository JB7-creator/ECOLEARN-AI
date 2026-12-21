import { API_BASE_URL, ApiError, apiRequest } from "./client";

/** One generated report as returned by GET /api/reports and POST /api/reports/export.
 *  All fields are rendered verbatim from the API — the frontend never recomputes
 *  periods, row counts or synthetic flags on its own. */
export interface ReportMetadata {
  id: string;
  report_format: string;
  period_start: string;
  period_end: string;
  /** Human-readable period label produced by the backend, e.g.
   *  "2026-01-01 to 2026-01-31 (Africa/Nairobi)". */
  period: string;
  timezone: string;
  include_synthetic: boolean;
  include_synthetic_applied: boolean;
  contains_synthetic_data: boolean;
  row_count: number | null;
  storage_backend: string;
  filename: string;
  filters: Record<string, unknown>;
  generated_by: string;
  generated_by_name: string | null;
  created_at: string;
}

export interface ReportExportPayload {
  period_start: string;
  period_end: string;
  include_synthetic: boolean;
}

/** JSON response variant of GET /api/reports/{report_id}/download: a short-lived
 *  signed URL (backend TTL is 300 seconds, single-use in practice). */
export interface ReportDownloadLink {
  report_id: string;
  download_url: string;
  expires_in_seconds: number;
  filename: string;
  contains_synthetic_data: boolean;
}

/** The download endpoint answers either JSON (signed URL) or the raw CSV file;
 *  callers branch on `kind` to trigger the matching browser download. */
export type ReportDownloadResult =
  | { kind: "signed_url"; link: ReportDownloadLink }
  | { kind: "file"; blob: Blob; filename: string };

/** Report history, newest first, capped at 50 rows by the backend.
 *  MANAGEMENT/ADMIN only — other roles receive HTTP 403. */
export function fetchReports(token: string): Promise<ReportMetadata[]> {
  return apiRequest<ReportMetadata[]>("/api/reports", {}, token);
}

/** Generate a new CSV export. HTTP 422 carries FastAPI validation details
 *  (see describeReportingError for the array-shaped detail handling);
 *  HTTP 502 means the report could not be persisted to private storage. */
export function exportCsvReport(
  token: string,
  payload: ReportExportPayload
): Promise<ReportMetadata> {
  return apiRequest<ReportMetadata>(
    "/api/reports/export",
    { method: "POST", body: JSON.stringify(payload) },
    token
  );
}

function parseAttachmentFilename(header: string | null): string | null {
  if (!header) return null;
  const match = /filename="?([^";]+)"?/i.exec(header);
  return match ? match[1] : null;
}

/** Request a report download. Deliberately uses plain `fetch` instead of the
 *  generic `apiRequest` helper: that helper always parses the body as JSON,
 *  while this endpoint may stream back the raw CSV file. Always call this
 *  fresh on every click — signed URLs are short-lived (300s) and single-use. */
export async function requestReportDownload(
  token: string,
  reportId: string
): Promise<ReportDownloadResult> {
  const res = await fetch(
    `${API_BASE_URL}/api/reports/${encodeURIComponent(reportId)}/download`,
    { headers: { Authorization: `Bearer ${token}` } }
  );

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      message = err.message || err.detail || message;
    } catch {
      // Keep HTTP fallback message
    }
    throw new ApiError(message, res.status);
  }

  const contentType = res.headers.get("Content-Type") ?? "";
  if (contentType.includes("application/json")) {
    const link = (await res.json()) as ReportDownloadLink;
    return { kind: "signed_url", link };
  }

  // Raw CSV file (Content-Type text/csv; charset=utf-8). Honor the filename
  // from Content-Disposition; fall back to a descriptive name only when the
  // header is missing entirely.
  const blob = await res.blob();
  const filename =
    parseAttachmentFilename(res.headers.get("Content-Disposition")) ??
    `ecolearn_report_${reportId}.csv`;
  return { kind: "file", blob, filename };
}
