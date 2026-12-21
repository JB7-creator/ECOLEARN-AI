import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, Calculator, RefreshCw } from "lucide-react";
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "../auth/AuthContext";
import { ApiError } from "../api/client";
import {
  calculateCarbonFootprint,
  fetchCarbonFactors,
  fetchCarbonHistory,
  type CarbonCalculationResult,
  type CarbonHistoryItem,
  type CarbonScope,
  type EmissionFactor,
} from "../api/carbon";
import { StatusPill } from "../components/ui";

const SERIES_COLORS: Record<string, string> = {
  transport: "#E87A33",
  electricity: "#3B8F6A",
  waste: "#B88463",
  diet: "#D9A441",
};

const FALLBACK_COLORS = ["#E87A33", "#3B8F6A", "#B88463", "#D9A441", "#8FA8D9"];

const INSTITUTIONAL_ROLES = new Set(["facilities_staff", "management", "admin"]);

function factorMapKey(category: string, factorKey: string): string {
  return `${category}:${factorKey}`;
}

/** Backend returns rows ordered by category then newest first; keep the newest
 *  version per category+factor_key so the UI never invents or averages values. */
function latestFactorsByKey(factors: EmissionFactor[]): Map<string, EmissionFactor> {
  const map = new Map<string, EmissionFactor>();
  for (const factor of factors) {
    const key = factorMapKey(factor.category, factor.factor_key);
    if (!map.has(key)) map.set(key, factor);
  }
  return map;
}

function verificationLabel(status: string): string {
  if (status === "verified") return "Verified";
  if (status === "pending_primary_pdf_check") return "Pending primary PDF check";
  return status.replace(/_/g, " ");
}

function verificationTone(status: string): "forest" | "burnt" | "muted" {
  if (status === "verified") return "forest";
  if (status === "pending_primary_pdf_check") return "burnt";
  return "muted";
}

function categoryLabel(category: string): string {
  return category.charAt(0).toUpperCase() + category.slice(1);
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

function describeApiError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 401) {
      return "Your session is invalid or expired. Sign in again to continue.";
    }
    if (err.status === 403) {
      return err.message || "Your role is not authorized for this action.";
    }
    if (err.status === 404) {
      return err.message || "A required emission factor is missing from the backend catalogue.";
    }
    if (err.status === 422) {
      return "The API rejected some of these inputs. Check the values and try again.";
    }
    return err.message || fallback;
  }
  return err instanceof Error ? err.message : fallback;
}

function FactorMeta({ factor }: { factor: EmissionFactor }) {
  return (
    <div className="mt-1.5 space-y-1 rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-2.5 py-2 text-[11px] text-[#B7CBC0]">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold text-white">{factor.factor_version}</span>
        <StatusPill
          tone={verificationTone(factor.verification_status)}
          label={verificationLabel(factor.verification_status)}
        />
      </div>
      <p>
        Source: <span className="text-[#EADBD0]">{factor.source_citation}</span>
      </p>
    </div>
  );
}

