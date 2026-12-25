import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, Calculator, Info, Leaf, RefreshCw } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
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
  transport: "#B84E10",
  electricity: "#1B4332",
  waste: "#3B2418",
  diet: "#D9922B",
};

const FALLBACK_COLORS = ["#B84E10", "#1B4332", "#3B2418", "#D9922B", "#1C6E8C"];
const INSTITUTIONAL_ROLES = new Set(["facilities_staff", "management", "admin"]);

function factorMapKey(category: string, factorKey: string): string {
  return `${category}:${factorKey}`;
}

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
  if (status === "pending_primary_pdf_check") return "Pending PDF check";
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
    if (err.status === 401) return "Your session is invalid or expired. Sign in again to continue.";
    if (err.status === 403) return err.message || "Your role is not authorized for this action.";
    if (err.status === 404) return err.message || "A required emission factor is missing from the backend catalogue.";
    if (err.status === 422) return "The API rejected some of these inputs. Check your values and try again.";
    return err.message || fallback;
  }
  return err instanceof Error ? err.message : fallback;
}

function FactorMeta({ factor }: { factor: EmissionFactor }) {
  return (
    <div className="mt-1.5 space-y-1 rounded-[8px] border border-[#E2E8E4] bg-[#F7F9F8] px-3 py-2 text-[11px] text-[#52645A]">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold text-[#0C241B]">{factor.factor_version}</span>
        <StatusPill
          tone={verificationTone(factor.verification_status)}
          label={verificationLabel(factor.verification_status)}
        />
      </div>
      <p>
        Source: <span className="text-[#344A3F]">{factor.source_citation}</span>
      </p>
    </div>
  );
}

function BreakdownCharts({ breakdown }: { breakdown: Record<string, number> }) {
  const data = Object.entries(breakdown).map(([category, value], index) => ({
    category: categoryLabel(category),
    value: Number(value.toFixed(2)),
    fill:
      SERIES_COLORS[category.toLowerCase()] ??
      FALLBACK_COLORS[index % FALLBACK_COLORS.length],
  }));

  return (
    <div className="grid grid-cols-1 gap-4 rounded-[12px] border border-[#E2E8E4] bg-white p-4 sm:grid-cols-12">
      <div className="h-48 sm:col-span-7">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ left: 6, right: 18, top: 8, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#EDF1EE" horizontal={false} />
            <XAxis
              type="number"
              tick={{ fill: "#566B60", fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              type="category"
              dataKey="category"
              width={86}
              tick={{ fill: "#0C241B", fontSize: 12, fontWeight: 500 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              formatter={(v: number) => [`${v.toFixed(2)} kg CO₂e`, "Emissions"]}
              contentStyle={{
                backgroundColor: "#FFFFFF",
                borderColor: "#DFE6E1",
                color: "#0C241B",
                borderRadius: "8px",
                fontSize: "12px",
              }}
            />
            <Bar dataKey="value" radius={[0, 6, 6, 0]} animationDuration={650} animationEasing="ease-out">
              {data.map((entry) => (
                <Cell key={entry.category} fill={entry.fill} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-col items-center justify-center sm:col-span-5">
        <div className="h-36 w-36">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={data}
                dataKey="value"
                nameKey="category"
                innerRadius={36}
                outerRadius={58}
                paddingAngle={2}
                animationDuration={700}
                animationEasing="ease-out"
              >
                {data.map((entry) => (
                  <Cell key={entry.category} fill={entry.fill} />
                ))}
              </Pie>
              <Tooltip
                formatter={(v: number) => [`${v.toFixed(2)} kg CO₂e`, "Share"]}
                contentStyle={{ borderRadius: 8, fontSize: 12 }}
              />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-1 flex flex-wrap justify-center gap-2.5 text-[11px] text-[#344A3F]">
          {data.map((d) => (
            <span key={d.category} className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: d.fill }} />
              {d.category}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/* Preview-only interactive layout so stakeholders can explore the chart UX without a token.
 * Clearly flagged as illustrative; signed-in sessions strictly run POST /api/carbon/calculate. */
function CarbonPreviewMode() {
  const [km, setKm] = useState(10);
  const [kwh, setKwh] = useState(120);
  const [wasteKg, setWasteKg] = useState(20);
  const [recycledPct, setRecycledPct] = useState(40);

  const previewBreakdown = useMemo(() => {
    const transport = km * 30 * 0.089;
    const electricity = kwh * 0.14;
    const waste = wasteKg * ((1 - recycledPct / 100) * 0.58 + (recycledPct / 100) * 0.04);
    return { transport, electricity, waste };
  }, [km, kwh, wasteKg, recycledPct]);

  const total = previewBreakdown.transport + previewBreakdown.electricity + previewBreakdown.waste;
  const largest = Object.entries(previewBreakdown).sort((a, b) => b[1] - a[1])[0][0];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8E4] pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0C241B]">Carbon footprint calculator</h1>
          <p className="mt-1 text-sm text-[#566B60]">
            Transparent formula-based estimates with versioned factors and cited assumptions.
          </p>
        </div>
        <StatusPill tone="coffee" label="Interactive preview" />
      </div>

      <div
        role="status"
        className="flex items-start gap-3 rounded-[10px] border border-[#E6C7AE] bg-[#FAF3ED] px-4 py-3 text-sm text-[#4A2E1F]"
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
        <div>
          <span className="font-semibold text-[#3B2418]">Preview estimator only.</span>{" "}
          Sign in with your EcoLearn account to load verified campus emission factors and save your personal carbon history.
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="eco-card space-y-5 p-5 lg:col-span-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0C241B]">
            <Calculator className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
            <span>Explore interactive inputs</span>
          </div>

          <label className="block text-xs font-medium text-[#344A3F]">
            Daily commute: <strong className="text-[#0C241B] tabular-nums">{km} km</strong>
            <input
              type="range"
              min={0}
              max={60}
              value={km}
              onChange={(e) => setKm(Number(e.target.value))}
              className="brand-slider mt-2 w-full"
            />
          </label>

          <label className="block text-xs font-medium text-[#344A3F]">
            Monthly electricity: <strong className="text-[#0C241B] tabular-nums">{kwh} kWh</strong>
            <input
              type="range"
              min={0}
              max={500}
              step={5}
              value={kwh}
              onChange={(e) => setKwh(Number(e.target.value))}
              className="brand-slider mt-2 w-full"
            />
          </label>

          <label className="block text-xs font-medium text-[#344A3F]">
            Monthly waste generated: <strong className="text-[#0C241B] tabular-nums">{wasteKg} kg</strong>
            <input
              type="range"
              min={0}
              max={100}
              value={wasteKg}
              onChange={(e) => setWasteKg(Number(e.target.value))}
              className="brand-slider mt-2 w-full"
            />
          </label>

          <label className="block text-xs font-medium text-[#344A3F]">
            Diverted / recycled fraction:{" "}
            <strong className="text-[#1B4332] tabular-nums">{recycledPct}%</strong>
            <input
              type="range"
              min={0}
              max={100}
              value={recycledPct}
              onChange={(e) => setRecycledPct(Number(e.target.value))}
              className="brand-slider mt-2 w-full"
            />
          </label>
        </section>

        <section className="space-y-4 lg:col-span-7">
          <div className="rounded-[14px] bg-[#0C241B] p-6 text-white shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-[#C2DACB]">Illustrative monthly estimate</p>
                <p className="mt-1 font-display text-4xl font-bold text-white tabular-nums">
                  {total.toFixed(1)}{" "}
                  <span className="text-base font-normal text-[#C2DACB]">kg CO₂e</span>
                </p>
              </div>
              <span className="rounded-full bg-[#B84E10] px-3 py-1 text-xs font-semibold text-white">
                Largest: {categoryLabel(largest)}
              </span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2.5">
              {Object.entries(previewBreakdown).map(([cat, val]) => (
                <div key={cat} className="rounded-[9px] bg-white/10 px-3 py-2 text-xs">
                  <p className="text-[#C2DACB]">{categoryLabel(cat)}</p>
                  <p className="mt-0.5 font-display text-sm font-bold text-white tabular-nums">
                    {val.toFixed(1)} kg
                  </p>
                </div>
              ))}
            </div>
          </div>

          <BreakdownCharts breakdown={previewBreakdown} />
        </section>
      </div>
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
    if (!canRunInstitutional && scope === "institutional") setScope("individual");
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
    () => [...factorByKey.values()].filter((f) => f.category === "transport"),
    [factorByKey]
  );
  const electricityFactors = useMemo(
    () => [...factorByKey.values()].filter((f) => f.category === "electricity"),
    [factorByKey]
  );

  useEffect(() => {
    if (transportFactors.length === 0) {
      setMode("");
      return;
    }
    if (!transportFactors.some((f) => f.factor_key === mode)) {
      const preferred = transportFactors.find((f) => f.factor_key === "matatu_bus");
      setMode((preferred ?? transportFactors[0]).factor_key);
    }
  }, [transportFactors, mode]);

  useEffect(() => {
    if (electricityFactors.length === 0) {
      setElectricityKey("");
      return;
    }
    if (!electricityFactors.some((f) => f.factor_key === electricityKey)) {
      const preferred = electricityFactors.find((f) => f.factor_key === "grid_ke");
      setElectricityKey((preferred ?? electricityFactors[0]).factor_key);
    }
  }, [electricityFactors, electricityKey]);

  const selectedTransport = factorByKey.get(factorMapKey("transport", mode));
  const selectedElectricity = factorByKey.get(factorMapKey("electricity", electricityKey));
  const landfillFactor = factorByKey.get(factorMapKey("waste", "landfill_mixed"));
  const divertedFactor = factorByKey.get(factorMapKey("waste", "diverted_recycled"));

  const missingFactors = useMemo(() => {
    if (!token || !factorsLoaded || factorsLoading || factorsError) return [];
    const missing: string[] = [];
    if (!selectedTransport) missing.push(`transport:${mode || "matatu_bus"}`);
    if (!selectedElectricity) missing.push(`electricity:${electricityKey || "grid_ke"}`);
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

  const validate = () => {
    const errors: string[] = [];
    const daysNum = Number(days);
    const kmNum = kmPerDay.trim() === "" ? NaN : Number(kmPerDay);
    const kwhNum = kwh.trim() === "" ? NaN : Number(kwh);
    const wasteNum = wasteKg.trim() === "" ? NaN : Number(wasteKg);

    if (!Number.isInteger(daysNum) || daysNum < 1 || daysNum > 366) {
      errors.push("Period must be a whole number of days between 1 and 366.");
    }
    if (!Number.isFinite(kmNum) || kmNum < 0) errors.push("Daily commute must be a non-negative number.");
    if (!Number.isFinite(kwhNum) || kwhNum < 0) errors.push("Electricity must be a non-negative number.");
    if (!Number.isFinite(wasteNum) || wasteNum < 0) errors.push("Waste generated must be a non-negative number.");
    if (recycledPct < 0 || recycledPct > 100) errors.push("Diverted fraction must be between 0% and 100%.");
    const label = periodLabel.trim();
    if (label.length === 0 || label.length > 40) errors.push("Period label is required and must be 40 characters or fewer.");
    if (missingFactors.length > 0) {
      errors.push(`Missing emission factors in the backend catalogue: ${missingFactors.join(", ")}.`);
    }
    if (errors.length > 0) return { errors };
    return { errors, parsed: { daysNum, kmNum, kwhNum, wasteNum } };
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setCalcError(null);
    const { errors, parsed } = validate();
    setValidationErrors(errors);
    if (errors.length > 0 || !parsed || !token || !selectedTransport || !selectedElectricity) return;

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
      setHistoryReload((v) => v + 1);
    } catch (err) {
      setCalcError(describeApiError(err, "Calculation failed. Please try again."));
    } finally {
      setCalculating(false);
    }
  };

  if (!user || !token) {
    return <CarbonPreviewMode />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8E4] pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0C241B]">
            Carbon <span className="text-[#B84E10]">calculator</span>
          </h1>
          <p className="mt-1 text-sm text-[#566B60]">
            Transparent formula-based estimates using versioned, cited emission factors.
          </p>
        </div>
        {result ? (
          <StatusPill tone="forest" label={`Formula ${result.formula_version}`} />
        ) : (
          <StatusPill tone="muted" label="Awaiting calculation" />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-[#566B60]">Scope</span>
        <button
          type="button"
          aria-pressed={scope === "individual"}
          onClick={() => changeScope("individual")}
          className={`rounded-[8px] border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
            scope === "individual"
              ? "border-[#B84E10] bg-[#B84E10] text-white"
              : "border-[#DCE3DF] bg-white text-[#344A3F] hover:border-[#B84E10]/50"
          }`}
        >
          Individual
        </button>
        {canRunInstitutional ? (
          <button
            type="button"
            aria-pressed={scope === "institutional"}
            onClick={() => changeScope("institutional")}
            className={`rounded-[8px] border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              scope === "institutional"
                ? "border-[#B84E10] bg-[#B84E10] text-white"
                : "border-[#DCE3DF] bg-white text-[#344A3F] hover:border-[#B84E10]/50"
            }`}
          >
            Institutional
          </button>
        ) : (
          <span className="text-xs text-[#566B60]">
            Institutional scope is reserved for facilities staff, management, and admins.
          </span>
        )}
      </div>

      {factorsLoading ? (
        <div role="status" className="eco-card px-5 py-4 text-sm text-[#566B60]">
          Loading emission factors…
        </div>
      ) : null}

      {factorsError ? (
        <div role="alert" className="eco-card flex flex-wrap items-center justify-between gap-3 border-[#E6B993] bg-[#FFF4EB] px-5 py-4 text-sm text-[#7A3109]">
          <span>
            <strong className="text-[#3B2418]">Could not load emission factors.</strong> {factorsError}
          </span>
          <button
            type="button"
            onClick={() => setFactorsReload((v) => v + 1)}
            className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#B84E10] px-3 py-1.5 text-xs font-semibold text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : null}

      {!factorsLoading && !factorsError && missingFactors.length > 0 ? (
        <div role="alert" className="eco-card flex items-start gap-3 border-[#E6B993] bg-[#FFF4EB] px-5 py-4 text-sm text-[#7A3109]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
          <div>
            <p className="font-semibold text-[#3B2418]">Missing emission factors</p>
            <p className="mt-1">
              Missing from API catalogue:{" "}
              <code className="rounded bg-[#F4DFCE] px-1.5 py-0.5 text-xs">{missingFactors.join(", ")}</code>.
              Calculations are disabled until an administrator adds these versions.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="eco-card space-y-4 p-5 lg:col-span-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0C241B]">
            <Calculator className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
            <span>Activity inputs</span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-medium text-[#344A3F]">
                Period label
                <input
                  type="text"
                  maxLength={40}
                  value={periodLabel}
                  onChange={(e) => setPeriodLabel(e.target.value)}
                  className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B] focus:border-[#B84E10] focus:outline-none"
                />
              </label>
              <label className="block text-xs font-medium text-[#344A3F]">
                Period (days)
                <input
                  type="number"
                  min={1}
                  max={366}
                  step={1}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                  className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B] tabular-nums focus:border-[#B84E10] focus:outline-none"
                />
              </label>
            </div>

            <label className="block text-xs font-medium text-[#344A3F]">
              Daily commute (km)
              <input
                type="number"
                min={0}
                step="any"
                value={kmPerDay}
                onChange={(e) => setKmPerDay(e.target.value)}
                className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B] tabular-nums focus:border-[#B84E10] focus:outline-none"
              />
            </label>

            <div>
              <label className="block text-xs font-medium text-[#344A3F]">
                Transport mode
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                  disabled={transportFactors.length === 0}
                  className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B] disabled:opacity-60 focus:border-[#B84E10] focus:outline-none"
                >
                  {transportFactors.length === 0 ? <option value="">No transport factors available</option> : null}
                  {transportFactors.map((f) => (
                    <option key={f.id} value={f.factor_key}>
                      {f.label} ({f.value} {f.unit})
                    </option>
                  ))}
                </select>
              </label>
              {selectedTransport ? <FactorMeta factor={selectedTransport} /> : null}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-medium text-[#344A3F]">
                Electricity (kWh)
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={kwh}
                  onChange={(e) => setKwh(e.target.value)}
                  className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B] tabular-nums focus:border-[#B84E10] focus:outline-none"
                />
              </label>
              <label className="block text-xs font-medium text-[#344A3F]">
                Waste generated (kg)
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={wasteKg}
                  onChange={(e) => setWasteKg(e.target.value)}
                  className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B] tabular-nums focus:border-[#B84E10] focus:outline-none"
                />
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#344A3F]">
                Electricity factor
                <select
                  value={electricityKey}
                  onChange={(e) => setElectricityKey(e.target.value)}
                  disabled={electricityFactors.length === 0}
                  className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B] disabled:opacity-60 focus:border-[#B84E10] focus:outline-none"
                >
                  {electricityFactors.length === 0 ? <option value="">No electricity factors available</option> : null}
                  {electricityFactors.map((f) => (
                    <option key={f.id} value={f.factor_key}>
                      {f.label} ({f.value} {f.unit})
                    </option>
                  ))}
                </select>
              </label>
              {selectedElectricity ? <FactorMeta factor={selectedElectricity} /> : null}
            </div>

            <div>
              <label className="block text-xs font-medium text-[#344A3F]">
                Diverted / recycled fraction:{" "}
                <span className="font-bold text-[#1B4332] tabular-nums">{recycledPct}%</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={recycledPct}
                  onChange={(e) => setRecycledPct(Number(e.target.value))}
                  style={{
                    background: `linear-gradient(to right, #B84E10 0%, #B84E10 ${recycledPct}%, #DFE6E1 ${recycledPct}%, #DFE6E1 100%)`,
                  }}
                  className="brand-slider mt-2 w-full"
                />
              </label>
              <div className="mt-2 space-y-1.5 text-[11px] text-[#566B60]">
                {landfillFactor ? <FactorMeta factor={landfillFactor} /> : <p>Missing waste:landfill_mixed factor.</p>}
                {divertedFactor ? <FactorMeta factor={divertedFactor} /> : <p>Missing waste:diverted_recycled factor.</p>}
              </div>
            </div>

            {validationErrors.length > 0 ? (
              <div role="alert" className="rounded-[8px] border border-[#E6B993] bg-[#FFF4EB] px-3.5 py-2.5 text-xs text-[#7A3109]">
                <ul className="list-disc space-y-1 pl-4">
                  {validationErrors.map((err) => <li key={err}>{err}</li>)}
                </ul>
              </div>
            ) : null}

            {calcError ? (
              <div role="alert" className="rounded-[8px] border border-[#E6B993] bg-[#FFF4EB] px-3.5 py-2.5 text-xs text-[#7A3109]">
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
              className="min-h-11 w-full rounded-[9px] bg-[#B84E10] px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {calculating ? "Calculating footprint…" : `Calculate ${scope} footprint`}
            </button>
          </form>
        </section>

        <section className="space-y-4 lg:col-span-7">
          {result ? (
            <>
              <div className="rounded-[14px] bg-[#0C241B] p-6 text-white shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-[#C2DACB]">
                      {categoryLabel(result.scope)} footprint · saved {formatTimestamp(result.created_at)}
                    </p>
                    <p className="mt-1 font-display text-4xl font-bold text-white tabular-nums">
                      {result.total_kg_co2e.toFixed(2)}{" "}
                      <span className="text-base font-normal text-[#C2DACB]">kg CO₂e</span>
                    </p>
                  </div>
                  <span className="rounded-full bg-[#B84E10] px-3 py-1 text-xs font-semibold text-white">
                    Largest: {categoryLabel(result.largest_category)}
                  </span>
                </div>
                <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {Object.entries(result.breakdown_kg_co2e).map(([category, value]) => (
                    <div key={category} className="rounded-[9px] bg-white/10 px-3 py-2 text-xs">
                      <p className="text-[#C2DACB]">{categoryLabel(category)}</p>
                      <p className="mt-0.5 font-display text-sm font-bold text-white tabular-nums">
                        {value.toFixed(3)} kg CO₂e
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <BreakdownCharts breakdown={result.breakdown_kg_co2e} />

              <div className="eco-card border-[#DEC8B7] bg-[#FAF5F0] p-5 text-sm">
                <p className="font-semibold text-[#3B2418]">Calculation assumptions</p>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-[#5E4535]">
                  {result.assumptions.map((a) => <li key={a}>{a}</li>)}
                </ul>
                {result.recommendations.length > 0 ? (
                  <>
                    <p className="mt-4 font-semibold text-[#0C241B]">Reduction focus</p>
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-[#344A3F]">
                      {result.recommendations.map((r) => <li key={r}>{r}</li>)}
                    </ul>
                  </>
                ) : null}
              </div>

              <div className="eco-card p-5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-[#0C241B]">Emission factors used</p>
                  <StatusPill tone="coffee" label={`Formula ${result.formula_version}`} />
                </div>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E2E8E4] text-[#52645A]">
                        <th className="py-2 pr-3 font-semibold">Factor</th>
                        <th className="py-2 pr-3 font-semibold">Value</th>
                        <th className="py-2 pr-3 font-semibold">Version</th>
                        <th className="py-2 pr-3 font-semibold">Status</th>
                        <th className="py-2 font-semibold">Source citation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF1EE]">
                      {result.factors_snapshot.map((f) => (
                        <tr key={`${f.category}:${f.factor_key}:${f.factor_version}`} className="align-top text-[#344A3F]">
                          <td className="py-2.5 pr-3">
                            <span className="font-semibold text-[#0C241B]">{categoryLabel(f.category)}</span>
                            <br />
                            <code className="text-[11px] text-[#566B60]">{f.factor_key}</code>
                          </td>
                          <td className="py-2.5 pr-3 tabular-nums">{f.value} {f.unit}</td>
                          <td className="py-2.5 pr-3">{f.factor_version}</td>
                          <td className="py-2.5 pr-3">
                            <StatusPill tone={verificationTone(f.verification_status)} label={verificationLabel(f.verification_status)} />
                          </td>
                          <td className="py-2.5">{f.source_citation}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <div className="eco-card flex flex-col items-start justify-center border-dashed border-[#CFD9D2] bg-[#F7FAF8] px-6 py-10">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#E8F3EC] text-[#1B4332]">
                <Leaf className="h-5 w-5" aria-hidden="true" />
              </span>
              <p className="mt-3 font-display text-lg font-bold text-[#0C241B]">
                No calculation run yet
              </p>
              <p className="mt-1.5 max-w-lg text-sm leading-6 text-[#566B60]">
                Enter your commute, electricity, and waste details, then submit to receive a server-verified breakdown chart, cited factor versions, and tailored reduction steps.
              </p>
            </div>
          )}
        </section>
      </div>

      <section className="eco-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0C241B]">
              Saved calculations ({scope})
            </h2>
            <p className="text-xs text-[#566B60]">Recent server-computed footprints.</p>
          </div>
          <button
            type="button"
            onClick={() => setHistoryReload((v) => v + 1)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-xs font-semibold text-[#344A3F] hover:border-[#B84E10] hover:text-[#B84E10]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
        </div>

        {historyLoading ? (
          <p role="status" className="text-sm text-[#566B60]">Loading saved calculations…</p>
        ) : historyError ? (
          <div role="alert" className="rounded-[8px] border border-[#E6B993] bg-[#FFF4EB] px-3.5 py-2.5 text-xs text-[#7A3109]">
            {historyError}
          </div>
        ) : history.length === 0 ? (
          <p className="rounded-[10px] border border-dashed border-[#CFD9D2] bg-[#F7FAF8] px-4 py-5 text-sm text-[#566B60]">
            No saved {scope} calculations yet. Run a calculation above and it will appear here.
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {history.map((item) => (
              <li key={item.id} className="rounded-[10px] border border-[#E2E8E4] bg-[#FAFBFB] p-4 text-sm">
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <p className="font-semibold text-[#0C241B]">
                      {item.period_label} · {categoryLabel(item.scope)}
                    </p>
                    <p className="text-xs text-[#566B60]">
                      {formatTimestamp(item.created_at)} · formula {item.formula_version}
                    </p>
                  </div>
                  <p className="font-display text-base font-bold text-[#B84E10] tabular-nums">
                    {item.total_kg_co2e.toFixed(2)} kg
                  </p>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {Object.entries(item.breakdown_kg_co2e).map(([category, value]) => (
                    <span
                      key={category}
                      className="rounded-full border border-[#DCE3DF] bg-white px-2.5 py-0.5 text-[11px] text-[#344A3F] tabular-nums"
                    >
                      {categoryLabel(category)}: {value.toFixed(2)} kg
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
