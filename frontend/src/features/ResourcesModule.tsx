import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Droplets,
  Plus,
  RefreshCw,
  ShieldAlert,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError } from "../api/client";
import {
  fetchMeterForecast,
  fetchMeterReadings,
  fetchMeters,
  fetchResourceAnomalies,
  investigateResourceAnomaly,
  logMeterReading,
  voidMeterReading,
  type InvestigationDecision,
  type Meter,
  type MeterForecastResponse,
  type ResourceAnomaly,
  type ResourceReading,
} from "../api/resources";
import { useAuth } from "../auth/AuthContext";
import { EmptyDataState, StatusPill, SyntheticDataBanner } from "../components/ui";

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-KE", {
      timeZone: "Africa/Nairobi",
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

function nowLocalInputValue(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 16);
}

const ANOMALY_STATUS_LABELS: Record<ResourceAnomaly["anomaly_status"], string> = {
  open_investigation: "Open investigation",
  confirmed_issue: "Confirmed issue",
  false_positive: "False positive",
  resolved: "Resolved",
};

const ANOMALY_STATUS_TONES: Record<
  ResourceAnomaly["anomaly_status"],
  "burnt" | "coffee" | "forest" | "muted"
> = {
  open_investigation: "burnt",
  confirmed_issue: "burnt",
  false_positive: "muted",
  resolved: "forest",
};