function BreakdownChart({ breakdown }: { breakdown: Record<string, number> }) {
  const data = Object.entries(breakdown).map(([category, value]) => ({
    category: categoryLabel(category),
    value,
  }));
  return (
    <div className="h-52 w-full rounded-[6px] border border-white/15 bg-[#0C241B] p-3">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ left: 6, right: 18 }}>
          <XAxis
            type="number"
            tick={{ fill: "#B7CBC0", fontSize: 12 }}
            axisLine={{ stroke: "#2B624A" }}
            tickLine={false}
          />
          <YAxis
            type="category"
            dataKey="category"
            width={84}
            tick={{ fill: "#FFFFFF", fontSize: 12 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "#29170E",
              borderColor: "#E87A33",
              color: "#FFFFFF",
              borderRadius: "6px",
              fontSize: "12px",
            }}
          />
          <Bar dataKey="value" radius={[0, 4, 4, 0]}>
            {data.map((entry, index) => (
              <Cell
                key={entry.category}
                fill={
                  SERIES_COLORS[entry.category.toLowerCase()] ??
                  FALLBACK_COLORS[index % FALLBACK_COLORS.length]
                }
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CarbonModule() {
  const { user } = useAuth();
  const token = user?.token ?? null;
  const canRunInstitutional = user ? INSTITUTIONAL_ROLES.has(user.role) : false;

  const [scope, setScope] = useState<CarbonScope>("individual");
  const [periodLabel, setPeriodLabel] = useState("monthly");
  const [days, setDays] = useState("30");
  const [mode, setMode] = useState("");
  const [kmPerDay, setKmPerDay] = useState("10");
  const [kwh, setKwh] = useState("120");
  const [electricityKey, setElectricityKey] = useState("");
  const [wasteKg, setWasteKg] = useState("20");
  const [recycledPct, setRecycledPct] = useState(40);

  const [factors, setFactors] = useState<EmissionFactor[]>([]);
  const [factorsLoaded, setFactorsLoaded] = useState(false);
  const [factorsLoading, setFactorsLoading] = useState(false);
  const [factorsError, setFactorsError] = useState<string | null>(null);
  const [factorsReload, setFactorsReload] = useState(0);

  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [calculating, setCalculating] = useState(false);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [result, setResult] = useState<CarbonCalculationResult | null>(null);

  const [history, setHistory] = useState<CarbonHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyReload, setHistoryReload] = useState(0);

  useEffect(() => {
    if (!canRunInstitutional && scope === "institutional") {
      setScope("individual");
    }
  }, [canRunInstitutional, scope]);

  useEffect(() => {
    if (!token) {
      setFactors([]);
      setFactorsLoaded(false);
      setFactorsLoading(false);
      setFactorsError(null);
      return;
    }
    let cancelled = false;
    setFactorsLoaded(false);
    setFactorsLoading(true);
    setFactorsError(null);
    fetchCarbonFactors(token)
      .then((rows) => {
        if (cancelled) return;
        setFactors(rows);
        setFactorsLoaded(true);
      })
      .catch((err) => {
        if (cancelled) return;
        setFactors([]);
        setFactorsError(describeApiError(err, "Could not load emission factors."));
      })
      .finally(() => {
        if (!cancelled) setFactorsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, factorsReload]);

  const factorByKey = useMemo(() => latestFactorsByKey(factors), [factors]);
  const transportFactors = useMemo(
    () => [...factorByKey.values()].filter((factor) => factor.category === "transport"),
    [factorByKey]
  );
  const electricityFactors = useMemo(
    () => [...factorByKey.values()].filter((factor) => factor.category === "electricity"),
    [factorByKey]
  );

  useEffect(() => {
    if (transportFactors.length === 0) {
      setMode("");
      return;
    }
    if (!transportFactors.some((factor) => factor.factor_key === mode)) {
      const preferred = transportFactors.find((factor) => factor.factor_key === "matatu_bus");
      setMode((preferred ?? transportFactors[0]).factor_key);
    }
  }, [transportFactors, mode]);

  useEffect(() => {
    if (electricityFactors.length === 0) {
      setElectricityKey("");
      return;
    }
    if (!electricityFactors.some((factor) => factor.factor_key === electricityKey)) {
      const preferred = electricityFactors.find((factor) => factor.factor_key === "grid_ke");
      setElectricityKey((preferred ?? electricityFactors[0]).factor_key);
    }
  }, [electricityFactors, electricityKey]);

  const selectedTransport = factorByKey.get(factorMapKey("transport", mode));
  const selectedElectricity = factorByKey.get(factorMapKey("electricity", electricityKey));
  const landfillFactor = factorByKey.get(factorMapKey("waste", "landfill_mixed"));
  const divertedFactor = factorByKey.get(factorMapKey("waste", "diverted_recycled"));

  // Factors whose verification_status is not "verified": using them makes the
  // calculation PROVISIONAL, not an authoritative carbon footprint.
  const pendingFactorKeys = useMemo(() => {
    const keys: string[] = [];
    for (const f of [selectedTransport, selectedElectricity, landfillFactor, divertedFactor]) {
      if (f && f.verification_status !== "verified") {
        keys.push(`${f.category}:${f.factor_key} (${verificationLabel(f.verification_status)})`);
      }
    }
    return keys;
  }, [selectedTransport, selectedElectricity, landfillFactor, divertedFactor]);

  const missingFactors = useMemo(() => {
    if (!token || !factorsLoaded || factorsLoading || factorsError) return [];
    const missing: string[] = [];
    if (!selectedTransport) {
      missing.push(`transport:${mode || "matatu_bus"}`);
    }
    if (!selectedElectricity) {
      missing.push(`electricity:${electricityKey || "grid_ke"}`);
    }
    if (!landfillFactor) missing.push("waste:landfill_mixed");
    if (!divertedFactor) missing.push("waste:diverted_recycled");
    return missing;
  }, [
    token,
    factorsLoaded,
    factorsLoading,
    factorsError,
    selectedTransport,
    selectedElectricity,
    landfillFactor,
    divertedFactor,
    mode,
    electricityKey,
  ]);

  useEffect(() => {
    if (!token) {
      setHistory([]);
      setHistoryLoading(false);
      setHistoryError(null);
      return;
    }
    if (scope === "institutional" && !canRunInstitutional) {
      setHistory([]);
      setHistoryLoading(false);
      setHistoryError("Your role is not authorized to view institutional carbon history.");
      return;
    }
    let cancelled = false;
    setHistoryLoading(true);
    setHistoryError(null);
    fetchCarbonHistory(token, scope)
      .then((rows) => {
        if (!cancelled) setHistory(rows);
      })
      .catch((err) => {
        if (cancelled) return;
        setHistory([]);
        setHistoryError(describeApiError(err, "Could not load saved calculations."));
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, scope, canRunInstitutional, historyReload]);

  const changeScope = (next: CarbonScope) => {
    if (next === scope) return;
    if (next === "institutional" && !canRunInstitutional) return;
    setScope(next);
    setResult(null);
    setCalcError(null);
    setValidationErrors([]);
  };

  const validate = (): { errors: string[]; parsed?: { daysNum: number; kmNum: number; kwhNum: number; wasteNum: number } } => {
    const errors: string[] = [];
    const daysNum = Number(days);
    const kmNum = kmPerDay.trim() === "" ? NaN : Number(kmPerDay);
    const kwhNum = kwh.trim() === "" ? NaN : Number(kwh);
    const wasteNum = wasteKg.trim() === "" ? NaN : Number(wasteKg);

    if (!Number.isInteger(daysNum) || daysNum < 1 || daysNum > 366) {
      errors.push("Period must be a whole number of days between 1 and 366.");
    }
    if (!Number.isFinite(kmNum) || kmNum < 0) {
      errors.push("Daily commute must be a non-negative number.");
    }
    if (!Number.isFinite(kwhNum) || kwhNum < 0) {
      errors.push("Electricity must be a non-negative number.");
    }
    if (!Number.isFinite(wasteNum) || wasteNum < 0) {
      errors.push("Waste generated must be a non-negative number.");
    }
    if (recycledPct < 0 || recycledPct > 100) {
      errors.push("Diverted fraction must be between 0% and 100%.");
    }
    const label = periodLabel.trim();
    if (label.length === 0 || label.length > 40) {
      errors.push("Period label is required and must be 40 characters or fewer.");
    }
    if (missingFactors.length > 0) {
      errors.push(
        `Missing emission factors in the backend catalogue: ${missingFactors.join(", ")}. Ask an administrator to add the required factor versions.`
      );
    }
    if (errors.length > 0) return { errors };
    return { errors, parsed: { daysNum, kmNum, kwhNum, wasteNum } };
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setCalcError(null);
    const { errors, parsed } = validate();
    setValidationErrors(errors);
    if (errors.length > 0 || !parsed || !token || !selectedTransport || !selectedElectricity) {
      return;
    }

    setCalculating(true);
    try {
      const calculation = await calculateCarbonFootprint(token, {
        scope,
        period_label: periodLabel.trim(),
        days_in_period: parsed.daysNum,
        transport_mode_key: selectedTransport.factor_key,
        transport_km_per_day: parsed.kmNum,
        electricity_kwh: parsed.kwhNum,
        electricity_factor_key: selectedElectricity.factor_key,
        waste_kg: parsed.wasteNum,
        recycled_fraction: recycledPct / 100,
      });
      setResult(calculation);
      setHistoryReload((value) => value + 1);
    } catch (err) {
      setCalcError(describeApiError(err, "Calculation failed. Please try again."));
    } finally {
      setCalculating(false);
    }
  };

  if (!user || !token) {
    return (
      <div className="space-y-4">
        <div className="border-b border-[#2B624A] pb-4">
          <h2 className="font-display text-2xl font-bold text-white">Carbon footprint calculator</h2>
          <p className="mt-1 text-sm text-[#B7CBC0]">
            Calculations run on the authenticated EcoLearn API using versioned emission factors.
          </p>
        </div>
        <div
          role="status"
          className="rounded-[8px] border border-[#E5884A] bg-[#3B2418] p-5 text-sm text-[#FFE3D1]"
        >
          <p className="font-semibold text-white">Live authenticated session required</p>
          <p className="mt-2">
            {user?.previewOnly
              ? "Preview mode has no real access token, so the carbon API cannot be called. Sign in with a real account to load emission factors, calculate, and view saved history."
              : "Your session is missing an access token. Sign in again to use the carbon calculator."}
          </p>
        </div>
      </div>
    );
  }

  const resultChartData = result ? result.breakdown_kg_co2e : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B624A] pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            Carbon footprint calculator
          </h2>
          <p className="mt-1 text-sm text-[#B7CBC0]">
            Deterministic Python formula via{" "}
            <code className="rounded bg-black/25 px-1.5 py-0.5 text-xs text-[#FFCAA5]">
              POST /api/carbon/calculate
            </code>
            . No LLM math and no local emission factors.
          </p>
        </div>
        {result ? (
          <StatusPill tone="coffee" label={`Formula ${result.formula_version}`} />
        ) : (
          <StatusPill tone="muted" label="Awaiting API calculation" />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-[#B7CBC0]">Calculation scope</span>
        <button
          type="button"
          aria-pressed={scope === "individual"}
          onClick={() => changeScope("individual")}
          className={`rounded-[5px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
            scope === "individual"
              ? "border-[#E5884A] bg-[#B84E10] text-white"
              : "border-[#2B624A] bg-[#143628] text-[#B7CBC0] hover:text-white"
          }`}
        >
          Individual (my history)
        </button>
        {canRunInstitutional ? (
          <button
            type="button"
            aria-pressed={scope === "institutional"}
            onClick={() => changeScope("institutional")}
            className={`rounded-[5px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
              scope === "institutional"
                ? "border-[#E5884A] bg-[#B84E10] text-white"
                : "border-[#2B624A] bg-[#143628] text-[#B7CBC0] hover:text-white"
            }`}
          >
            Institutional
          </button>
        ) : (
          <span className="text-xs text-[#9EB9AA]">
            Institutional scope is limited to facilities staff, management, and admins.
          </span>
        )}
      </div>

      {factorsLoading ? (
        <div
          role="status"
          className="rounded-[8px] border border-[#2B624A] bg-[#143628] px-5 py-4 text-sm text-[#B7CBC0]"
        >
          Loading emission factors from the API…
        </div>
      ) : null}

      {factorsError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[#E5884A] bg-[#3B2418] px-5 py-4 text-sm text-[#FFE3D1]"
        >
          <span>
            <strong className="text-white">Could not load emission factors.</strong> {factorsError}
          </span>
          <button
            type="button"
            onClick={() => setFactorsReload((value) => value + 1)}
            className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#E5884A] bg-[#B84E10] px-3 py-1.5 text-xs font-semibold text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : null}

      {!factorsLoading && !factorsError && missingFactors.length > 0 ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-[8px] border border-[#E5884A] bg-[#3B2418] px-5 py-4 text-sm text-[#FFE3D1]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#E87A33]" aria-hidden="true" />
          <div>
            <p className="font-semibold text-white">Missing emission factors</p>
            <p className="mt-1">
              The API catalogue does not contain every factor required for a calculation:{" "}
              <code className="rounded bg-black/25 px-1.5 py-0.5 text-xs">
                {missingFactors.join(", ")}
              </code>
              . Calculations are disabled until an administrator adds these factor versions via the
              backend; no fallback values are used.
            </p>
          </div>
        </div>
      ) : null}

      {!factorsLoading && !factorsError && factorsLoaded && pendingFactorKeys.length > 0 ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-[8px] border border-[#B88463] bg-[#3B2418] px-5 py-4 text-sm text-[#FFE3D1]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#E87A33]" aria-hidden="true" />
          <div>
            <p className="font-semibold text-white">Provisional calculation — pending factors</p>
            <p className="mt-1">
              This calculation will use emission factors that are still awaiting primary PDF
              verification: <code className="rounded bg-black/25 px-1.5 py-0.5 text-xs">
                {pendingFactorKeys.join(", ")}
              </code>
              . The result will be marked <strong className="text-[#F6B384]">provisional</strong> and is
              <strong className="text-[#F6B384]">NOT</strong> an authoritative carbon footprint until every
              factor used is verified.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="space-y-4 rounded-[8px] border border-[#2B624A] bg-[#143628] p-5 lg:col-span-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Calculator className="h-4 w-4 text-[#E87A33]" aria-hidden="true" />
            <span>Activity inputs</span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-medium text-[#B7CBC0]">
                Period label
                <input
                  type="text"
                  maxLength={40}
                  value={periodLabel}
                  onChange={(e) => setPeriodLabel(e.target.value)}
                  className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="block text-xs font-medium text-[#B7CBC0]">
                Period (days)
                <input
                  type="number"
                  min={1}
                  max={366}
                  step={1}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                  className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-2 text-sm text-white tabular-nums"
                />
              </label>
            </div>

            <label className="block text-xs font-medium text-[#B7CBC0]">
              Daily commute (km)
              <input
                type="number"
                min={0}
                step="any"
                value={kmPerDay}
                onChange={(e) => setKmPerDay(e.target.value)}
                className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-2 text-sm text-white tabular-nums"
              />
            </label>

            <div>
              <label className="block text-xs font-medium text-[#B7CBC0]">
                Transport mode (from API factors)
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                  disabled={transportFactors.length === 0}
                  className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-2 text-sm text-white disabled:opacity-60"
                >
                  {transportFactors.length === 0 ? (
                    <option value="">No transport factors available</option>
                  ) : null}
                  {transportFactors.map((factor) => (
                    <option key={factor.id} value={factor.factor_key}>
                      {factor.label} ({factor.value} {factor.unit})
                    </option>
                  ))}
                </select>
              </label>
              {selectedTransport ? <FactorMeta factor={selectedTransport} /> : null}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-medium text-[#B7CBC0]">
                Electricity (kWh)
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={kwh}
                  onChange={(e) => setKwh(e.target.value)}
                  className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-2 text-sm text-white tabular-nums"
                />
              </label>
              <label className="block text-xs font-medium text-[#B7CBC0]">
                Waste generated (kg)
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={wasteKg}
                  onChange={(e) => setWasteKg(e.target.value)}
                  className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-2 text-sm text-white tabular-nums"
                />
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#B7CBC0]">
                Electricity factor (from API factors)
                <select
                  value={electricityKey}
                  onChange={(e) => setElectricityKey(e.target.value)}
                  disabled={electricityFactors.length === 0}
                  className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-2 text-sm text-white disabled:opacity-60"
                >
                  {electricityFactors.length === 0 ? (
                    <option value="">No electricity factors available</option>
                  ) : null}
                  {electricityFactors.map((factor) => (
                    <option key={factor.id} value={factor.factor_key}>
                      {factor.label} ({factor.value} {factor.unit})
                    </option>
                  ))}
                </select>
              </label>
              {selectedElectricity ? <FactorMeta factor={selectedElectricity} /> : null}
            </div>

            <div>
              <label className="block text-xs font-medium text-[#B7CBC0]">
                Diverted / recycled fraction:{" "}
                <span className="font-semibold text-white tabular-nums">{recycledPct}%</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={recycledPct}
                  onChange={(e) => setRecycledPct(Number(e.target.value))}
                  style={{
                    background: `linear-gradient(to right, #B84E10 0%, #E87A33 ${recycledPct}%, #0C241B ${recycledPct}%, #0C241B 100%)`,
                  }}
                  className="brand-slider mt-2 w-full"
                />
              </label>
              <div className="mt-2 space-y-1.5 text-[11px] text-[#B7CBC0]">
                <p className="font-semibold text-[#EADBD0]">Waste factors used by the backend</p>
                {landfillFactor ? (
                  <div>
                    <p>
                      Landfill ({100 - recycledPct}%): {landfillFactor.label} — {landfillFactor.value}{" "}
                      {landfillFactor.unit}
                    </p>
                    <FactorMeta factor={landfillFactor} />
                  </div>
                ) : (
                  <p>Landfill factor (waste:landfill_mixed) is missing from the API catalogue.</p>
                )}
                {divertedFactor ? (
                  <div>
                    <p>
                      Diverted ({recycledPct}%): {divertedFactor.label} — {divertedFactor.value}{" "}
                      {divertedFactor.unit}
                    </p>
                    <FactorMeta factor={divertedFactor} />
                  </div>
                ) : (
                  <p>Diverted factor (waste:diverted_recycled) is missing from the API catalogue.</p>
                )}
              </div>
            </div>

            {validationErrors.length > 0 ? (
              <div
                role="alert"
                className="rounded-[6px] border border-[#E5884A] bg-[#3B2418] px-3 py-2 text-xs text-[#FFE3D1]"
              >
                <ul className="list-disc space-y-1 pl-4">
                  {validationErrors.map((error) => (
                    <li key={error}>{error}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {calcError ? (
              <div
                role="alert"
                className="rounded-[6px] border border-[#E5884A] bg-[#3B2418] px-3 py-2 text-xs text-[#FFE3D1]"
              >
                {calcError}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={
                calculating ||
                factorsLoading ||
                !factorsLoaded ||
                Boolean(factorsError) ||
                missingFactors.length > 0 ||
                !selectedTransport ||
                !selectedElectricity
              }
              aria-busy={calculating}
              className="w-full rounded-[5px] border border-[#E5884A] bg-[#B84E10] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {calculating ? "Calculating via API…" : `Calculate ${scope} footprint`}
            </button>
            <p className="text-[11px] text-[#9EB9AA]">
              Factor values are loaded from <code>GET /api/carbon/factors</code> and all arithmetic is
              performed by the backend formula. Results are saved to your calculation history.
            </p>
          </form>
        </section>

        <section className="space-y-4 lg:col-span-7">
          {result ? (
            <div className="rounded-[8px] border border-[#E5884A] bg-gradient-to-br from-[#B84E10] to-[#9E3F0B] p-5 text-white shadow-md">
              {result.provisional ? (
                <div className="mb-4 rounded-[5px] border border-[#B88463] bg-[#3B2418]/90 px-4 py-3 text-sm text-[#FFE3D1]">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#E87A33]" aria-hidden="true" />
                    <div>
                      <p className="font-semibold text-white">Provisional calculation</p>
                      <p className="mt-1 text-xs">
                        This footprint used at least one emission factor still awaiting primary PDF
                        verification. It is <strong className="text-[#F6B384]">NOT</strong> an
                        authoritative carbon footprint until every factor used is verified.
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}
              <div className="flex flex-wrap items-baseline justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-[#FFE3D1]">
                    {categoryLabel(result.scope)} footprint · saved {formatTimestamp(result.created_at)}
                  </p>
                  <p className="mt-1 font-display text-4xl font-bold text-white tabular-nums">
                    {result.total_kg_co2e.toFixed(2)}{" "}
                    <span className="text-lg font-normal text-[#FFE3D1]">kg CO2e</span>
                  </p>
                </div>
                <StatusPill
                  tone="coffee"
                  label={`Largest: ${categoryLabel(result.largest_category)}`}
                />
              </div>
              <div className="mt-5">
                {resultChartData ? <BreakdownChart breakdown={resultChartData} /> : null}
              </div>
              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {Object.entries(result.breakdown_kg_co2e).map(([category, value]) => (
                  <div
                    key={category}
                    className="rounded-[5px] border border-white/15 bg-black/20 px-3 py-2 text-xs"
                  >
                    <p className="text-[#FFE3D1]">{categoryLabel(category)}</p>
                    <p className="mt-0.5 font-semibold text-white tabular-nums">
                      {value.toFixed(4)} kg CO2e
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-[8px] border border-dashed border-[#6B4531] bg-[#29170E]/85 px-5 py-7 text-sm">
              <p className="font-semibold text-white">No calculation run in this session yet</p>
              <p className="mt-2 max-w-lg text-[#EADBD0]">
                Enter your activity data and submit to <code>POST /api/carbon/calculate</code>. The
                backend response will show the footprint, calculation breakdown, factor versions,
                source citations, verification status, assumptions, and recommendations.
              </p>
            </div>
          )}

          {result ? (
            <>
              <div className="rounded-[8px] border border-[#6B4531] bg-[#3B2418] p-5 text-sm">
                <p className="font-semibold text-white">Assumptions from the calculation engine</p>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[#EADBD0]">
                  {result.assumptions.map((assumption) => (
                    <li key={assumption}>{assumption}</li>
                  ))}
                </ul>
                {result.recommendations.length > 0 ? (
                  <>
                    <p className="mt-4 font-semibold text-white">Reduction focus</p>
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[#FFE3D1]">
                      {result.recommendations.map((recommendation) => (
                        <li key={recommendation}>{recommendation}</li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </div>

              <div className="rounded-[8px] border border-[#2B624A] bg-[#143628] p-5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-white">Emission factors used (snapshot)</p>
                  <StatusPill tone="coffee" label={`Formula ${result.formula_version}`} />
                </div>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#2B624A] text-[#B7CBC0]">
                        <th className="py-2 pr-3 font-medium">Factor</th>
                        <th className="py-2 pr-3 font-medium">Value</th>
                        <th className="py-2 pr-3 font-medium">Version</th>
                        <th className="py-2 pr-3 font-medium">Verification</th>
                        <th className="py-2 font-medium">Source citation</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.factors_snapshot.map((factor) => (
                        <tr
                          key={`${factor.category}:${factor.factor_key}:${factor.factor_version}`}
                          className="border-b border-[#2B624A]/50 align-top text-[#EADBD0]"
                        >
                          <td className="py-2 pr-3">
                            <span className="font-medium text-white">
                              {categoryLabel(factor.category)}
                            </span>
                            <br />
                            <code className="text-[11px] text-[#B7CBC0]">{factor.factor_key}</code>
                          </td>
                          <td className="py-2 pr-3 tabular-nums">
                            {factor.value} {factor.unit}
                          </td>
                          <td className="py-2 pr-3">{factor.factor_version}</td>
                          <td className="py-2 pr-3">
                            <StatusPill
                              tone={verificationTone(factor.verification_status)}
                              label={verificationLabel(factor.verification_status)}
                            />
                          </td>
                          <td className="py-2">{factor.source_citation}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : null}
        </section>
      </div>

      <section className="space-y-3 rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              Saved calculations · {scope}
            </h3>
            <p className="text-xs text-[#B7CBC0]">
              Loaded from <code>GET /api/carbon/history?scope={scope}</code> (most recent 100).
            </p>
          </div>
          <button
            type="button"
            onClick={() => setHistoryReload((value) => value + 1)}
            className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-1.5 text-xs font-semibold text-[#EADBD0] hover:border-[#E87A33] hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
        </div>

        {historyLoading ? (
          <div role="status" className="text-sm text-[#B7CBC0]">
            Loading saved calculations…
          </div>
        ) : historyError ? (
          <div
            role="alert"
            className="rounded-[6px] border border-[#E5884A] bg-[#3B2418] px-3 py-2 text-xs text-[#FFE3D1]"
          >
            {historyError}
          </div>
        ) : history.length === 0 ? (
          <div className="rounded-[6px] border border-dashed border-[#6B4531] bg-[#29170E]/70 px-4 py-5 text-sm text-[#EADBD0]">
            No saved {scope} calculations yet. Run a calculation above and it will appear here.
          </div>
        ) : (
          <ul className="space-y-3">
            {history.map((item) => (
              <li
                key={item.id}
                className="rounded-[6px] border border-[#2B624A] bg-[#0C241B] p-4 text-sm"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <p className="font-semibold text-white">
                      {item.period_label} · {categoryLabel(item.scope)}
                    </p>
                    <p className="text-xs text-[#B7CBC0]">
                      {formatTimestamp(item.created_at)} · formula {item.formula_version}
                    </p>
                  </div>
                  <p className="font-semibold text-[#FFCAA5] tabular-nums">
                    {item.total_kg_co2e.toFixed(2)} kg CO2e
                  </p>
                </div>
                <p className="mt-1 text-xs text-[#B7CBC0]">
                  Largest category: {categoryLabel(item.largest_category)}
                </p>
                {item.provisional ? (
                  <p className="mt-1 text-xs text-[#F6B384]">
                    <strong>Provisional:</strong> used pending (unverified) emission factors — not an
                    authoritative footprint.
                  </p>
                ) : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  {Object.entries(item.breakdown_kg_co2e).map(([category, value]) => (
                    <span
                      key={category}
                      className="rounded-[4px] border border-[#2B624A] bg-[#143628] px-2 py-1 text-xs text-[#EADBD0] tabular-nums"
                    >
                      {categoryLabel(category)}: {value.toFixed(4)} kg
                    </span>
                  ))}
                </div>
                <details className="mt-3 text-xs text-[#B7CBC0]">
                  <summary className="cursor-pointer font-medium text-[#EADBD0]">
                    Factor snapshot ({item.factors_snapshot.length} factors)
                  </summary>
                  <ul className="mt-2 space-y-2">
                    {item.factors_snapshot.map((factor) => (
                      <li
                        key={`${item.id}:${factor.category}:${factor.factor_key}:${factor.factor_version}`}
                        className="rounded-[4px] border border-[#2B624A] bg-[#143628] px-3 py-2"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-white">
                            {categoryLabel(factor.category)} · {factor.factor_key}
                          </span>
                          <span className="tabular-nums">
                            {factor.value} {factor.unit}
                          </span>
                          <span>v{factor.factor_version}</span>
                          <StatusPill
                            tone={verificationTone(factor.verification_status)}
                            label={verificationLabel(factor.verification_status)}
                          />
                        </div>
                        <p className="mt-1">Source: {factor.source_citation}</p>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
