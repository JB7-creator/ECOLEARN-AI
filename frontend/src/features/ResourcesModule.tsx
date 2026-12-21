import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Activity,
  AlertTriangle,
  Droplets,
  Eye,
  Gauge,
  Plus,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  X,
  Zap,
} from "lucide-react";
import {
  Area,
  Bar,
  BarChart,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TooltipProps } from "recharts";
import { ApiError, type UserRole } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import {
  createMeter,
  createReading,
  fetchAnomalies,
  fetchBuildings,
  fetchForecast,
  fetchMeters,
  fetchReadings,
  investigateAnomaly,
  voidReading,
  type AnomalyOutcome,
  type AnomalyStatus,
  type Building,
  type ForecastResponse,
  type ForecastStatus,
  type Meter,
  type Reading,
  type ReadingKind,
  type ReadingMutationResponse,
  type ReadingQueryParams,
  type ReadingSourceType,
  type ResourceAnomaly,
  type UtilityType,
} from "../api/resources";
import {
  EmptyDataState,
  StatusPill,
  SyntheticDataBanner,
  TraceabilityLine,
} from "../components/ui";

/* ------------------------------------------------------------------ */
/* Constants                                                            */
/* ------------------------------------------------------------------ */

/** Backend contract: WRITE endpoints reject every other role with 403.
 *  Management is deliberately read-only monitoring. */
const WRITE_ROLES: ReadonlySet<UserRole> = new Set(["facilities_staff", "admin"]);

/** Campus timezone is Africa/Nairobi: fixed UTC+3, no DST. */
const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000;
const READING_LIMIT = 1000;
const FORECAST_HISTORY_DAYS = 30;

const WATER_BAR_COLOR = "#3B8F6A";
const ELECTRICITY_BAR_COLOR = "#E87A33";
const FORECAST_LINE_COLOR = "#FFCAA5";
const BAND_FILL = "#E87A33";
const SEASONAL_NAIVE_COLOR = "#B7CBC0";

const TOOLTIP_STYLE = {
  backgroundColor: "#29170E",
  border: "1px solid #E87A33",
  borderRadius: "6px",
  color: "#FFFFFF",
  fontSize: "12px",
};

type RangeKey = 7 | 30 | 90 | "all";

const RANGE_OPTIONS: { key: RangeKey; label: string }[] = [
  { key: 7, label: "7 days" },
  { key: 30, label: "30 days" },
  { key: 90, label: "90 days" },
  { key: "all", label: "All" },
];

type PillTone = "forest" | "coffee" | "burnt" | "muted";

interface PillState {
  tone: PillTone;
  label: string;
}

/** Per-section error capture: status lets the UI distinguish 401 (session
 *  expired) from 403 (role) from a network failure (status null). */
interface SectionError {
  message: string;
  status: number | null;
}

const ANOMALY_LABELS: Record<AnomalyStatus, string> = {
  open_investigation: "Open investigation",
  confirmed_issue: "Confirmed issue",
  false_positive: "False positive",
  resolved: "Resolved",
};

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

/** Daily bucket key in Africa/Nairobi: shift the instant +3h, then take the
 *  UTC calendar date of the shifted instant (fixed offset, no DST). */
function nairobiDayKey(iso: string): string {
  return new Date(new Date(iso).getTime() + NAIROBI_OFFSET_MS).toISOString().slice(0, 10);
}

function formatNairobiDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date)} EAT`;
}

/** Current Nairobi wall-clock time formatted for a datetime-local input. */
function nowNairobiInputValue(): string {
  return new Date(Date.now() + NAIROBI_OFFSET_MS).toISOString().slice(0, 16);
}

/** A datetime-local value is Nairobi wall-clock time; convert to a UTC ISO
 *  instant with the explicit +03:00 offset. */
function nairobiInputToIso(input: string): string | null {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2})?$/.exec(input);
  if (!match) return null;
  const date = new Date(`${match[1]}:00+03:00`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function formatDayKey(dayKey: string): string {
  const date = new Date(`${dayKey}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return dayKey;
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function shortDayLabel(dayKey: string): string {
  const date = new Date(`${dayKey}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return dayKey;
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  return value.toLocaleString("en-US", { maximumFractionDigits: 3 });
}

function toSectionError(err: unknown, fallback: string): SectionError {
  if (err instanceof ApiError) {
    return { message: err.message || fallback, status: err.status };
  }
  return { message: err instanceof Error ? err.message : fallback, status: null };
}

function forecastStatusPill(status: ForecastStatus): PillState {
  if (status === "ml_ready") return { tone: "coffee", label: "Forecast: ML ready" };
  if (status === "statistical_baseline") {
    return { tone: "forest", label: "Forecast: statistical baseline" };
  }
  return { tone: "muted", label: "Forecast: insufficient history" };
}

function sourcePill(source: ReadingSourceType): PillState {
  if (source === "synthetic_demo") return { tone: "burnt", label: "Demo seed" };
  if (source === "iot") return { tone: "forest", label: "IoT" };
  return { tone: "muted", label: "Manual" };
}

function anomalyTone(status: AnomalyStatus): PillTone {
  if (status === "open_investigation") return "burnt";
  if (status === "confirmed_issue") return "coffee";
  if (status === "resolved") return "forest";
  return "muted";
}

const inputClassName =
  "mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-2 text-sm text-white disabled:opacity-60";
const filterButtonClassName = (active: boolean) =>
  `rounded-[5px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
    active
      ? "border-[#E5884A] bg-[#B84E10] text-white"
      : "border-[#2B624A] bg-[#143628] text-[#B7CBC0] hover:text-white"
  }`;

/* ------------------------------------------------------------------ */
/* Shared building blocks                                               */
/* ------------------------------------------------------------------ */

function SectionErrorCard({
  title,
  error,
  onRetry,
}: {
  title: string;
  error: SectionError;
  onRetry: () => void;
}) {
  let hint: string;
  if (error.status === 401) {
    hint = "Your session has expired. Sign out, sign in again, then retry.";
  } else if (error.status === 403) {
    hint =
      "Your campus role is not authorized for this data. Water & power monitoring is limited to facilities staff, management, and administrators.";
  } else if (error.status === null) {
    hint = "The EcoLearn API could not be reached. Check your connection and retry.";
  } else {
    hint = "The API rejected or failed this request. Retry, or contact an administrator if it persists.";
  }
  return (
    <div role="alert" className="rounded-[8px] border border-[#E5884A] bg-[#29170E] p-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-white">
        <ShieldAlert className="h-4 w-4 shrink-0 text-[#E87A33]" aria-hidden="true" />
        <span>{title}</span>
      </div>
      <p className="mt-1.5 break-words text-sm text-[#FFCAA5]">{error.message}</p>
      <p className="mt-1 text-xs leading-relaxed text-[#EADBD0]">{hint}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-[5px] border border-[#E5884A] bg-[#B84E10] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#9E3F0B]"
      >
        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
        Retry
      </button>
    </div>
  );
}

function SkeletonBlock({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div
      role="status"
      aria-busy="true"
      className="rounded-[8px] border border-[#2B624A] bg-[#143628] p-5"
    >
      <p className="text-sm text-[#B7CBC0]">{label}</p>
      <div className="mt-3 space-y-2" aria-hidden="true">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="h-9 animate-pulse rounded-[5px] bg-[#2B624A]/50" />
        ))}
      </div>
    </div>
  );
}

function WorkspaceHeader({ pill }: { pill: PillState | null }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B624A] pb-4">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">
          Water & electricity monitoring
        </h2>
        <p className="mt-1 text-sm text-[#B7CBC0]">
          Facility meter readings, tiered consumption forecasts, and anomaly investigations. All
          times shown in Africa/Nairobi (UTC+3).
        </p>
      </div>
      {pill ? (
        <StatusPill tone={pill.tone} label={pill.label} />
      ) : (
        <StatusPill tone="muted" label="Awaiting live session" />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Meter directory (left column)                                        */
/* ------------------------------------------------------------------ */

function MeterListItem({
  meter,
  selected,
  onSelect,
}: {
  meter: Meter;
  selected: boolean;
  onSelect: (meterId: string) => void;
}) {
  const isWater = meter.utility_type === "water";
  return (
    <li>
      <button
        type="button"
        aria-pressed={selected}
        onClick={() => onSelect(meter.id)}
        className={`w-full rounded-[6px] border px-3 py-2.5 text-left transition-colors ${
          selected
            ? "border-[#E5884A] bg-[#B84E10]/20"
            : "border-[#2B624A] bg-[#0C241B] hover:border-[#E87A33]"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-white">
            {isWater ? (
              <Droplets className="h-4 w-4 shrink-0 text-[#3B8F6A]" aria-hidden="true" />
            ) : (
              <Zap className="h-4 w-4 shrink-0 text-[#E87A33]" aria-hidden="true" />
            )}
            <code className="truncate text-xs">{meter.code}</code>
          </span>
          <span
            className={`shrink-0 rounded-[4px] border px-1.5 py-0.5 text-[10px] font-semibold ${
              meter.is_active
                ? "border-[#2B624A] bg-[#1B4332] text-white"
                : "border-[#2B624A] bg-[#0C241B] text-[#B7CBC0]"
            }`}
          >
            {meter.is_active ? "Active" : "Inactive"}
          </span>
        </div>
        <p className="mt-1 truncate text-xs text-[#EADBD0]">{meter.label}</p>
        <p className="mt-1 text-[11px] text-[#B7CBC0]">
          {meter.unit} ·{" "}
          {meter.reading_kind === "cumulative" ? "Cumulative register" : "Interval delta"}
        </p>
      </button>
    </li>
  );
}

function RegisterMeterForm({
  token,
  onCreated,
  onCancel,
}: {
  token: string;
  onCreated: (meterId: string) => void;
  onCancel: () => void;
}) {
  const [buildings, setBuildings] = useState<Building[] | null>(null);
  const [buildingsLoading, setBuildingsLoading] = useState(true);
  const [buildingsError, setBuildingsError] = useState<SectionError | null>(null);
  const [buildingsReload, setBuildingsReload] = useState(0);
  const [buildingId, setBuildingId] = useState("");
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [utilityType, setUtilityType] = useState<UtilityType>("water");
  const [unit, setUnit] = useState("m3");
  const [readingKind, setReadingKind] = useState<ReadingKind>("cumulative");
  const [fieldErrors, setFieldErrors] = useState<string[]>([]);
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setBuildingsLoading(true);
    setBuildingsError(null);
    fetchBuildings(token)
      .then((rows) => {
        if (!cancelled) {
          setBuildings(rows);
          setBuildingsLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setBuildings(null);
          setBuildingsError(toSectionError(err, "Could not load campus buildings."));
          setBuildingsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, buildingsReload]);

  // Units are constrained by utility type: water → m3 | L, electricity → kWh.
  const unitOptions =
    utilityType === "water"
      ? [
          { value: "m3", label: "m³ — cubic metres" },
          { value: "L", label: "L — litres" },
        ]
      : [{ value: "kWh", label: "kWh — kilowatt-hours" }];

  const changeUtility = (next: UtilityType) => {
    setUtilityType(next);
    setUnit(next === "water" ? "m3" : "kWh");
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setServerError(null);
    const errors: string[] = [];
    if (!buildingId) errors.push("Select the building where the meter is installed.");
    if (code.trim() === "") errors.push("Meter code is required.");
    if (label.trim() === "") errors.push("Meter label is required.");
    setFieldErrors(errors);
    if (errors.length > 0) return;

    setSubmitting(true);
    try {
      const created = await createMeter(token, {
        building_id: buildingId,
        code: code.trim(),
        label: label.trim(),
        utility_type: utilityType,
        unit,
        reading_kind: readingKind,
      });
      onCreated(created.id);
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "Could not register the meter.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="mt-3 space-y-3 rounded-[6px] border border-[#E5884A] bg-[#0C241B] p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-white">Register a meter</p>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Close register meter form"
          className="rounded-[4px] border border-[#2B624A] bg-[#143628] p-1.5 text-[#B7CBC0] transition-colors hover:border-[#E87A33] hover:text-white"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {buildingsLoading ? (
        <p role="status" className="text-xs text-[#B7CBC0]">
          Loading campus buildings…
        </p>
      ) : buildingsError ? (
        <div role="alert" className="rounded-[5px] border border-[#E5884A] bg-[#3B2418] px-3 py-2 text-xs text-[#FFE3D1]">
          <p>{buildingsError.message}</p>
          <button
            type="button"
            onClick={() => setBuildingsReload((value) => value + 1)}
            className="mt-1.5 inline-flex items-center gap-1 rounded-[4px] border border-[#E5884A] bg-[#B84E10] px-2 py-1 text-[11px] font-semibold text-white"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : buildings && buildings.length === 0 ? (
        <p className="rounded-[5px] border border-dashed border-[#6B4531] bg-[#29170E] px-3 py-2 text-xs text-[#FFE3D1]">
          The organisation API returned no campus buildings. A building must exist before a meter
          can be registered.
        </p>
      ) : (
        <label className="block text-xs font-medium text-[#B7CBC0]">
          Building
          <select
            value={buildingId}
            onChange={(event) => setBuildingId(event.target.value)}
            className={inputClassName}
          >
            <option value="">Select a building…</option>
            {(buildings ?? []).map((building) => (
              <option key={building.id} value={building.id}>
                {building.code} — {building.name}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="block text-xs font-medium text-[#B7CBC0]">
        Meter code
        <input
          type="text"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          placeholder="e.g. ADM-W-MAIN"
          className={inputClassName}
        />
      </label>

      <label className="block text-xs font-medium text-[#B7CBC0]">
        Meter label
        <input
          type="text"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="e.g. Administration block main water feed"
          className={inputClassName}
        />
      </label>

      <div>
        <p className="text-xs font-medium text-[#B7CBC0]">Utility type</p>
        <div className="mt-1 flex gap-2">
          {(["water", "electricity"] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={utilityType === key}
              onClick={() => changeUtility(key)}
              className={filterButtonClassName(utilityType === key)}
            >
              {key === "water" ? "Water" : "Electricity"}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block text-xs font-medium text-[#B7CBC0]">
          Unit
          <select
            value={unit}
            onChange={(event) => setUnit(event.target.value)}
            className={inputClassName}
          >
            {unitOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-medium text-[#B7CBC0]">
          Reading kind
          <select
            value={readingKind}
            onChange={(event) => setReadingKind(event.target.value as ReadingKind)}
            className={inputClassName}
          >
            <option value="cumulative">Cumulative register</option>
            <option value="interval_delta">Interval delta</option>
          </select>
        </label>
      </div>

      {fieldErrors.length > 0 ? (
        <ul
          role="alert"
          className="list-disc space-y-1 rounded-[5px] border border-[#E5884A] bg-[#3B2418] px-3 py-2 pl-6 text-xs text-[#FFE3D1]"
        >
          {fieldErrors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      ) : null}

      {serverError ? (
        <p
          role="alert"
          className="break-words rounded-[5px] border border-[#E5884A] bg-[#3B2418] px-3 py-2 text-xs text-[#FFE3D1]"
        >
          {serverError}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={submitting}
        aria-busy={submitting}
        className="min-h-11 w-full rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {submitting ? "Registering via API…" : "Register meter"}
      </button>
      <p className="text-[11px] leading-relaxed text-[#9EB9AA]">
        The server uppercases the meter code and validates the unit against the utility type.
        Server validation errors (HTTP 422/409) are shown here verbatim.
      </p>
    </form>
  );
}

function MeterDirectory({
  token,
  meters,
  loading,
  error,
  selectedMeterId,
  onSelect,
  filter,
  onFilterChange,
  canWrite,
  onMeterCreated,
  onRetry,
}: {
  token: string;
  meters: Meter[] | null;
  loading: boolean;
  error: SectionError | null;
  selectedMeterId: string | null;
  onSelect: (meterId: string) => void;
  filter: "all" | UtilityType;
  onFilterChange: (filter: "all" | UtilityType) => void;
  canWrite: boolean;
  onMeterCreated: (meterId: string) => void;
  onRetry: () => void;
}) {
  const [registerOpen, setRegisterOpen] = useState(false);

  const visibleMeters = (meters ?? []).filter(
    (meter) => filter === "all" || meter.utility_type === filter
  );

  return (
    <div className="rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-lg font-bold text-white">Meter directory</h3>
          <p className="mt-1 text-xs text-[#B7CBC0]">
            Campus utility meters registered in the resources API.
          </p>
        </div>
        {canWrite && !registerOpen ? (
          <button
            type="button"
            onClick={() => setRegisterOpen(true)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-[5px] border border-[#E5884A] bg-[#B84E10] px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#9E3F0B]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Register
          </button>
        ) : null}
      </div>

      {registerOpen && canWrite ? (
        <RegisterMeterForm
          token={token}
          onCreated={(meterId) => {
            setRegisterOpen(false);
            onMeterCreated(meterId);
          }}
          onCancel={() => setRegisterOpen(false)}
        />
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        {(["all", "water", "electricity"] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => onFilterChange(key)}
            className={filterButtonClassName(filter === key)}
          >
            {key === "all" ? "All" : key === "water" ? "Water" : "Electricity"}
          </button>
        ))}
      </div>

      {loading ? (
        <div role="status" aria-busy="true" className="mt-4 space-y-2">
          {[0, 1, 2].map((index) => (
            <div
              key={index}
              aria-hidden="true"
              className="h-16 animate-pulse rounded-[6px] bg-[#2B624A]/50"
            />
          ))}
        </div>
      ) : error ? (
        <div className="mt-4">
          <SectionErrorCard title="Meter directory could not load" error={error} onRetry={onRetry} />
        </div>
      ) : meters && meters.length === 0 ? (
        <div className="mt-4">
          <EmptyDataState
            title="No meters registered yet"
            description="Facilities staff register water and electricity meters first; readings, forecasts, and anomalies appear per meter."
          />
        </div>
      ) : visibleMeters.length === 0 ? (
        <p className="mt-4 rounded-[6px] border border-dashed border-[#6B4531] bg-[#29170E]/70 px-4 py-4 text-sm text-[#EADBD0]">
          No {filter === "water" ? "water" : "electricity"} meters are registered yet.
        </p>
      ) : (
        <ul className="mt-4 space-y-2">
          {visibleMeters.map((meter) => (
            <MeterListItem
              key={meter.id}
              meter={meter}
              selected={meter.id === selectedMeterId}
              onSelect={onSelect}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* (a) Record reading                                                   */
/* ------------------------------------------------------------------ */

function RecordReadingCard({
  token,
  meter,
  onRecorded,
}: {
  token: string;
  meter: Meter;
  onRecorded: () => void;
}) {
  const [valueInput, setValueInput] = useState("");
  const [timestampInput, setTimestampInput] = useState<string>(() => nowNairobiInputValue());
  const [sourceType, setSourceType] = useState<ReadingSourceType>("manual");
  const [isReset, setIsReset] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());
  const [valueFieldError, setValueFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{ text: string; duplicate: boolean } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // The form "opens" per meter: a fresh idempotency key for a new submission
  // context, and clean fields. The SAME key is kept across failed retries so
  // resubmitting can never double-record; it is regenerated after success.
  useEffect(() => {
    setIdempotencyKey(crypto.randomUUID());
    setValueInput("");
    setIsReset(false);
    setValueFieldError(null);
    setFormError(null);
    setSuccess(null);
    setTimestampInput(nowNairobiInputValue());
  }, [meter.id]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setValueFieldError(null);
    setFormError(null);
    setSuccess(null);

    const errors: string[] = [];
    const valueNum = valueInput.trim() === "" ? Number.NaN : Number(valueInput);
    if (!Number.isFinite(valueNum) || valueNum < 0) {
      errors.push("Reading value must be a number ≥ 0.");
    }
    const recordedIso = nairobiInputToIso(timestampInput);
    if (!recordedIso) {
      errors.push("Timestamp is invalid — use the Africa/Nairobi (UTC+3) date and time.");
    }
    if (errors.length > 0) {
      setFormError(errors.join(" "));
      return;
    }

    setSubmitting(true);
    try {
      const result: ReadingMutationResponse = await createReading(token, {
        meter_id: meter.id,
        recorded_at: recordedIso as string,
        value: valueNum,
        source_type: sourceType,
        ...(meter.reading_kind === "cumulative" && isReset ? { is_meter_reset: true } : {}),
        idempotency_key: idempotencyKey,
      });

      if (result.idempotent_replay) {
        setSuccess({ text: "Duplicate submission ignored, original reading kept.", duplicate: true });
      } else if (result.delta_value !== null) {
        setSuccess({
          text: `Recorded. Consumption since previous reading: +${formatNumber(result.delta_value)} ${meter.unit}`,
          duplicate: false,
        });
      } else {
        setSuccess({
          text: "Recorded. No previous reading yet — the consumption delta starts with the next entry.",
          duplicate: false,
        });
      }
      setValueInput("");
      setIsReset(false);
      setIdempotencyKey(crypto.randomUUID());
      onRecorded();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not record the reading.";
      if (err instanceof ApiError && err.status === 422) {
        // Surface the server's validation detail verbatim next to the value
        // field, with a hint about the reset flag (e.g. lower cumulative value).
        setValueFieldError(message);
      } else {
        setFormError(message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
      <div className="flex items-center gap-2 text-sm font-semibold text-white">
        <Gauge className="h-4 w-4 text-[#E87A33]" aria-hidden="true" />
        <span>Record a reading — {meter.code}</span>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-[#B7CBC0]">
        {meter.reading_kind === "cumulative"
          ? `Cumulative register in ${meter.unit}. The server computes the consumption delta against the previous reading.`
          : `Interval meter in ${meter.unit}: enter the consumption recorded during the period.`}
      </p>

      <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-[#B7CBC0]">
              Value ({meter.unit})
              <input
                type="number"
                min={0}
                step={0.001}
                value={valueInput}
                onChange={(event) => setValueInput(event.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </label>
            {valueFieldError ? (
              <div
                role="alert"
                className="mt-1.5 rounded-[5px] border border-[#E5884A] bg-[#3B2418] px-2.5 py-1.5 text-[11px] leading-snug text-[#FFE3D1]"
              >
                <p className="break-words">{valueFieldError}</p>
                <p className="mt-1 text-[#FFCAA5]">
                  If the physical meter was replaced or reset, tick the “meter was replaced or
                  reset” checkbox below and submit again.
                </p>
              </div>
            ) : null}
          </div>
          <div>
            <label className="block text-xs font-medium text-[#B7CBC0]">
              Timestamp (Africa/Nairobi, UTC+3)
              <input
                type="datetime-local"
                value={timestampInput}
                onChange={(event) => setTimestampInput(event.target.value)}
                className={inputClassName}
              />
            </label>
            <p className="mt-1 text-[11px] text-[#9EB9AA]">
              Defaults to now in campus time and is submitted to the API as UTC.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium text-[#B7CBC0]">
            Source
            <select
              value={sourceType}
              onChange={(event) => setSourceType(event.target.value as ReadingSourceType)}
              className={inputClassName}
            >
              <option value="manual">Manual entry</option>
              <option value="iot">IoT sensor</option>
              <option value="synthetic_demo">Demo seed data (synthetic_demo)</option>
            </select>
          </label>
          {meter.reading_kind === "cumulative" ? (
            <div className="self-end">
              <label className="flex items-start gap-2 rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-2.5 text-xs text-[#EADBD0]">
                <input
                  type="checkbox"
                  checked={isReset}
                  onChange={(event) => setIsReset(event.target.checked)}
                  className="mt-0.5 accent-[#E87A33]"
                />
                <span>
                  <span className="font-semibold text-white">Meter was replaced or reset</span>
                  <br />
                  Tick only if the physical meter was replaced or reset — this lets the server
                  accept a lower register value.
                </span>
              </label>
            </div>
          ) : null}
        </div>

        {formError ? (
          <p
            role="alert"
            className="break-words rounded-[5px] border border-[#E5884A] bg-[#3B2418] px-3 py-2 text-xs text-[#FFE3D1]"
          >
            {formError}
          </p>
        ) : null}

        {success ? (
          <div role="status" className="rounded-[5px] border border-[#2B624A] bg-[#1B4332] px-3 py-2">
            <p
              className={
                success.duplicate
                  ? "text-xs text-[#B7CBC0]"
                  : "text-sm font-medium text-white"
              }
            >
              {success.text}
            </p>
          </div>
        ) : null}

        <button
          type="submit"
          disabled={submitting}
          aria-busy={submitting}
          className="inline-flex min-h-11 items-center gap-2 rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? "Recording via API…" : "Record reading"}
        </button>
      </form>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* (b) Consumption history                                              */
/* ------------------------------------------------------------------ */

function ConsumptionHistoryCard({
  token,
  meter,
  canWrite,
  range,
  onRangeChange,
  readings,
  loading,
  error,
  onRetry,
  onMutated,
}: {
  token: string;
  meter: Meter;
  canWrite: boolean;
  range: RangeKey;
  onRangeChange: (range: RangeKey) => void;
  readings: Reading[] | null;
  loading: boolean;
  error: SectionError | null;
  onRetry: () => void;
  onMutated: () => void;
}) {
  const [voidRowId, setVoidRowId] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidError, setVoidError] = useState<string | null>(null);
  const [voidSubmitting, setVoidSubmitting] = useState(false);

  const nonVoided = useMemo(
    () => (readings ?? []).filter((reading) => reading.voided_at === null),
    [readings]
  );
  const hasSynthetic = useMemo(
    () => (readings ?? []).some((reading) => reading.source_type === "synthetic_demo"),
    [readings]
  );

  // Daily consumption = sum of the server-computed deltas per Nairobi day.
  // Voided readings are excluded; readings without a delta (no previous
  // reading yet) contribute nothing — never a fabricated value.
  const daily = useMemo(() => {
    const totals = new Map<string, number>();
    for (const reading of nonVoided) {
      if (reading.delta_value === null) continue;
      const dayKey = nairobiDayKey(reading.recorded_at);
      totals.set(dayKey, (totals.get(dayKey) ?? 0) + reading.delta_value);
    }
    return [...totals.entries()]
      .map(([dayKey, total]) => ({ day: dayKey, label: shortDayLabel(dayKey), total }))
      .sort((a, b) => a.day.localeCompare(b.day));
  }, [nonVoided]);

  const openVoidRow = (readingId: string) => {
    setVoidRowId(readingId);
    setVoidReason("");
    setVoidError(null);
  };

  const closeVoidRow = () => {
    setVoidRowId(null);
    setVoidReason("");
    setVoidError(null);
  };

  const submitVoid = async (readingId: string) => {
    setVoidError(null);
    const reason = voidReason.trim();
    if (reason.length < 4) {
      setVoidError("Void reason must be at least 4 characters.");
      return;
    }
    setVoidSubmitting(true);
    try {
      await voidReading(token, readingId, reason);
      closeVoidRow();
      onMutated();
    } catch (err) {
      setVoidError(err instanceof Error ? err.message : "Could not void the reading.");
    } finally {
      setVoidSubmitting(false);
    }
  };

  return (
    <div className="rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 font-display text-lg font-bold text-white">
            <Activity className="h-4 w-4 text-[#E87A33]" aria-hidden="true" />
            Consumption history — {meter.code}
          </h3>
          <p className="mt-1 text-xs text-[#B7CBC0]">
            Daily totals bucketed by Africa/Nairobi day. Voided readings are struck through and
            excluded from totals.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {RANGE_OPTIONS.map((option) => (
            <button
              key={String(option.key)}
              type="button"
              aria-pressed={range === option.key}
              onClick={() => onRangeChange(option.key)}
              className={filterButtonClassName(range === option.key)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {hasSynthetic ? (
        <div className="mt-3">
          <SyntheticDataBanner active />
        </div>
      ) : null}

      {loading ? (
        <div className="mt-4">
          <SkeletonBlock label="Loading readings…" rows={3} />
        </div>
      ) : error ? (
        <div className="mt-4">
          <SectionErrorCard title="Consumption history could not load" error={error} onRetry={onRetry} />
        </div>
      ) : readings && readings.length === 0 ? (
        <div className="mt-4">
          <EmptyDataState
            title="No readings logged yet for this meter"
            description={
              canWrite
                ? "Record the first reading above; the consumption chart and forecast build up from real entries."
                : "Once facilities staff log readings, daily consumption and the forecast appear here."
            }
          />
        </div>
      ) : readings ? (
        <>
          {daily.length === 0 ? (
            <p className="mt-4 rounded-[6px] border border-dashed border-[#6B4531] bg-[#29170E]/70 px-4 py-4 text-sm text-[#EADBD0]">
              No daily consumption totals can be computed yet — the server computes each reading's
              delta against the previous reading, so totals appear from the second reading onwards.
              Voided readings are excluded.
            </p>
          ) : (
            <div className="mt-4 h-56 w-full rounded-[6px] border border-white/15 bg-[#0C241B] p-3">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={daily} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <XAxis
                    dataKey="label"
                    tick={{ fill: "#B7CBC0", fontSize: 11 }}
                    axisLine={{ stroke: "#2B624A" }}
                    tickLine={false}
                    minTickGap={24}
                  />
                  <YAxis
                    tick={{ fill: "#B7CBC0", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(value) => [
                      `${formatNumber(Number(value))} ${meter.unit}`,
                      "Daily consumption",
                    ]}
                  />
                  <Bar
                    dataKey="total"
                    fill={meter.utility_type === "water" ? WATER_BAR_COLOR : ELECTRICITY_BAR_COLOR}
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#2B624A] text-[#B7CBC0]">
                  <th className="py-2 pr-3 font-medium">Timestamp (Nairobi)</th>
                  <th className="py-2 pr-3 font-medium">Raw value</th>
                  <th className="py-2 pr-3 font-medium">Delta</th>
                  <th className="py-2 pr-3 font-medium">Source</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {readings?.map((reading) => (
                  <VoidableReadingRow
                    key={reading.id}
                    reading={reading}
                    meterUnit={meter.unit}
                    canWrite={canWrite}
                    voidOpen={voidRowId === reading.id}
                    voidReason={voidReason}
                    onVoidReasonChange={setVoidReason}
                    voidError={voidError}
                    voidSubmitting={voidSubmitting}
                    onOpenVoid={() => openVoidRow(reading.id)}
                    onCloseVoid={closeVoidRow}
                    onConfirmVoid={() => void submitVoid(reading.id)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}

function VoidableReadingRow({
  reading,
  meterUnit,
  canWrite,
  voidOpen,
  voidReason,
  onVoidReasonChange,
  voidError,
  voidSubmitting,
  onOpenVoid,
  onCloseVoid,
  onConfirmVoid,
}: {
  reading: Reading;
  meterUnit: string;
  canWrite: boolean;
  voidOpen: boolean;
  voidReason: string;
  onVoidReasonChange: (reason: string) => void;
  voidError: string | null;
  voidSubmitting: boolean;
  onOpenVoid: () => void;
  onCloseVoid: () => void;
  onConfirmVoid: () => void;
}) {
  const voided = reading.voided_at !== null;
  const source = sourcePill(reading.source_type);
  return (
    <>
      <tr
        className={`border-b border-[#2B624A]/50 align-top text-[#EADBD0] ${voided ? "opacity-55" : ""}`}
      >
        <td className="whitespace-nowrap py-2 pr-3">{formatNairobiDateTime(reading.recorded_at)}</td>
        <td className={`py-2 pr-3 tabular-nums ${voided ? "line-through" : ""}`}>
          {formatNumber(reading.value)} {meterUnit}
        </td>
        <td className="py-2 pr-3 tabular-nums">
          {reading.delta_value === null ? "—" : `+${formatNumber(reading.delta_value)} ${meterUnit}`}
        </td>
        <td className="py-2 pr-3">
          <StatusPill tone={source.tone} label={source.label} />
        </td>
        <td className="py-2 pr-3">
          {voided ? (
            <span className="text-[#FFCAA5]" title={reading.void_reason ?? undefined}>
              Voided
              {reading.void_reason ? `: ${reading.void_reason}` : ""}
            </span>
          ) : reading.is_meter_reset ? (
            <span className="text-[#EADBD0]">Register reset</span>
          ) : (
            <span className="text-[#B7CBC0]">—</span>
          )}
        </td>
        <td className="py-2">
          {canWrite && !voided ? (
            <button
              type="button"
              onClick={onOpenVoid}
              disabled={voidOpen}
              className="inline-flex min-h-9 items-center rounded-[5px] border border-[#E5884A] bg-[#29170E] px-2.5 py-1 text-[11px] font-semibold text-[#FFCAA5] transition-colors hover:border-[#E87A33] hover:text-white disabled:opacity-50"
            >
              Void
            </button>
          ) : (
            <span className="text-[#B7CBC0]">—</span>
          )}
        </td>
      </tr>
      {voidOpen ? (
        <tr className="border-b border-[#2B624A]/50 bg-[#29170E]">
          <td colSpan={6} className="px-2 py-3">
            <label className="block text-xs font-medium text-[#EADBD0]">
              Void reason (4–240 characters, required)
              <input
                type="text"
                value={voidReason}
                maxLength={240}
                onChange={(event) => onVoidReasonChange(event.target.value)}
                placeholder="e.g. Wrong dial value registered"
                className={inputClassName}
              />
            </label>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] tabular-nums text-[#9EB9AA]">
                {voidReason.length}/240
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onCloseVoid}
                  className="inline-flex min-h-9 items-center rounded-[5px] border border-[#2B624A] bg-[#143628] px-3 py-1.5 text-[11px] font-semibold text-[#EADBD0] hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={onConfirmVoid}
                  disabled={voidSubmitting || voidReason.trim().length < 4}
                  aria-busy={voidSubmitting}
                  className="inline-flex min-h-9 items-center rounded-[5px] border border-[#E5884A] bg-[#B84E10] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {voidSubmitting ? "Voiding…" : "Void reading"}
                </button>
              </div>
            </div>
            {voidError ? (
              <p
                role="alert"
                className="mt-1.5 break-words rounded-[5px] border border-[#E5884A] bg-[#3B2418] px-2.5 py-1.5 text-[11px] text-[#FFE3D1]"
              >
                {voidError}
              </p>
            ) : null}
          </td>
        </tr>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* (c) Forecast                                                         */
/* ------------------------------------------------------------------ */

interface ForecastChartRow {
  day: string;
  label: string;
  history_total: number | null;
  predicted: number | null;
  lower_95: number | null;
  band_span: number | null;
  seasonal_naive: number | null;
}

function ForecastTooltip({
  active,
  payload,
  label,
  unit,
}: {
  active?: boolean;
  payload?: Array<{ payload?: ForecastChartRow }>;
  label?: string | number;
  unit: string;
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  const lines: string[] = [];
  if (row.history_total !== null) {
    lines.push(`History total: ${formatNumber(row.history_total)} ${unit}`);
  }
  if (row.predicted !== null) {
    lines.push(`Predicted: ${formatNumber(row.predicted)} ${unit}`);
    const lower = row.lower_95 ?? 0;
    lines.push(`95% interval: ${formatNumber(lower)} – ${formatNumber(lower + (row.band_span ?? 0))} ${unit}`);
    if (row.seasonal_naive !== null) {
      lines.push(`Seasonal-naive: ${formatNumber(row.seasonal_naive)} ${unit}`);
    }
  }
  if (lines.length === 0) return null;
  return (
    <div className="rounded-[6px] border border-[#E87A33] bg-[#29170E] px-3 py-2 text-xs text-white shadow-lg">
      <p className="font-semibold">{typeof label === "string" ? label : String(label)}</p>
      <ul className="mt-1 space-y-0.5 text-[#EADBD0]">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

function ForecastCard({
  meter,
  forecast,
  loading,
  error,
  historyDaily,
  historyLoading,
  historyError,
  onRetry,
}: {
  meter: Meter;
  forecast: ForecastResponse | null;
  loading: boolean;
  error: SectionError | null;
  historyDaily: { day: string; total: number }[];
  historyLoading: boolean;
  historyError: SectionError | null;
  onRetry: () => void;
}) {
  const barColor = meter.utility_type === "water" ? WATER_BAR_COLOR : ELECTRICITY_BAR_COLOR;

  // Merge last-30-day history totals with forecast points on one date axis.
  // Nulls keep the series honest: history rows carry no forecast values and
  // vice versa — nothing is interpolated between the two.
  const rows = useMemo<ForecastChartRow[]>(() => {
    const map = new Map<string, ForecastChartRow>();
    for (const point of historyDaily) {
      map.set(point.day, {
        day: point.day,
        label: shortDayLabel(point.day),
        history_total: point.total,
        predicted: null,
        lower_95: null,
        band_span: null,
        seasonal_naive: null,
      });
    }
    for (const point of forecast?.forecast_points ?? []) {
      const existing = map.get(point.date);
      const row: ForecastChartRow =
        existing ?? {
          day: point.date,
          label: shortDayLabel(point.date),
          history_total: null,
          predicted: null,
          lower_95: null,
          band_span: null,
          seasonal_naive: null,
        };
      row.predicted = point.predicted;
      row.lower_95 = point.lower_95;
      row.band_span = Math.max(point.upper_95 - point.lower_95, 0);
      row.seasonal_naive = point.seasonal_naive;
      map.set(point.date, row);
    }
    return [...map.values()].sort((a, b) => a.day.localeCompare(b.day));
  }, [historyDaily, forecast]);

  return (
    <div className="rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 font-display text-lg font-bold text-white">
            <TrendingUp className="h-4 w-4 text-[#E87A33]" aria-hidden="true" />
            Consumption forecast — {meter.code}
          </h3>
          <p className="mt-1 text-xs text-[#B7CBC0]">
            Tiered engine: statistical baseline from 14 days, ML tier benchmarked against the
            SeasonalNaive baseline.
          </p>
        </div>
        {forecast ? <StatusPill {...forecastStatusPill(forecast.status)} /> : null}
      </div>

      {loading ? (
        <div className="mt-4">
          <SkeletonBlock label="Loading forecast from the statsforecast engine…" rows={3} />
        </div>
      ) : error ? (
        <div className="mt-4">
          <SectionErrorCard title="Forecast could not load" error={error} onRetry={onRetry} />
        </div>
      ) : forecast ? (
        <>
          <p className="mt-3 text-xs text-[#B7CBC0]">
            Model <span className="font-semibold text-white">{forecast.model_name}</span> · tier{" "}
            <span className="font-semibold text-white">{forecast.tier}</span> · history{" "}
            <span className="font-semibold text-white tabular-nums">{forecast.history_days}</span>{" "}
            days
          </p>
          <p className="mt-1.5 rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-2 text-xs leading-relaxed text-[#EADBD0]">
            {forecast.note}
          </p>

          {forecast.contains_synthetic_data ? (
            <div className="mt-3">
              <SyntheticDataBanner active />
            </div>
          ) : null}

          {forecast.forecast_points.length === 0 ? (
            <div className="mt-4">
              <EmptyDataState
                title="No forecast points available yet"
                description={forecast.note}
              />
            </div>
          ) : historyLoading ? (
            <div className="mt-4">
              <SkeletonBlock label="Loading recent history for the forecast chart…" rows={2} />
            </div>
          ) : historyError ? (
            <div className="mt-4">
              <SectionErrorCard
                title="Recent history for the chart could not load"
                error={historyError}
                onRetry={onRetry}
              />
            </div>
          ) : (
            <>
              <div className="mt-4 h-64 w-full rounded-[6px] border border-white/15 bg-[#0C241B] p-3">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <XAxis
                      dataKey="label"
                      tick={{ fill: "#B7CBC0", fontSize: 11 }}
                      axisLine={{ stroke: "#2B624A" }}
                      tickLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      tick={{ fill: "#B7CBC0", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={52}
                    />
                    <Tooltip
                      content={(props: TooltipProps<number, string>) => (
                        <ForecastTooltip {...props} unit={meter.unit} />
                      )}
                    />
                    {/* 95% prediction-interval band: transparent lower bound +
                        (upper − lower) span stacked and filled at 20% opacity. */}
                    <Area
                      dataKey="lower_95"
                      stackId="band"
                      stroke="none"
                      fill="transparent"
                    />
                    <Area
                      dataKey="band_span"
                      stackId="band"
                      stroke="none"
                      fill={BAND_FILL}
                      fillOpacity={0.2}
                    />
                    <Bar
                      dataKey="history_total"
                      name="History (daily total)"
                      fill={barColor}
                      radius={[3, 3, 0, 0]}
                    />
                    <Line
                      type="monotone"
                      dataKey="predicted"
                      name="Forecast (predicted)"
                      stroke={FORECAST_LINE_COLOR}
                      strokeWidth={2}
                      dot={false}
                      connectNulls={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="seasonal_naive"
                      name="Seasonal-naive baseline"
                      stroke={SEASONAL_NAIVE_COLOR}
                      strokeDasharray="5 4"
                      strokeWidth={1.5}
                      dot={false}
                      connectNulls={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-[#B7CBC0]">
                <span className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 rounded-sm"
                    style={{ background: barColor }}
                  />
                  History (daily total, last {FORECAST_HISTORY_DAYS} days)
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="inline-block h-0.5 w-4"
                    style={{ background: FORECAST_LINE_COLOR }}
                  />
                  Forecast (predicted)
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-4 rounded-sm border border-[#E5884A]"
                    style={{ background: "rgba(232, 122, 51, 0.2)" }}
                  />
                  95% prediction interval
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="inline-block h-0.5 w-4"
                    style={{
                      backgroundImage:
                        "repeating-linear-gradient(to right, #B7CBC0 0 4px, transparent 4px 8px)",
                    }}
                  />
                  Seasonal-naive baseline
                </span>
              </div>
            </>
          )}

          <TraceabilityLine
            source="/api/resources/forecast"
            period={`${forecast.history_days} days`}
            method={forecast.model_name}
          />
        </>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* (d) Anomaly investigation queue                                      */
/* ------------------------------------------------------------------ */

function AnomalyItem({
  token,
  anomaly,
  canWrite,
  onInvestigated,
}: {
  token: string;
  anomaly: ResourceAnomaly;
  canWrite: boolean;
  onInvestigated: () => void;
}) {
  const [formOpen, setFormOpen] = useState(false);
  const [outcome, setOutcome] = useState<AnomalyOutcome>("confirmed_issue");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    if (note.trim().length < 3) {
      setError("Investigation note must be at least 3 characters.");
      return;
    }
    setSubmitting(true);
    try {
      await investigateAnomaly(token, anomaly.id, {
        anomaly_status: outcome,
        investigation_note: note.trim(),
      });
      setFormOpen(false);
      setNote("");
      onInvestigated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the investigation.");
    } finally {
      setSubmitting(false);
    }
  };

  const severityPct = Math.round(Math.min(Math.max(anomaly.severity_score, 0), 1) * 100);
  const investigated = anomaly.investigation_note !== null || anomaly.anomaly_status !== "open_investigation";

  return (
    <li className="rounded-[6px] border border-[#2B624A] bg-[#0C241B] p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-white">
            <code className="text-xs">{anomaly.meter_code}</code>{" "}
            <span className="font-normal text-[#B7CBC0]">· {anomaly.meter_label}</span>
          </p>
          <p className="mt-0.5 text-xs text-[#B7CBC0]">
            Bucket {formatDayKey(anomaly.bucket_date)} · detector {anomaly.detector_method}
          </p>
        </div>
        <StatusPill
          tone={anomalyTone(anomaly.anomaly_status)}
          label={ANOMALY_LABELS[anomaly.anomaly_status]}
        />
      </div>

      <div className="mt-2 grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
        <div className="rounded-[5px] border border-[#2B624A] bg-[#143628] px-2.5 py-1.5">
          <span className="text-[#B7CBC0]">Observed Δ</span>
          <p className="font-semibold text-white tabular-nums">
            {formatNumber(anomaly.observed_delta)}
          </p>
        </div>
        <div className="rounded-[5px] border border-[#2B624A] bg-[#143628] px-2.5 py-1.5">
          <span className="text-[#B7CBC0]">Expected Δ</span>
          <p className="font-semibold text-white tabular-nums">
            {formatNumber(anomaly.expected_value)}
          </p>
        </div>
        <div className="rounded-[5px] border border-[#2B624A] bg-[#143628] px-2.5 py-1.5">
          <span className="text-[#B7CBC0]">Upper bound (95%)</span>
          <p className="font-semibold text-white tabular-nums">
            {formatNumber(anomaly.upper_bound)}
          </p>
        </div>
      </div>

      <div className="mt-2">
        <div className="flex items-center justify-between text-[11px] text-[#B7CBC0]">
          <span>Severity score</span>
          <span className="tabular-nums">{anomaly.severity_score.toFixed(2)}</span>
        </div>
        <div className="mt-1 h-1.5 w-full rounded-full bg-[#2B624A]/60">
          <div
            className="h-1.5 rounded-full bg-[#E87A33]"
            style={{ width: `${severityPct}%` }}
          />
        </div>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-[#EADBD0]">{anomaly.explanation}</p>

      {investigated ? (
        <div className="mt-2 rounded-[5px] border border-[#6B4531] bg-[#3B2418] px-3 py-2 text-xs text-[#EADBD0]">
          <p className="font-semibold text-white">{ANOMALY_LABELS[anomaly.anomaly_status]}</p>
          {anomaly.investigation_note ? <p className="mt-1">{anomaly.investigation_note}</p> : null}
          <p className="mt-1 text-[11px] text-[#B7CBC0]">
            Recorded {formatNairobiDateTime(anomaly.created_at)}
            {anomaly.investigated_by ? ` · by ${anomaly.investigated_by}` : ""}
          </p>
        </div>
      ) : null}

      {canWrite && anomaly.anomaly_status === "open_investigation" ? (
        formOpen ? (
          <form onSubmit={submit} noValidate className="mt-3 space-y-2.5 rounded-[5px] border border-[#E5884A] bg-[#29170E] p-3">
            <label className="block text-xs font-medium text-[#B7CBC0]">
              Outcome
              <select
                value={outcome}
                onChange={(event) => setOutcome(event.target.value as AnomalyOutcome)}
                className={inputClassName}
              >
                <option value="confirmed_issue">Confirmed issue</option>
                <option value="false_positive">False positive</option>
                <option value="resolved">Resolved</option>
              </select>
            </label>
            <label className="block text-xs font-medium text-[#B7CBC0]">
              Investigation note (3–600 characters)
              <textarea
                rows={3}
                maxLength={600}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="What was checked on site, and what was found"
                className={inputClassName}
              />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] tabular-nums text-[#9EB9AA]">{note.length}/600</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFormOpen(false);
                    setError(null);
                  }}
                  className="inline-flex min-h-9 items-center rounded-[5px] border border-[#2B624A] bg-[#143628] px-3 py-1.5 text-[11px] font-semibold text-[#EADBD0] hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || note.trim().length < 3}
                  aria-busy={submitting}
                  className="inline-flex min-h-9 items-center rounded-[5px] border border-[#E5884A] bg-[#B84E10] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? "Saving via API…" : "Save investigation"}
                </button>
              </div>
            </div>
            {error ? (
              <p
                role="alert"
                className="break-words rounded-[5px] border border-[#E5884A] bg-[#3B2418] px-2.5 py-1.5 text-[11px] text-[#FFE3D1]"
              >
                {error}
              </p>
            ) : null}
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setFormOpen(true)}
            className="mt-3 inline-flex min-h-9 items-center rounded-[5px] border border-[#E5884A] bg-[#B84E10] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#9E3F0B]"
          >
            Investigate
          </button>
        )
      ) : null}
    </li>
  );
}

function AnomalyQueueCard({
  token,
  canWrite,
  anomalies,
  loading,
  error,
  onRefresh,
}: {
  token: string;
  canWrite: boolean;
  anomalies: ResourceAnomaly[] | null;
  loading: boolean;
  error: SectionError | null;
  onRefresh: () => void;
}) {
  return (
    <section className="rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 font-display text-lg font-bold text-white">
            <AlertTriangle className="h-4 w-4 text-[#E87A33]" aria-hidden="true" />
            Anomaly investigation queue
          </h3>
          <p className="mt-1 text-xs text-[#B7CBC0]">
            Raised when daily consumption breaches the forecast 95% prediction band. Anomalies are
            alerts to investigate — never automatic proof of a leak.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-1.5 text-xs font-semibold text-[#EADBD0] transition-colors hover:border-[#E87A33] hover:text-white"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Refresh
        </button>
      </div>

      <div className="mt-4">
        {loading ? (
          <SkeletonBlock label="Loading anomalies…" rows={2} />
        ) : error ? (
          <SectionErrorCard title="Anomaly queue could not load" error={error} onRetry={onRefresh} />
        ) : anomalies && anomalies.length === 0 ? (
          <EmptyDataState
            title="No anomalies detected yet"
            description="No daily consumption bucket has breached its forecast prediction band so far. New anomalies appear here automatically for investigation."
          />
        ) : anomalies ? (
          <ul className="space-y-3">
            {anomalies.map((anomaly) => (
              <AnomalyItem
                key={anomaly.id}
                token={token}
                anomaly={anomaly}
                canWrite={canWrite}
                onInvestigated={onRefresh}
              />
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Authenticated workspace (all data fetching lives here)               */
/* ------------------------------------------------------------------ */

function ResourcesAuthedWorkspace({ token, canWrite }: { token: string; canWrite: boolean }) {
  const [meters, setMeters] = useState<Meter[] | null>(null);
  const [metersLoading, setMetersLoading] = useState(true);
  const [metersError, setMetersError] = useState<SectionError | null>(null);
  const [metersReload, setMetersReload] = useState(0);

  const [utilityFilter, setUtilityFilter] = useState<"all" | UtilityType>("all");
  const [selectedMeterId, setSelectedMeterId] = useState<string | null>(null);

  // Bumped after any mutation (record / void / register) so every dependent
  // section refetches real data instead of patching client-side guesses.
  const [dataVersion, setDataVersion] = useState(0);
  const [anomaliesReload, setAnomaliesReload] = useState(0);

  const [range, setRange] = useState<RangeKey>(30);

  const [readings, setReadings] = useState<Reading[] | null>(null);
  const [readingsLoading, setReadingsLoading] = useState(false);
  const [readingsError, setReadingsError] = useState<SectionError | null>(null);

  const [history30, setHistory30] = useState<Reading[] | null>(null);
  const [history30Loading, setHistory30Loading] = useState(false);
  const [history30Error, setHistory30Error] = useState<SectionError | null>(null);

  const [forecast, setForecast] = useState<ForecastResponse | null>(null);
  const [forecastLoading, setForecastLoading] = useState(false);
  const [forecastError, setForecastError] = useState<SectionError | null>(null);

  const [anomalies, setAnomalies] = useState<ResourceAnomaly[] | null>(null);
  const [anomaliesLoading, setAnomaliesLoading] = useState(false);
  const [anomaliesError, setAnomaliesError] = useState<SectionError | null>(null);

  const bumpDataVersion = useCallback(() => setDataVersion((value) => value + 1), []);

  const selectedMeter = useMemo(
    () => meters?.find((meter) => meter.id === selectedMeterId) ?? null,
    [meters, selectedMeterId]
  );

  // Meter directory.
  useEffect(() => {
    let cancelled = false;
    setMetersLoading(true);
    setMetersError(null);
    fetchMeters(token)
      .then((rows) => {
        if (!cancelled) {
          setMeters(rows);
          setMetersLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setMeters(null);
          setMetersError(toSectionError(err, "Could not load the meter directory."));
          setMetersLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, metersReload]);

  // Auto-select the first meter once, so the workspace opens on real data.
  useEffect(() => {
    if (meters && meters.length > 0 && !selectedMeterId) {
      setSelectedMeterId(meters[0].id);
    }
  }, [meters, selectedMeterId]);

  // Consumption history for the selected meter and range.
  useEffect(() => {
    if (!selectedMeterId) {
      setReadings(null);
      setReadingsLoading(false);
      setReadingsError(null);
      return;
    }
    let cancelled = false;
    setReadings(null);
    setReadingsLoading(true);
    setReadingsError(null);
    const params: ReadingQueryParams = {
      meterId: selectedMeterId,
      order: "desc",
      limit: READING_LIMIT,
    };
    if (range !== "all") {
      params.startIso = new Date(Date.now() - range * 86_400_000).toISOString();
    }
    fetchReadings(token, params)
      .then((rows) => {
        if (!cancelled) {
          setReadings(rows);
          setReadingsLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setReadings(null);
          setReadingsError(toSectionError(err, "Could not load consumption history."));
          setReadingsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, selectedMeterId, range, dataVersion]);

  // Fixed last-30-day window feeding the forecast chart's history bars.
  useEffect(() => {
    if (!selectedMeterId) {
      setHistory30(null);
      setHistory30Loading(false);
      setHistory30Error(null);
      return;
    }
    let cancelled = false;
    setHistory30(null);
    setHistory30Loading(true);
    setHistory30Error(null);
    fetchReadings(token, {
      meterId: selectedMeterId,
      startIso: new Date(Date.now() - FORECAST_HISTORY_DAYS * 86_400_000).toISOString(),
      order: "asc",
      limit: READING_LIMIT,
    })
      .then((rows) => {
        if (!cancelled) {
          setHistory30(rows);
          setHistory30Loading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setHistory30(null);
          setHistory30Error(
            toSectionError(err, "Could not load recent history for the forecast chart.")
          );
          setHistory30Loading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, selectedMeterId, dataVersion]);

  // Forecast engine state for the selected meter (also drives the header pill).
  useEffect(() => {
    if (!selectedMeterId) {
      setForecast(null);
      setForecastLoading(false);
      setForecastError(null);
      return;
    }
    let cancelled = false;
    setForecast(null);
    setForecastLoading(true);
    setForecastError(null);
    fetchForecast(token, selectedMeterId)
      .then((response) => {
        if (!cancelled) {
          setForecast(response);
          setForecastLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setForecast(null);
          setForecastError(toSectionError(err, "Could not load the forecast."));
          setForecastLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, selectedMeterId, dataVersion]);

  // Campus-wide anomaly queue.
  useEffect(() => {
    let cancelled = false;
    setAnomaliesLoading(true);
    setAnomaliesError(null);
    fetchAnomalies(token)
      .then((rows) => {
        if (!cancelled) {
          setAnomalies(rows);
          setAnomaliesLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAnomalies(null);
          setAnomaliesError(toSectionError(err, "Could not load the anomaly queue."));
          setAnomaliesLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, anomaliesReload, dataVersion]);

  const historyDaily = useMemo(() => {
    const totals = new Map<string, number>();
    for (const reading of history30 ?? []) {
      if (reading.voided_at !== null || reading.delta_value === null) continue;
      const dayKey = nairobiDayKey(reading.recorded_at);
      totals.set(dayKey, (totals.get(dayKey) ?? 0) + reading.delta_value);
    }
    return [...totals.entries()]
      .map(([day, total]) => ({ day, total }))
      .sort((a, b) => a.day.localeCompare(b.day));
  }, [history30]);

  const headerPill = useMemo<PillState>(() => {
    if (forecastLoading) return { tone: "muted", label: "Forecast engine loading…" };
    if (forecastError) return { tone: "burnt", label: "Forecast unavailable" };
    if (!selectedMeter) return { tone: "muted", label: "No meter selected" };
    if (forecast) return forecastStatusPill(forecast.status);
    return { tone: "muted", label: "Forecast engine idle" };
  }, [forecast, forecastLoading, forecastError, selectedMeter]);

  const handleMeterCreated = useCallback(
    (meterId: string) => {
      setSelectedMeterId(meterId);
      setMetersReload((value) => value + 1);
      bumpDataVersion();
    },
    [bumpDataVersion]
  );

  return (
    <div className="space-y-6">
      <WorkspaceHeader pill={headerPill} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <aside className="lg:col-span-4">
          <MeterDirectory
            token={token}
            meters={meters}
            loading={metersLoading}
            error={metersError}
            selectedMeterId={selectedMeterId}
            onSelect={setSelectedMeterId}
            filter={utilityFilter}
            onFilterChange={setUtilityFilter}
            canWrite={canWrite}
            onMeterCreated={handleMeterCreated}
            onRetry={() => setMetersReload((value) => value + 1)}
          />
        </aside>

        <section className="space-y-6 lg:col-span-8">
          {selectedMeter ? (
            <>
              {canWrite ? (
                <RecordReadingCard token={token} meter={selectedMeter} onRecorded={bumpDataVersion} />
              ) : (
                <div className="rounded-[8px] border border-[#6B4531] bg-[#3B2418] p-5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Eye className="h-4 w-4 text-[#F6B384]" aria-hidden="true" />
                    <span>Read-only monitoring</span>
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#EADBD0]">
                    Management accounts monitor readings, forecasts, and investigations. Recording,
                    voiding, and investigating are limited to facilities staff and administrators —
                    the API rejects other roles with HTTP 403.
                  </p>
                </div>
              )}

              <ConsumptionHistoryCard
                token={token}
                meter={selectedMeter}
                canWrite={canWrite}
                range={range}
                onRangeChange={setRange}
                readings={readings}
                loading={readingsLoading}
                error={readingsError}
                onRetry={bumpDataVersion}
                onMutated={bumpDataVersion}
              />

              <ForecastCard
                meter={selectedMeter}
                forecast={forecast}
                loading={forecastLoading}
                error={forecastError}
                historyDaily={historyDaily}
                historyLoading={history30Loading}
                historyError={history30Error}
                onRetry={bumpDataVersion}
              />
            </>
          ) : metersLoading ? (
            <SkeletonBlock label="Loading meter workspace…" rows={4} />
          ) : metersError ? (
            <EmptyDataState
              title="Meter directory unavailable"
              description="The list of campus meters could not be loaded from the resources API. Retry from the meter directory panel on the left."
            />
          ) : meters && meters.length === 0 ? (
            <EmptyDataState
              title="No meters registered yet"
              description="Facilities staff and administrators register water and electricity meters first; readings, forecasts, and anomalies appear per meter."
            />
          ) : (
            <EmptyDataState
              title="Select a meter"
              description="Choose a meter from the directory to view its readings, forecast, and anomaly status."
            />
          )}
        </section>
      </div>

      <AnomalyQueueCard
        token={token}
        canWrite={canWrite}
        anomalies={anomalies}
        loading={anomaliesLoading}
        error={anomaliesError}
        onRefresh={() => setAnomaliesReload((value) => value + 1)}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Public entry point                                                   */
/* ------------------------------------------------------------------ */

export function ResourcesWorkspace() {
  const { user } = useAuth();
  const token = user?.token ?? null;
  const canWrite = user ? WRITE_ROLES.has(user.role) : false;

  // Preview workspaces carry no Supabase session, so the backend cannot verify
  // them — say so honestly instead of firing requests destined for HTTP 401.
  if (!user || user.previewOnly || !token) {
    return (
      <div className="space-y-6">
        <WorkspaceHeader pill={null} />
        <EmptyDataState
          title="Live meter data requires a signed-in account"
          description="Preview sessions carry no campus access token, so the resources API cannot authenticate these requests. Sign in with a facilities staff, management, or administrator account to load meters, readings, forecasts, and the anomaly queue."
        />
      </div>
    );
  }

  return <ResourcesAuthedWorkspace token={token} canWrite={canWrite} />;
}