export function ResourcesModule() {
  const { user } = useAuth();
  const token = user?.token ?? null;
  const isPreview = user?.previewOnly === true;
  const canRead =
    user?.role === "facilities_staff" || user?.role === "management" || user?.role === "admin";
  const canWrite = user?.role === "facilities_staff" || user?.role === "admin";

  const [meters, setMeters] = useState<Meter[]>([]);
  const [selectedMeterId, setSelectedMeterId] = useState<string>("");
  const [readings, setReadings] = useState<ResourceReading[]>([]);
  const [forecast, setForecast] = useState<MeterForecastResponse | null>(null);
  const [anomalies, setAnomalies] = useState<ResourceAnomaly[]>([]);
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Reading form state
  const [readingValue, setReadingValue] = useState("");
  const [recordedAt, setRecordedAt] = useState(nowLocalInputValue);
  const [isReset, setIsReset] = useState(false);
  const [submittingReading, setSubmittingReading] = useState(false);

  // Void form state
  const [voidTargetId, setVoidTargetId] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState("");

  // Anomaly investigation state
  const [activeAnomalyId, setActiveAnomalyId] = useState<string | null>(null);
  const [decision, setDecision] = useState<InvestigationDecision>("confirmed_issue");
  const [investigationNote, setInvestigationNote] = useState("");

  const loadWorkspace = useCallback(async () => {
    if (!token || isPreview || !canRead) return;
    setLoading(true);
    setError(null);
    try {
      const [meterList, anomalyList] = await Promise.all([
        fetchMeters(token),
        fetchResourceAnomalies(token),
      ]);
      setMeters(meterList);
      setAnomalies(anomalyList);
      setSelectedMeterId((prev) =>
        prev && meterList.some((m) => m.id === prev) ? prev : meterList[0]?.id ?? ""
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not reach the resources monitoring API."
      );
    } finally {
      setLoading(false);
    }
  }, [token, isPreview, canRead]);

  const loadMeterDetails = useCallback(
    async (meterId: string) => {
      if (!token || isPreview || !meterId) return;
      setDetailLoading(true);
      try {
        const [history, fc] = await Promise.all([
          fetchMeterReadings(token, meterId, 100),
          fetchMeterForecast(token, meterId),
        ]);
        setReadings(history);
        setForecast(fc);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load meter history or forecast.");
      } finally {
        setDetailLoading(false);
      }
    },
    [token, isPreview]
  );

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (selectedMeterId) {
      void loadMeterDetails(selectedMeterId);
    } else {
      setReadings([]);
      setForecast(null);
    }
  }, [selectedMeterId, loadMeterDetails]);

  const selectedMeter = meters.find((m) => m.id === selectedMeterId) ?? null;

  const handleLogReading = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !selectedMeter) return;
    const numeric = Number(readingValue);
    if (!Number.isFinite(numeric) || numeric < 0) {
      setError("Enter a valid non-negative meter reading value.");
      return;
    }
    setSubmittingReading(true);
    setError(null);
    setNotice(null);
    try {
      const iso = new Date(recordedAt).toISOString();
      const idempotencyKey = `${selectedMeter.id}:${iso}:${numeric}:${isReset ? "r" : "n"}`;
      const created = await logMeterReading(token, {
        meter_id: selectedMeter.id,
        recorded_at: iso,
        value: numeric,
        source_type: "manual",
        is_meter_reset: isReset,
        idempotency_key: idempotencyKey,
      });
      setReadingValue("");
      setIsReset(false);
      setRecordedAt(nowLocalInputValue());
      setNotice(
        created.idempotent_replay
          ? "Duplicate submission prevented — existing reading returned."
          : `Reading saved for ${selectedMeter.code} (${created.value} ${selectedMeter.unit}).`
      );
      await loadMeterDetails(selectedMeter.id);
      const updatedAnomalies = await fetchResourceAnomalies(token);
      setAnomalies(updatedAnomalies);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save meter reading.");
    } finally {
      setSubmittingReading(false);
    }
  };

  const handleVoidReading = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !voidTargetId || voidReason.trim().length < 4) return;
    setError(null);
    setNotice(null);
    try {
      await voidMeterReading(token, voidTargetId, voidReason.trim());
      setVoidTargetId(null);
      setVoidReason("");
      setNotice("Reading voided and recorded in the audit log.");
      if (selectedMeterId) await loadMeterDetails(selectedMeterId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not void reading.");
    }
  };

  const handleInvestigate = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !activeAnomalyId || investigationNote.trim().length < 3) return;
    setError(null);
    setNotice(null);
    try {
      await investigateResourceAnomaly(
        token,
        activeAnomalyId,
        decision,
        investigationNote.trim()
      );
      setActiveAnomalyId(null);
      setInvestigationNote("");
      setNotice("Anomaly investigation outcome saved.");
      const updated = await fetchResourceAnomalies(token);
      setAnomalies(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update anomaly status.");
    }
  };

  if (!canRead) {
    return (
      <div className="rounded-[8px] border border-[#E5884A] bg-[#B84E10] p-6 text-white">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-[#FFE3D1]" />
          <h2 className="font-display text-xl font-bold">
            Restricted facilities view (HTTP 403)
          </h2>
        </div>
        <p className="mt-2 max-w-xl text-sm text-[#FFF0E5]">
          Water and electricity monitoring is restricted to Facilities Staff, Management, and
          Administrator accounts.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B624A] pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            Water and electricity monitoring
          </h2>
          <p className="mt-1 text-sm text-[#B7CBC0]">
            Manual meter entry with idempotency protection, Africa/Nairobi buckets, and tiered
            statistical anomaly detection.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusPill tone="coffee" label="Tiered forecasting" />
          {!isPreview && token ? (
            <button
              type="button"
              onClick={() => void loadWorkspace()}
              disabled={loading}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border border-[#2B624A] bg-[#143628] px-3 text-xs font-semibold text-white transition-colors hover:border-[#E87A33] disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          ) : null}
        </div>
      </div>

      {/* Tier explanation cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
          <p className="text-xs font-medium text-[#B7CBC0]">Less than 14 days</p>
          <p className="mt-1 font-display text-lg font-bold text-white">Insufficient history</p>
          <p className="mt-1 text-xs text-[#B7CBC0]">No synthetic curve or false alert generated.</p>
        </div>
        <div className="rounded-[8px] border border-[#E5884A] bg-[#B84E10] p-5 text-white">
          <p className="text-xs font-medium text-[#FFE3D1]">14 to 59 days</p>
          <p className="mt-1 font-display text-lg font-bold text-white">AutoETS / SeasonalNaive</p>
          <p className="mt-1 text-xs text-[#FFF0E5]">
            95% prediction intervals flag spikes for investigation.
          </p>
        </div>
        <div className="rounded-[8px] border border-[#6B4531] bg-[#3B2418] p-5">
          <p className="text-xs font-medium text-[#F6B384]">60 days or more</p>
          <p className="mt-1 font-display text-lg font-bold text-white">XGBoost + SHAP</p>
          <p className="mt-1 text-xs text-[#EADBD0]">
            Benchmarked strictly against SeasonalNaive baseline.
          </p>
        </div>
      </div>

      {isPreview || !token ? (
        <EmptyDataState
          title="Live resource monitoring requires a signed-in account"
          description="You are browsing a preview workspace, which has no campus identity attached. Sign in with Facilities Staff, Management, or Administrator credentials to view meters, log readings, and investigate anomalies."
        />
      ) : (
        <>
          {error ? (
            <div
              role="alert"
              className="rounded-[8px] border border-[#E5884A] bg-[#29170E] px-4 py-3 text-sm text-[#FFCAA5]"
            >
              {error}
            </div>
          ) : null}

          {notice ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-[8px] border border-[#2B624A] bg-[#143628] px-4 py-3 text-sm text-[#EDF3EF]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#E87A33]" />
              <span>{notice}</span>
            </div>
          ) : null}

          {forecast?.contains_synthetic_data ? <SyntheticDataBanner active /> : null}

          {loading && meters.length === 0 ? (
            <p className="text-sm text-[#B7CBC0]">Loading campus meters and anomalies…</p>
          ) : meters.length === 0 ? (
            <EmptyDataState
              title="No campus meters registered yet"
              description="Register water or electricity meters via /api/resources/meters before logging readings or generating consumption forecasts."
            />
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left: Meter selector & reading entry */}
              <div className="space-y-5 lg:col-span-5">
                <section className="rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
                  <label
                    htmlFor="meter-selector"
                    className="block text-xs font-semibold uppercase tracking-wide text-[#B7CBC0]"
                  >
                    Active meter
                  </label>
                  <select
                    id="meter-selector"
                    value={selectedMeterId}
                    onChange={(e) => setSelectedMeterId(e.target.value)}
                    className="mt-2 min-h-11 w-full rounded-[6px] border border-[#2B624A] bg-[#0C241B] px-3 text-sm font-medium text-white focus:border-[#E87A33] focus:outline-none"
                  >
                    {meters.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} — {m.label} ({m.utility_type}, {m.unit})
                      </option>
                    ))}
                  </select>

                  {selectedMeter ? (
                    <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-[#B7CBC0]">
                      <span className="inline-flex items-center gap-1 rounded-[4px] border border-[#2B624A] bg-[#0C241B] px-2 py-1 text-white">
                        {selectedMeter.utility_type === "water" ? (
                          <Droplets className="h-3.5 w-3.5 text-[#E87A33]" />
                        ) : (
                          <Zap className="h-3.5 w-3.5 text-[#E87A33]" />
                        )}
                        {selectedMeter.utility_type}
                      </span>
                      <span>Kind: {selectedMeter.reading_kind}</span>
                      <span>Unit: {selectedMeter.unit}</span>
                    </div>
                  ) : null}

                  {forecast ? (
                    <div className="mt-4 rounded-[6px] border border-[#2B624A] bg-[#0C241B] p-3.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white">
                          History: {forecast.history_days} day(s)
                        </span>
                        <StatusPill
                          tone={forecast.status === "ok" ? "forest" : "muted"}
                          label={forecast.model_name || forecast.tier || forecast.status}
                        />
                      </div>
                      <p className="mt-2 leading-relaxed text-[#B7CBC0]">{forecast.note}</p>
                    </div>
                  ) : null}
                </section>

                {canWrite && selectedMeter ? (
                  <form
                    onSubmit={(e) => void handleLogReading(e)}
                    className="space-y-4 rounded-[8px] border border-[#6B4531] bg-[#3B2418] p-5"
                  >
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      <Plus className="h-4 w-4 text-[#E87A33]" />
                      <span>Log manual reading</span>
                    </div>
                    <div>
                      <label
                        htmlFor="reading-value"
                        className="block text-xs font-medium text-[#EADBD0]"
                      >
                        Reading value ({selectedMeter.unit})
                      </label>
                      <input
                        id="reading-value"
                        type="number"
                        step="any"
                        min="0"
                        required
                        value={readingValue}
                        onChange={(e) => setReadingValue(e.target.value)}
                        placeholder={`Enter ${selectedMeter.reading_kind} value`}
                        className="mt-1 min-h-10 w-full rounded-[6px] border border-[#6B4531] bg-[#29170E] px-3 text-sm text-white focus:border-[#E87A33] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="reading-timestamp"
                        className="block text-xs font-medium text-[#EADBD0]"
                      >
                        Recorded at
                      </label>
                      <input
                        id="reading-timestamp"
                        type="datetime-local"
                        required
                        value={recordedAt}
                        onChange={(e) => setRecordedAt(e.target.value)}
                        className="mt-1 min-h-10 w-full rounded-[6px] border border-[#6B4531] bg-[#29170E] px-3 text-sm text-white focus:border-[#E87A33] focus:outline-none"
                      />
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-[#EADBD0]">
                      <input
                        type="checkbox"
                        checked={isReset}
                        onChange={(e) => setIsReset(e.target.checked)}
                        className="accent-[#E87A33]"
                      />
                      <span>Meter was replaced or reset (allow lower cumulative value)</span>
                    </label>
                    <button
                      type="submit"
                      disabled={submittingReading}
                      className="min-h-10 w-full rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#CF5E18] disabled:opacity-60"
                    >
                      {submittingReading ? "Saving reading…" : "Save meter reading"}
                    </button>
                  </form>
                ) : null}
              </div>

              {/* Right: History table */}
              <section className="rounded-[8px] border border-[#2B624A] bg-[#143628] p-5 lg:col-span-7">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Activity className="h-4 w-4 text-[#E87A33]" />
                    <span>Reading history</span>
                  </div>
                  <span className="text-xs text-[#B7CBC0]">
                    {detailLoading ? "Updating…" : `${readings.length} record(s)`}
                  </span>
                </div>

                {readings.length === 0 ? (
                  <p className="mt-4 text-sm text-[#B7CBC0]">
                    No meter readings logged yet for this meter.
                  </p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#2B624A] text-[#B7CBC0]">
                          <th className="py-2 pr-3 font-medium">Recorded (EAT)</th>
                          <th className="py-2 pr-3 font-medium">Value</th>
                          <th className="py-2 pr-3 font-medium">Delta</th>
                          <th className="py-2 pr-3 font-medium">Source</th>
                          <th className="py-2 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#2B624A]/60">
                        {readings.map((r) => (
                          <tr key={r.id} className={r.voided_at ? "opacity-60" : ""}>
                            <td className="py-2.5 pr-3 text-white">
                              {formatDateTime(r.recorded_at)}
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-white">
                              {r.value.toLocaleString("en-US")} {selectedMeter?.unit}
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-[#B7CBC0]">
                              {r.delta_value !== null
                                ? `${r.delta_value.toLocaleString("en-US")} ${selectedMeter?.unit}`
                                : "—"}
                            </td>
                            <td className="py-2.5 pr-3 text-[#B7CBC0]">{r.source_type}</td>
                            <td className="py-2.5">
                              {r.voided_at ? (
                                <span
                                  title={r.void_reason || undefined}
                                  className="text-[#FFCAA5]"
                                >
                                  Voided
                                </span>
                              ) : canWrite ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setVoidTargetId(r.id);
                                    setVoidReason("");
                                  }}
                                  className="text-[#E87A33] underline-offset-2 hover:underline"
                                >
                                  Void
                                </button>
                              ) : (
                                <span className="text-[#B7CBC0]">Active</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {voidTargetId ? (
                  <form
                    onSubmit={(e) => void handleVoidReading(e)}
                    className="mt-4 flex flex-wrap items-end gap-2 rounded-[6px] border border-[#E5884A] bg-[#29170E] p-3"
                  >
                    <div className="min-w-[200px] flex-1">
                      <label
                        htmlFor="void-reason"
                        className="block text-xs font-medium text-[#EADBD0]"
                      >
                        Void reason (minimum 4 characters)
                      </label>
                      <input
                        id="void-reason"
                        required
                        minLength={4}
                        value={voidReason}
                        onChange={(e) => setVoidReason(e.target.value)}
                        placeholder="e.g. Transposed digit on clipboard"
                        className="mt-1 min-h-9 w-full rounded-[6px] border border-[#6B4531] bg-[#0C241B] px-3 text-xs text-white focus:border-[#E87A33] focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      className="min-h-9 rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-3 text-xs font-semibold text-white"
                    >
                      Confirm void
                    </button>
                    <button
                      type="button"
                      onClick={() => setVoidTargetId(null)}
                      className="min-h-9 rounded-[6px] border border-[#6B4531] px-3 text-xs text-[#EADBD0]"
                    >
                      Cancel
                    </button>
                  </form>
                ) : null}
              </section>
            </div>
          )}

          {/* Persisted Anomaly Investigation Queue */}
          <section className="rounded-[8px] border border-[#6B4531] bg-[#3B2418] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <AlertTriangle className="h-4 w-4 text-[#E87A33]" />
                <span>Anomaly investigation queue</span>
              </div>
              <span className="text-xs text-[#EADBD0]">
                Anomalies trigger investigation — never treated as automatic proof of a leak.
              </span>
            </div>

            {anomalies.length === 0 ? (
              <p className="mt-4 text-sm text-[#EADBD0]">
                No anomalies flagged yet. Detections appear automatically once a meter reaches
                sufficient history and spikes exceed the 95% upper bound.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {anomalies.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-[6px] border border-[#6B4531] bg-[#29170E] p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-white">
                          {a.meter_code} ({a.meter_label}) · {a.bucket_date}
                        </p>
                        <p className="mt-1 text-xs text-[#EADBD0]">
                          Observed: <strong className="text-white">{a.observed_delta}</strong>
                          {a.expected_value !== null ? ` · Expected: ${a.expected_value}` : ""}
                          {a.upper_bound !== null ? ` · Upper bound: ${a.upper_bound}` : ""} ·{" "}
                          {a.detector_method}
                        </p>
                        <p className="mt-1 text-xs text-[#B7CBC0]">{a.explanation}</p>
                        {a.investigation_note ? (
                          <p className="mt-2 text-xs text-[#FFE3D1]">
                            Note: {a.investigation_note}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusPill
                          tone={ANOMALY_STATUS_TONES[a.anomaly_status]}
                          label={ANOMALY_STATUS_LABELS[a.anomaly_status]}
                        />
                        {canWrite ? (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveAnomalyId(a.id);
                              setInvestigationNote(a.investigation_note || "");
                            }}
                            className="rounded-[5px] border border-[#E5884A] px-2.5 py-1 text-xs font-semibold text-[#FFE3D1] hover:bg-[#B84E10]"
                          >
                            Update
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {activeAnomalyId === a.id ? (
                      <form
                        onSubmit={(e) => void handleInvestigate(e)}
                        className="mt-3 grid grid-cols-1 gap-2 border-t border-[#6B4531] pt-3 sm:grid-cols-12"
                      >
                        <select
                          value={decision}
                          onChange={(e) => setDecision(e.target.value as InvestigationDecision)}
                          className="min-h-9 rounded-[6px] border border-[#6B4531] bg-[#0C241B] px-2.5 text-xs text-white sm:col-span-3"
                        >
                          <option value="confirmed_issue">Confirmed issue</option>
                          <option value="false_positive">False positive</option>
                          <option value="resolved">Resolved</option>
                        </select>
                        <input
                          required
                          minLength={3}
                          value={investigationNote}
                          onChange={(e) => setInvestigationNote(e.target.value)}
                          placeholder="Brief field finding or action taken"
                          className="min-h-9 rounded-[6px] border border-[#6B4531] bg-[#0C241B] px-3 text-xs text-white sm:col-span-6"
                        />
                        <div className="flex gap-2 sm:col-span-3">
                          <button
                            type="submit"
                            className="min-h-9 flex-1 rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-3 text-xs font-semibold text-white"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveAnomalyId(null)}
                            className="min-h-9 rounded-[6px] border border-[#6B4531] px-3 text-xs text-[#EADBD0]"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
