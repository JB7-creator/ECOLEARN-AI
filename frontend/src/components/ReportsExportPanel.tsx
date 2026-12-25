import { Download, FileSpreadsheet, Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  downloadCsvReport,
  exportCsvReport,
  fetchReports,
  type ReportSummary,
} from "../api/reports";
import { StatusPill } from "./ui";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function thirtyDaysAgoIso(): string {
  const d = new Date(Date.now() - 30 * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export function ReportsExportPanel({
  token,
  defaultIncludeSynthetic,
}: {
  token: string;
  defaultIncludeSynthetic: boolean;
}) {
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [periodStart, setPeriodStart] = useState(thirtyDaysAgoIso);
  const [periodEnd, setPeriodEnd] = useState(todayIso);
  const [includeSynthetic, setIncludeSynthetic] = useState(defaultIncludeSynthetic);

  useEffect(() => {
    setIncludeSynthetic(defaultIncludeSynthetic);
  }, [defaultIncludeSynthetic]);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchReports(token);
      setReports(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load exported reports.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const handleExport = async (event: FormEvent) => {
    event.preventDefault();
    if (periodStart > periodEnd) {
      setError("Start date cannot be after end date.");
      return;
    }
    setExporting(true);
    setError(null);
    setNotice(null);
    try {
      const created = await exportCsvReport(token, {
        period_start: periodStart,
        period_end: periodEnd,
        include_synthetic: includeSynthetic,
      });
      setReports((prev) => [created, ...prev]);
      setNotice(`Report "${created.filename}" exported safely and saved to private storage.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Report export failed.");
    } finally {
      setExporting(false);
    }
  };

  const handleDownload = async (report: ReportSummary) => {
    setDownloadingId(report.id);
    setError(null);
    try {
      await downloadCsvReport(token, report.id, report.filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not download report.");
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <section className="eco-card space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF1EE] pb-4">
        <div className="flex items-start gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] bg-[#E8F3EC] text-[#1B4332]">
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-display text-base font-bold text-[#0C241B]">
              Sustainability reports (CSV)
            </h2>
            <p className="text-xs text-[#566B60]">
              Formula-safe CSV snapshots stored privately with full source traceability.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadReports()}
          disabled={loading}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-xs font-semibold text-[#344A3F] hover:border-[#B84E10] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          Refresh
        </button>
      </div>

      <form onSubmit={(e) => void handleExport(e)} className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
        <label className="block text-xs font-medium text-[#344A3F] sm:col-span-3">
          Start date
          <input
            type="date"
            required
            value={periodStart}
            onChange={(e) => setPeriodStart(e.target.value)}
            className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B]"
          />
        </label>
        <label className="block text-xs font-medium text-[#344A3F] sm:col-span-3">
          End date
          <input
            type="date"
            required
            value={periodEnd}
            onChange={(e) => setPeriodEnd(e.target.value)}
            className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B]"
          />
        </label>
        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-xs text-[#344A3F] sm:col-span-3">
          <input
            type="checkbox"
            checked={includeSynthetic}
            onChange={(e) => setIncludeSynthetic(e.target.checked)}
            className="h-4 w-4 accent-[#B84E10]"
          />
          <span>Include synthetic demo data</span>
        </label>
        <button
          type="submit"
          disabled={exporting}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[9px] bg-[#B84E10] px-4 text-sm font-semibold text-white hover:bg-[#9E3F0B] disabled:opacity-55 sm:col-span-3"
        >
          {exporting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Exporting…
            </>
          ) : (
            <>
              <Download className="h-4 w-4" aria-hidden="true" />
              Generate CSV
            </>
          )}
        </button>
      </form>

      {error ? (
        <div role="alert" className="rounded-[9px] border border-[#F0C29E] bg-[#FFF4EB] px-4 py-2.5 text-xs text-[#7A3109]">
          {error}
        </div>
      ) : null}

      {notice ? (
        <div role="status" className="rounded-[9px] border border-[#C2DACB] bg-[#E8F3EC] px-4 py-2.5 text-xs text-[#143628]">
          {notice}
        </div>
      ) : null}

      {loading && reports.length === 0 ? (
        <p className="text-sm text-[#566B60]">Loading report archive…</p>
      ) : reports.length === 0 ? (
        <p className="rounded-[10px] border border-dashed border-[#CFD9D2] bg-[#F7FAF8] px-4 py-5 text-sm text-[#566B60]">
          No reports generated yet. Select a date range above to create your first CSV snapshot.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8E4] text-[#52645A]">
                <th className="py-2 pr-3 font-semibold">Report</th>
                <th className="py-2 pr-3 font-semibold">Period</th>
                <th className="py-2 pr-3 font-semibold">Data status</th>
                <th className="py-2 pr-3 font-semibold">Generated by</th>
                <th className="py-2 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1EE]">
              {reports.map((report) => (
                <tr key={report.id}>
                  <td className="py-3 pr-3 font-semibold text-[#0C241B]">{report.filename}</td>
                  <td className="py-3 pr-3 text-[#566B60] tabular-nums">
                    {report.period_start} → {report.period_end}
                  </td>
                  <td className="py-3 pr-3">
                    <StatusPill
                      tone={report.contains_synthetic_data ? "burnt" : "forest"}
                      label={report.contains_synthetic_data ? "Includes demo data" : "Verified only"}
                    />
                  </td>
                  <td className="py-3 pr-3 text-[#566B60]">{report.generated_by_name || "Authorized user"}</td>
                  <td className="py-3 text-right">
                    <button
                      type="button"
                      disabled={downloadingId === report.id}
                      onClick={() => void handleDownload(report)}
                      className="inline-flex min-h-8 items-center gap-1 rounded-[7px] border border-[#DCE3DF] bg-white px-3 text-xs font-semibold text-[#1B4332] hover:border-[#B84E10] hover:text-[#B84E10] disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      {downloadingId === report.id ? "Preparing…" : "Download"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
