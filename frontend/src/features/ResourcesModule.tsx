import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Droplets,
  Info,
  Plus,
  RefreshCw,
  ShieldAlert,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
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
import { AnomalyAIExplainer } from "./resources/AnomalyAIExplainer";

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

const PREVIEW_TELEMETRY = [
  { day: "Mon", water: 112, power: 146, upper: 158 },
  { day: "Tue", water: 118, power: 151, upper: 162 },
  { day: "Wed", water: 138, power: 159, upper: 165 },
  { day: "Thu", water: 124, power: 149, upper: 160 },
  { day: "Fri", water: 119, power: 154, upper: 162 },
  { day: "Sat", water: 98, power: 128, upper: 144 },
  { day: "Sun", water: 94, power: 121, upper: 140 },
];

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

  const [readingValue, setReadingValue] = useState("");
  const [recordedAt, setRecordedAt] = useState(nowLocalInputValue);
  const [isReset, setIsReset] = useState(false);
  const [submittingReading, setSubmittingReading] = useState(false);

  const [voidTargetId, setVoidTargetId] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState("");

  const [activeAnomalyId, setActiveAnomalyId] = useState<string | null>(null);
  const [explainAnomalyId, setExplainAnomalyId] = useState<string | null>(null);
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

  const readingChartData = useMemo(() => {
    return [...readings]
      .filter((r) => !r.voided_at && r.delta_value !== null)
      .reverse()
      .slice(-24)
      .map((r) => ({
        date: new Date(r.recorded_at).toLocaleDateString("en-KE", {
          month: "short",
          day: "numeric",
        }),
        delta: r.delta_value ?? 0,
      }));
  }, [readings]);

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
      <div className="eco-card border-[#F0C29E] bg-[#FFF4EB] p-6">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-[#B84E10]" aria-hidden="true" />
          <h2 className="font-display text-xl font-bold text-[#0C241B]">
            Restricted facilities view
          </h2>
        </div>
        <p className="mt-2 max-w-xl text-sm text-[#5B290F]">
          Water and electricity monitoring is restricted to Facilities Staff, Management, and
          Administrator accounts.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8E4] pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0C241B]">
            Water &amp; electricity <span className="text-[#1B4332]">monitoring</span>
          </h1>
          <p className="mt-1 text-sm text-[#566B60]">
            Log building meter readings, spot usage spikes, and track investigations.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusPill tone="coffee" label="Tiered forecasting" />
          {!isPreview && token ? (
            <button
              type="button"
              onClick={() => void loadWorkspace()}
              disabled={loading}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-xs font-semibold text-[#344A3F] transition-colors hover:border-[#B84E10] hover:text-[#B84E10] disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
              Refresh
            </button>
          ) : null}
        </div>
      </div>

      {/* Data readiness guide */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="eco-card p-4">
          <p className="text-xs font-semibold text-[#566B60]">Under 14 days</p>
          <p className="mt-1 font-display text-base font-bold text-[#0C241B]">Building history</p>
          <p className="mt-0.5 text-xs text-[#566B60]">Readings are saved without generating false alerts.</p>
        </div>
        <div className="eco-card border-[#F0C29E] bg-[#FFF4EB] p-4">
          <p className="text-xs font-semibold text-[#B84E10]">14 to 59 days</p>
          <p className="mt-1 font-display text-base font-bold text-[#0C241B]">Seasonal trend alerts</p>
          <p className="mt-0.5 text-xs text-[#5B290F]">Flags unusual spikes for physical inspection.</p>
        </div>
        <div className="eco-card border-[#C2DACB] bg-[#E8F3EC] p-4">
          <p className="text-xs font-semibold text-[#1B4332]">60 days or more</p>
          <p className="mt-1 font-display text-base font-bold text-[#0C241B]">Forecasting active</p>
          <p className="mt-0.5 text-xs text-[#344A3F]">Long-term consumption forecast compared to baseline.</p>
        </div>
      </div>

      {isPreview || !token ? (
        <div className="space-y-4">
          <div
            role="status"
            className="flex items-start gap-3 rounded-[10px] border border-[#E6C7AE] bg-[#FAF3ED] px-4 py-3 text-sm text-[#4A2E1F]"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
            <div>
              <span className="font-semibold text-[#3B2418]">Interactive preview chart.</span>{" "}
              Sign in with Facilities Staff, Management, or Administrator credentials to log real meter readings and inspect verified anomaly alerts.
            </div>
          </div>
          <div className="eco-card p-5">
            <h2 className="font-display text-base font-bold text-[#0C241B]">
              Sample daily utility trend (preview layout)
            </h2>
            <p className="text-xs text-[#566B60]">Water flow (m³), electricity (kWh), and upper threshold.</p>
            <div className="mt-4 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={PREVIEW_TELEMETRY} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="resWaterGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#1C6E8C" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#1C6E8C" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EDF1EE" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#566B60" }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: "#566B60" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, borderColor: "#DFE6E1", fontSize: 12 }} />
                  <Area type="monotone" dataKey="water" stroke="#1C6E8C" strokeWidth={2} fill="url(#resWaterGrad)" name="Water (m³)" animationDuration={700} animationEasing="ease-out" />
                  <Line type="monotone" dataKey="power" stroke="#B84E10" strokeWidth={2.5} dot={{ r: 3 }} name="Power (kWh)" animationDuration={750} animationEasing="ease-out" />
                  <Line type="monotone" dataKey="upper" stroke="#1B4332" strokeDasharray="5 4" strokeWidth={1.5} dot={false} name="95% upper bound" animationDuration={650} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      ) : (
        <>
          {error ? (
            <div role="alert" className="eco-card border-[#E6B993] bg-[#FFF4EB] px-4 py-3 text-sm text-[#7A3109]">
              {error}
            </div>
          ) : null}

          {notice ? (
            <div role="status" className="eco-card flex items-center gap-2 border-[#C2DACB] bg-[#E8F3EC] px-4 py-3 text-sm text-[#143628]">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1B4332]" aria-hidden="true" />
              <span>{notice}</span>
            </div>
          ) : null}

          {forecast?.contains_synthetic_data ? <SyntheticDataBanner active /> : null}

          {loading && meters.length === 0 ? (
            <p className="text-sm text-[#566B60]">Loading campus meters and anomalies…</p>
          ) : meters.length === 0 ? (
            <EmptyDataState
              title="No campus meters registered yet"
              description="Add campus water or electricity meters to begin logging readings and viewing trends."
            />
          ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="space-y-5 lg:col-span-5">
                <section className="eco-card p-5">
                  <label htmlFor="meter-selector" className="block text-xs font-semibold text-[#344A3F]">
                    Active meter
                  </label>
                  <select
                    id="meter-selector"
                    value={selectedMeterId}
                    onChange={(e) => setSelectedMeterId(e.target.value)}
                    className="mt-2 min-h-11 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm font-medium text-[#0C241B] focus:border-[#B84E10] focus:outline-none"
                  >
                    {meters.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} — {m.label} ({m.utility_type}, {m.unit})
                      </option>
                    ))}
                  </select>

                  {selectedMeter ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[#566B60]">
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#DCE3DF] bg-[#F7F9F8] px-2.5 py-1 font-medium text-[#0C241B]">
                        {selectedMeter.utility_type === "water" ? (
                          <Droplets className="h-3.5 w-3.5 text-[#1C6E8C]" aria-hidden="true" />
                        ) : (
                          <Zap className="h-3.5 w-3.5 text-[#B84E10]" aria-hidden="true" />
                        )}
                        {selectedMeter.utility_type}
                      </span>
                      <span>Kind: {selectedMeter.reading_kind}</span>
                      <span>Unit: {selectedMeter.unit}</span>
                    </div>
                  ) : null}

                  {forecast ? (
                    <div className="mt-4 rounded-[10px] border border-[#E2E8E4] bg-[#F7F9F8] p-3.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0C241B]">
                          History: {forecast.history_days} day(s)
                        </span>
                        <StatusPill
                          tone={forecast.status === "ok" ? "forest" : "muted"}
                          label={forecast.model_name || forecast.tier || forecast.status}
                        />
                      </div>
                      <p className="mt-2 leading-relaxed text-[#566B60]">{forecast.note}</p>
                    </div>
                  ) : null}
                </section>

                {canWrite && selectedMeter ? (
                  <form
                    onSubmit={(e) => void handleLogReading(e)}
                    className="eco-card space-y-4 p-5"
                  >
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#0C241B]">
                      <Plus className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
                      <span>Log manual reading</span>
                    </div>
                    <div>
                      <label htmlFor="reading-value" className="block text-xs font-medium text-[#344A3F]">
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
                        className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B] focus:border-[#B84E10] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="reading-timestamp" className="block text-xs font-medium text-[#344A3F]">
                        Recorded at
                      </label>
                      <input
                        id="reading-timestamp"
                        type="datetime-local"
                        required
                        value={recordedAt}
                        onChange={(e) => setRecordedAt(e.target.value)}
                        className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B] focus:border-[#B84E10] focus:outline-none"
                      />
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-[#344A3F]">
                      <input
                        type="checkbox"
                        checked={isReset}
                        onChange={(e) => setIsReset(e.target.checked)}
                        className="h-4 w-4 accent-[#B84E10]"
                      />
                      <span>Meter was replaced or reset</span>
                    </label>
                    <button
                      type="submit"
                      disabled={submittingReading}
                      className="min-h-10 w-full rounded-[8px] bg-[#B84E10] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#9E3F0B] disabled:opacity-60"
                    >
                      {submittingReading ? "Saving reading…" : "Save meter reading"}
                    </button>
                  </form>
                ) : null}
              </div>

              <section className="space-y-5 lg:col-span-7">
                {readingChartData.length > 0 ? (
                  <div className="eco-card p-5">
                    <h2 className="font-display text-base font-bold text-[#0C241B]">
                      Consumption delta trend ({selectedMeter?.unit})
                    </h2>
                    <div className="mt-3 h-52 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={readingChartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                          <defs>
                            <linearGradient id="meterDeltaGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#1B4332" stopOpacity={0.25} />
                              <stop offset="95%" stopColor="#1B4332" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#EDF1EE" vertical={false} />
                          <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#566B60" }} axisLine={false} tickLine={false} />
                          <YAxis tick={{ fontSize: 10, fill: "#566B60" }} axisLine={false} tickLine={false} />
                          <Tooltip contentStyle={{ borderRadius: 8, fontSize: 12 }} />
                          <Area type="monotone" dataKey="delta" stroke="#1B4332" strokeWidth={2} fill="url(#meterDeltaGrad)" animationDuration={700} animationEasing="ease-out" />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                ) : null}

                <div className="eco-card p-5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#0C241B]">
                      <Activity className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
                      <span>Reading history</span>
                    </div>
                    <span className="text-xs text-[#566B60]">
                      {detailLoading ? "Updating…" : `${readings.length} record(s)`}
                    </span>
                  </div>

                  {readings.length === 0 ? (
                    <p className="mt-4 text-sm text-[#566B60]">
                      No meter readings logged yet for this meter.
                    </p>
                  ) : (
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-[#E2E8E4] text-[#52645A]">
                            <th className="py-2 pr-3 font-semibold">Recorded (EAT)</th>
                            <th className="py-2 pr-3 font-semibold">Value</th>
                            <th className="py-2 pr-3 font-semibold">Delta</th>
                            <th className="py-2 pr-3 font-semibold">Source</th>
                            <th className="py-2 font-semibold">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EDF1EE]">
                          {readings.map((r) => (
                            <tr key={r.id} className={r.voided_at ? "opacity-55" : ""}>
                              <td className="py-2.5 pr-3 text-[#0C241B]">{formatDateTime(r.recorded_at)}</td>
                              <td className="py-2.5 pr-3 font-medium text-[#0C241B] tabular-nums">
                                {r.value.toLocaleString("en-US")} {selectedMeter?.unit}
                              </td>
                              <td className="py-2.5 pr-3 text-[#566B60] tabular-nums">
                                {r.delta_value !== null
                                  ? `${r.delta_value.toLocaleString("en-US")} ${selectedMeter?.unit}`
                                  : "—"}
                              </td>
                              <td className="py-2.5 pr-3 text-[#566B60]">{r.source_type}</td>
                              <td className="py-2.5">
                                {r.voided_at ? (
                                  <span title={r.void_reason || undefined} className="text-[#9E3F0B]">
                                    Voided
                                  </span>
                                ) : canWrite ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setVoidTargetId(r.id);
                                      setVoidReason("");
                                    }}
                                    className="font-semibold text-[#B84E10] hover:underline"
                                  >
                                    Void
                                  </button>
                                ) : (
                                  <span className="text-[#1B4332]">Active</span>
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
                      className="mt-4 flex flex-wrap items-end gap-2 rounded-[10px] border border-[#E6B993] bg-[#FFF4EB] p-3.5"
                    >
                      <div className="min-w-[200px] flex-1">
                        <label htmlFor="void-reason" className="block text-xs font-medium text-[#3B2418]">
                          Void reason (minimum 4 characters)
                        </label>
                        <input
                          id="void-reason"
                          required
                          minLength={4}
                          value={voidReason}
                          onChange={(e) => setVoidReason(e.target.value)}
                          placeholder="e.g. Transposed digit on clipboard"
                          className="mt-1 min-h-9 w-full rounded-[7px] border border-[#DCE3DF] bg-white px-3 text-xs text-[#0C241B]"
                        />
                      </div>
                      <button
                        type="submit"
                        className="min-h-9 rounded-[7px] bg-[#B84E10] px-3 text-xs font-semibold text-white"
                      >
                        Confirm void
                      </button>
                      <button
                        type="button"
                        onClick={() => setVoidTargetId(null)}
                        className="min-h-9 rounded-[7px] border border-[#DCE3DF] bg-white px-3 text-xs text-[#344A3F]"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : null}
                </div>
              </section>
            </div>
          )}

          <section className="eco-card border-[#DEC8B7] bg-[#FAF5F0] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#3B2418]">
                <AlertTriangle className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
                <span>Anomaly investigation queue</span>
              </div>
              <span className="text-xs text-[#5E4535]">
                Anomalies trigger investigation — never automatic proof of a leak.
              </span>
            </div>

            {anomalies.length === 0 ? (
              <p className="mt-4 text-sm text-[#5E4535]">
                No anomalies flagged yet. Detections appear automatically once a meter exceeds its 95% upper bound.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {anomalies.map((a) => (
                  <div key={a.id} className="rounded-[10px] border border-[#E5D6C8] bg-white p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-[#0C241B]">
                          {a.meter_code} ({a.meter_label}) · {a.bucket_date}
                        </p>
                        <p className="mt-1 text-xs text-[#344A3F]">
                          Observed: <strong>{a.observed_delta}</strong>
                          {a.expected_value !== null ? ` · Expected: ${a.expected_value}` : ""}
                          {a.upper_bound !== null ? ` · Upper bound: ${a.upper_bound}` : ""} · {a.detector_method}
                        </p>
                        <p className="mt-1 text-xs text-[#566B60]">{a.explanation}</p>
                        {a.investigation_note ? (
                          <p className="mt-2 text-xs font-medium text-[#3B2418]">Note: {a.investigation_note}</p>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusPill tone={ANOMALY_STATUS_TONES[a.anomaly_status]} label={ANOMALY_STATUS_LABELS[a.anomaly_status]} />
                        {canWrite ? (
                          <button
                            type="button"
                            aria-expanded={explainAnomalyId === a.id}
                            onClick={() =>
                              setExplainAnomalyId(explainAnomalyId === a.id ? null : a.id)
                            }
                            className="rounded-[7px] border border-[#C2DACB] bg-[#E8F3EC] px-2.5 py-1 text-xs font-semibold text-[#1B4332] transition-colors hover:border-[#B84E10] hover:text-[#B84E10]"
                          >
                            {explainAnomalyId === a.id ? "Hide AI explanation" : "Explain with AI"}
                          </button>
                        ) : null}
                        {canWrite ? (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveAnomalyId(a.id);
                              setInvestigationNote(a.investigation_note || "");
                            }}
                            className="rounded-[7px] border border-[#F0C29E] bg-[#FFF4EB] px-2.5 py-1 text-xs font-semibold text-[#9E3F0B] hover:bg-[#B84E10] hover:text-white"
                          >
                            Update
                          </button>
                        ) : null}
                      </div>
                    </div>
                    {explainAnomalyId === a.id && token ? (
                      <AnomalyAIExplainer
                        token={token}
                        anomalyId={a.id}
                        onClose={() => setExplainAnomalyId(null)}
                      />
                    ) : null}

                    {activeAnomalyId === a.id ? (
                      <form
                        onSubmit={(e) => void handleInvestigate(e)}
                        className="mt-3 grid grid-cols-1 gap-2 border-t border-[#EDF1EE] pt-3 sm:grid-cols-12"
                      >
                        <select
                          value={decision}
                          onChange={(e) => setDecision(e.target.value as InvestigationDecision)}
                          className="min-h-9 rounded-[7px] border border-[#DCE3DF] bg-white px-2.5 text-xs text-[#0C241B] sm:col-span-3"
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
                          className="min-h-9 rounded-[7px] border border-[#DCE3DF] bg-white px-3 text-xs text-[#0C241B] sm:col-span-6"
                        />
                        <div className="flex gap-2 sm:col-span-3">
                          <button type="submit" className="min-h-9 flex-1 rounded-[7px] bg-[#B84E10] px-3 text-xs font-semibold text-white">
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveAnomalyId(null)}
                            className="min-h-9 rounded-[7px] border border-[#DCE3DF] bg-white px-3 text-xs text-[#344A3F]"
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
