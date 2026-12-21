import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  FileBarChart,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { ApiError } from "../api/client";
import {
  exportCsvReport,
  fetchReports,
  requestReportDownload,
  type ReportDownloadResult,
  type ReportMetadata,
} from "../api/reporting";
import { useAuth } from "../auth/AuthContext";
import { EmptyDataState, StatusPill, SyntheticDataBanner } from "../components/ui";

const REPORTING_FALLBACK_ERROR = "Could not reach the reporting API.";

const RETRY_BUTTON_CLASS =
  "mt-3 inline-flex min-h-11 items-center gap-2 rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#CF5E18]";

/** Calendar-date helper producing plain local YYYY-MM-DD strings. The backend
 *  interprets these as Africa/Nairobi calendar days; nothing here recomputes
 *  the server's period label. */
function isoDateOffsetFromToday(dayOffset: number): string {
  const date = new Date();
  date.setDate(date.getDate() + dayOffset);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** All report timestamps are displayed in Africa/Nairobi (fixed UTC+3, no DST). */
const NAIROBI_TIMESTAMP_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Nairobi",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function formatNairobiTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${NAIROBI_TIMESTAMP_FORMAT.format(date)} EAT (UTC+3)`;
}

interface ValidationIssue {
  loc?: unknown[];
  msg?: string;
}

/** Maps API failures to user-facing text. FastAPI 422 responses carry `detail`
 *  as an array of validation issues; the shared client stores that array on
 *  ApiError.message, so it is flattened here while keeping the server's own
 *  wording visible. 401/403 get the fixed reporting-specific sentences. */
function describeReportingError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 401) {
      return "Your session has expired — sign in again to continue.";
    }
    if (err.status === 403) {
      return "Your role is not authorized for reporting.";
    }
    const raw: unknown = err.message;
    if (Array.isArray(raw)) {
      const parts = (raw as ValidationIssue[]).map((issue) => {
        const path = Array.isArray(issue.loc)
          ? issue.loc.filter((part) => part !== "body").join(".")
          : "";
        const text = typeof issue.msg === "string" ? issue.msg : "";
        return path && text ? `${path}: ${text}` : text || path;
      });
      return parts.filter(Boolean).join(" · ") || fallback;
    }
    if (typeof raw === "string" && raw.trim() !== "") return raw;
    return fallback;
  }
  return err instanceof Error ? err.message : fallback;
}

function formatRowCount(report: ReportMetadata): string {
  return report.row_count === null ? "No data" : `${report.row_count} KPI rows`;
}

/** Synthetic disclosure for one report: burnt pill when simulated records are
 *  present, muted pill when synthetic was requested but none ended up in the
 *  file. Both flags come straight from the API — never inferred client-side. */
function SyntheticFlags({ report }: { report: ReportMetadata }) {
  if (report.contains_synthetic_data) {
    return <StatusPill tone="burnt" label="Contains simulated data" />;
  }
  if (report.include_synthetic) {
    return <StatusPill tone="muted" label="Synthetic requested · none present" />;
  }
  return null;
}

function ReportingHeader() {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B624A] pb-4">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Institutional reports</h2>
        <p className="mt-1 max-w-2xl text-sm text-[#B7CBC0]">
          CSV exports of verified institutional KPIs, computed server-side over an inclusive
          Africa/Nairobi period. Every export is recorded in the audit log.
        </p>
      </div>
      <StatusPill tone="forest" label="Audit-logged" />
    </div>
  );
}

export function ReportingWorkspace() {
  const { user } = useAuth();
  const token = user?.token ?? null;
  const isPreview = user?.previewOnly === true;
  const canView = user?.role === "management" || user?.role === "admin";

  // Report history (GET /api/reports)
  const [historyStatus, setHistoryStatus] = useState<"loading" | "error" | "ready">("loading");
  const [reports, setReports] = useState<ReportMetadata[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyReload, setHistoryReload] = useState(0);

  // New export form (POST /api/reports/export). Default period: last 30 days.
  const [periodStart, setPeriodStart] = useState(() => isoDateOffsetFromToday(-29));
  const [periodEnd, setPeriodEnd] = useState(() => isoDateOffsetFromToday(0));
  const todayIso = isoDateOffsetFromToday(0);
  const [includeSynthetic, setIncludeSynthetic] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<{ message: string; fromServer: boolean } | null>(null);
  const [createdReport, setCreatedReport] = useState<ReportMetadata | null>(null);

  // Per-row download state. One download is prepared at a time; signed URLs
  // are short-lived (300s) and single-use, so every click fetches fresh.
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<{ reportId: string; message: string } | null>(null);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setHistoryStatus("loading");
    setHistoryError(null);
    fetchReports(token)
      .then((rows) => {
        if (cancelled) return;
        setReports(rows);
        setHistoryStatus("ready");
      })
      .catch((err) => {
        if (cancelled) return;
        setReports([]);
        setHistoryError(describeReportingError(err, REPORTING_FALLBACK_ERROR));
        setHistoryStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [token, historyReload]);

  const triggerBrowserDownload = (url: string, filename: string) => {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  const handleDownload = async (report: ReportMetadata) => {
    if (!token || downloadingId) return;
    setDownloadingId(report.id);
    setDownloadError(null);
    setDownloadNotice(null);
    try {
      const result: ReportDownloadResult = await requestReportDownload(token, report.id);
      if (result.kind === "signed_url") {
        triggerBrowserDownload(result.link.download_url, result.link.filename);
        const expiresIn = result.link.expires_in_seconds;
        const expiryText =
          expiresIn >= 120 ? `${Math.round(expiresIn / 60)} minutes` : `${expiresIn} seconds`;
        setDownloadNotice(
          `Download started for ${result.link.filename} — the signed link expires in ${expiryText}.`
        );
      } else {
        const objectUrl = URL.createObjectURL(result.blob);
        triggerBrowserDownload(objectUrl, result.filename);
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        setDownloadNotice(`Download started — saved as ${result.filename}.`);
      }
    } catch (err) {
      setDownloadError({
        reportId: report.id,
        message: describeReportingError(err, "The report file could not be downloaded."),
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const runExport = async () => {
    if (!token || exporting) return;
    setCreatedReport(null);
    setExportError(null);

    // Client-side mirror of the server rules: both dates required, start ≤ end.
    if (!periodStart || !periodEnd) {
      setExportError({
        message: "Both a period start and a period end are required.",
        fromServer: false,
      });
      return;
    }
    // ISO YYYY-MM-DD strings order correctly as plain text.
    if (periodStart > periodEnd) {
      setExportError({
        message: "The period start must not be after the period end.",
        fromServer: false,
      });
      return;
    }

    setExporting(true);
    try {
      const created = await exportCsvReport(token, {
        period_start: periodStart,
        period_end: periodEnd,
        include_synthetic: includeSynthetic,
      });
      setCreatedReport(created);
      setReports((previous) => [created, ...previous]);
    } catch (err) {
      setCreatedReport(null);
      setExportError({
        message: describeReportingError(err, "The report could not be generated."),
        fromServer: true,
      });
    } finally {
      setExporting(false);
    }
  };

  if (!canView) {
    return (
      <div className="rounded-[8px] border border-[#E5884A] bg-[#B84E10] p-6 text-white">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-[#FFE3D1]" />
          <h2 className="font-display text-xl font-bold">Restricted reporting view (HTTP 403)</h2>
        </div>
        <p className="mt-2 max-w-xl text-sm text-[#FFF0E5]">
          CSV report exports are restricted to Management and Administrator roles. The server
          checks your campus role on every reporting request.
        </p>
      </div>
    );
  }

  if (isPreview || !token) {
    return (
      <div className="space-y-6">
        <ReportingHeader />
        <EmptyDataState
          title="Report generation requires a signed-in management session"
          description="You are browsing a preview workspace, which has no campus identity attached. Sign in with a Management or Administrator account to generate audit-logged CSV exports of verified institutional KPIs."
        />
      </div>
    );
  }

  // Only surface the synthetic banner when the most recent report in the
  // fetched history actually contains simulated records — never pre-emptively.
  const showSyntheticBanner =
    historyStatus === "ready" && reports.length > 0 && reports[0].contains_synthetic_data === true;

  return (
    <div className="space-y-6">
      <ReportingHeader />
      <SyntheticDataBanner active={showSyntheticBanner} />

      <section className="rounded-[8px] border border-[#2B624A] bg-[#143628]">
        <div className="flex items-center gap-2 border-b border-[#2B624A] px-5 py-3.5 text-sm font-semibold text-white">
          <FileBarChart className="h-4 w-4 text-[#E87A33]" aria-hidden="true" />
          <span>New CSV export</span>
        </div>
        <form
          className="space-y-4 px-5 py-5"
          onSubmit={(event) => {
            event.preventDefault();
            void runExport();
          }}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="report-period-start"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#B7CBC0]"
              >
                Period start
              </label>
              <input
                id="report-period-start"
                type="date"
                required
                value={periodStart}
                max={todayIso}
                onChange={(event) => setPeriodStart(event.target.value)}
                className="min-h-11 w-full rounded-[6px] border border-[#2B624A] bg-[#0C241B] px-3 text-sm text-white focus:border-[#E87A33] focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="report-period-end"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#B7CBC0]"
              >
                Period end
              </label>
              <input
                id="report-period-end"
                type="date"
                required
                value={periodEnd}
                max={todayIso}
                onChange={(event) => setPeriodEnd(event.target.value)}
                className="min-h-11 w-full rounded-[6px] border border-[#2B624A] bg-[#0C241B] px-3 text-sm text-white focus:border-[#E87A33] focus:outline-none"
              />
            </div>
          </div>
          <p className="text-xs text-[#B7CBC0]">
            The export covers whole calendar days in Africa/Nairobi (UTC+3), inclusive of both
            dates.
          </p>

          <div className="flex items-start gap-3 rounded-[6px] border border-[#2B624A] bg-[#0C241B] px-4 py-3">
            <input
              id="report-include-synthetic"
              type="checkbox"
              checked={includeSynthetic}
              onChange={(event) => setIncludeSynthetic(event.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#E87A33]"
            />
            <div>
              <label
                htmlFor="report-include-synthetic"
                className="block text-sm font-semibold text-white"
              >
                Include simulated demo records
              </label>
              <p className="mt-0.5 text-xs leading-relaxed text-[#B7CBC0]">
                Demo records are clearly marked in the file and flagged in the report metadata;
                verified reporting should leave this off
              </p>
            </div>
          </div>

          {exportError ? (
            <div role="alert" className="rounded-[8px] border border-[#E5884A] bg-[#29170E] p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <ShieldAlert className="h-4 w-4 shrink-0 text-[#E87A33]" aria-hidden="true" />
                <span>
                  {exportError.fromServer ? "The report could not be generated" : "Check the report period"}
                </span>
              </div>
              <p className="mt-1.5 break-words text-sm text-[#FFCAA5]">{exportError.message}</p>
              {exportError.fromServer ? (
                <button type="button" onClick={() => void runExport()} className={RETRY_BUTTON_CLASS}>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Retry
                </button>
              ) : null}
            </div>
          ) : null}

          <button
            type="submit"
            disabled={exporting}
            className="inline-flex min-h-11 items-center gap-2 rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#CF5E18] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {exporting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <FileBarChart className="h-4 w-4" aria-hidden="true" />
            )}
            {exporting ? "Generating…" : "Generate CSV report"}
          </button>
        </form>
      </section>

      {createdReport ? (
        <div aria-live="polite" className="rounded-[8px] border border-[#2B624A] bg-[#1B4332] p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#FFCAA5]" aria-hidden="true" />
            <span>Report generated — added to the history below</span>
          </div>
          <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-[#B7CBC0]">Period</dt>
              <dd className="text-white">{createdReport.period}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#B7CBC0]">Rows</dt>
              <dd className="text-white">{formatRowCount(createdReport)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#B7CBC0]">File</dt>
              <dd className="break-all text-white">{createdReport.filename}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#B7CBC0]">Storage backend</dt>
              <dd className="text-white">{createdReport.storage_backend}</dd>
            </div>
          </dl>
          {createdReport.contains_synthetic_data || createdReport.include_synthetic ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <SyntheticFlags report={createdReport} />
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => void handleDownload(createdReport)}
            disabled={downloadingId !== null}
            className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#CF5E18] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {downloadingId === createdReport.id ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="h-4 w-4" aria-hidden="true" />
            )}
            {downloadingId === createdReport.id ? "Preparing…" : "Download now"}
          </button>
        </div>
      ) : null}

      {downloadNotice ? (
        <p
          role="status"
          className="rounded-[8px] border border-[#6B4531] bg-[#29170E] px-4 py-2.5 text-sm text-[#EADBD0]"
        >
          {downloadNotice}
        </p>
      ) : null}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-lg font-bold text-white">Report history</h3>
          <p className="text-xs text-[#B7CBC0]">Newest first · last 50 exports</p>
        </div>

        {historyStatus === "loading" ? (
          <div className="space-y-3" aria-busy="true" role="status">
            <p className="text-sm text-[#B7CBC0]">Loading report history…</p>
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                aria-hidden="true"
                className="h-24 animate-pulse rounded-[8px] border border-[#2B624A] bg-[#143628]"
              />
            ))}
          </div>
        ) : null}

        {historyStatus === "error" ? (
          <div role="alert" className="rounded-[8px] border border-[#E5884A] bg-[#29170E] p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <ShieldAlert className="h-4 w-4 shrink-0 text-[#E87A33]" aria-hidden="true" />
              <span>Report history could not be loaded</span>
            </div>
            <p className="mt-2 break-words text-sm text-[#FFCAA5]">{historyError}</p>
            <button
              type="button"
              onClick={() => setHistoryReload((current) => current + 1)}
              className={RETRY_BUTTON_CLASS}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : null}

        {historyStatus === "ready" && reports.length === 0 ? (
          <EmptyDataState
            title="No reports generated yet"
            description="CSV exports appear here once generated. Every export is audit-logged with its period, row count and storage location, so institutional reporting stays traceable."
          />
        ) : null}

        {historyStatus === "ready" && reports.length > 0 ? (
          <ul className="space-y-3">
            {reports.map((report) => (
              <li
                key={report.id}
                className="rounded-[8px] border border-[#2B624A] bg-[#143628] px-5 py-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-display text-sm font-bold text-white">{report.period}</p>
                    <p className="mt-0.5 text-xs text-[#B7CBC0]">
                      Generated {formatNairobiTimestamp(report.created_at)} ·{" "}
                      {report.generated_by_name ? `by ${report.generated_by_name}` : "by unknown"}
                    </p>
                    <p className="mt-1.5 break-all font-mono text-xs text-[#EADBD0]">
                      {report.filename}
                    </p>
                  </div>
                  <div className="flex flex-col items-start gap-2 sm:items-end">
                    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                      <StatusPill tone="coffee" label={`Storage: ${report.storage_backend}`} />
                      <SyntheticFlags report={report} />
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-semibold text-[#B7CBC0]">
                        {formatRowCount(report)}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDownload(report)}
                        disabled={downloadingId !== null}
                        className="inline-flex min-h-11 items-center gap-2 rounded-[6px] border border-[#2B624A] bg-[#1B4332] px-3.5 text-sm font-semibold text-white transition-colors hover:border-[#E87A33] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {downloadingId === report.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Download className="h-4 w-4 text-[#FFCAA5]" aria-hidden="true" />
                        )}
                        {downloadingId === report.id ? "Preparing…" : "Download"}
                      </button>
                    </div>
                  </div>
                </div>
                {downloadingId === report.id ? (
                  <p className="mt-3 text-xs text-[#B7CBC0]">
                    Fetching a fresh download link from the API — previously issued links expire
                    after 5 minutes.
                  </p>
                ) : null}
                {downloadError?.reportId === report.id ? (
                  <div
                    role="alert"
                    className="mt-3 rounded-[6px] border border-[#E5884A] bg-[#29170E] p-3.5"
                  >
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      <ShieldAlert className="h-4 w-4 shrink-0 text-[#E87A33]" aria-hidden="true" />
                      <span>Download failed</span>
                    </div>
                    <p className="mt-1 break-words text-sm text-[#FFCAA5]">
                      {downloadError.message}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleDownload(report)}
                      className={RETRY_BUTTON_CLASS}
                    >
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      Retry
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  );
}
