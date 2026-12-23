import { AlertTriangle, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { fetchLatestGridEmissionFactor } from "../../../api/ai";
import type { CalculationBlockData } from "../../../api/education";
import type { EmissionFactor } from "../../../api/carbon";
import { BlockShell } from "./shared";

/** Educational estimate widgets. Two honesty rules:
 *  1. waste_diverted_pct is pure arithmetic on the learner's own inputs
 *     (recycled ÷ total) — no external factor is involved.
 *  2. electricity_co2e needs the campus grid emission factor, which the lesson
 *     block does NOT carry. The factor is fetched live from the institution's
 *     versioned emission-factor catalogue and displayed with its version and
 *     verification status. When the catalogue is unavailable the estimate is
 *     NOT computed — a hardcoded factor would be a fabricated statistic.
 *  The backend-provided note (educational estimate, not an official statistic)
 *  is always rendered with the result. */
export function CalculationBlock({
  block,
  token,
}: {
  block: CalculationBlockData;
  token: string;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(block.inputs.map((input) => [input.key, String(input.default)]))
  );

  // Live emission factor for the electricity formula (labeled source of truth).
  const [factor, setFactor] = useState<EmissionFactor | null>(null);
  const [factorState, setFactorState] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    if (block.formula_kind !== "electricity_co2e") return;
    let cancelled = false;
    setFactorState("loading");
    fetchLatestGridEmissionFactor(token)
      .then((value) => {
        if (cancelled) return;
        setFactor(value);
        setFactorState("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setFactor(null);
        setFactorState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [block.formula_kind, token]);

  const numeric = useMemo(() => {
    const parsed: Record<string, number> = {};
    for (const input of block.inputs) {
      const value = Number(values[input.key]);
      parsed[input.key] = Number.isFinite(value) && value >= 0 ? value : NaN;
    }
    return parsed;
  }, [block.inputs, values]);

  const allInputsValid = block.inputs.every((input) => Number.isFinite(numeric[input.key]));

  let result: { value: string; formula: string } | null = null;
  if (allInputsValid) {
    if (block.formula_kind === "waste_diverted_pct") {
      const total = numeric[block.inputs[0]?.key ?? "total_kg"];
      const recycled = numeric[block.inputs[1]?.key ?? "recycled_kg"] ?? numeric.recycled_kg ?? 0;
      if (total > 0 && recycled <= total) {
        const pct = (recycled / total) * 100;
        result = {
          value: `${pct.toFixed(1)}%`,
          formula: `(${recycled.toLocaleString("en-US")} kg ÷ ${total.toLocaleString(
            "en-US"
          )} kg) × 100`,
        };
      } else if (total <= 0) {
        result = null;
      }
    } else if (block.formula_kind === "electricity_co2e" && factor) {
      const kwh = numeric[block.inputs[0]?.key ?? "kwh"];
      const factorValue = Number(factor.value);
      if (Number.isFinite(factorValue) && factorValue >= 0) {
        const kg = kwh * factorValue;
        result = {
          value:
            kg >= 1000
              ? `${(kg / 1000).toFixed(2)} t CO₂e`
              : `${kg.toFixed(2)} kg CO₂e`,
          formula: `${kwh.toLocaleString("en-US")} kWh × ${factorValue} kg CO₂e/kWh`,
        };
      }
    }
  }

  return (
    <BlockShell typeLabel="Try the numbers" title={block.title} tone="coffee">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {block.inputs.map((input) => (
          <div key={input.key}>
            <label
              htmlFor={`calc-${block.formula_kind}-${input.key}`}
              className="block text-xs font-medium text-[#4A2E1F]"
            >
              {input.label} ({input.unit})
            </label>
            <input
              id={`calc-${block.formula_kind}-${input.key}`}
              type="number"
              min="0"
              step="any"
              value={values[input.key] ?? ""}
              onChange={(event) =>
                setValues((prev) => ({ ...prev, [input.key]: event.target.value }))
              }
              className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B] focus:border-[#B84E10] focus:outline-none"
            />
          </div>
        ))}
      </div>

      {block.formula_kind === "electricity_co2e" ? (
        factorState === "loading" ? (
          <p className="flex items-center gap-2 rounded-[8px] border border-[#E2E8E4] bg-[#F7F9F8] px-3 py-2 text-xs text-[#566B60]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B84E10]" aria-hidden="true" />
            Loading the campus grid emission factor from the API…
          </p>
        ) : factor ? (
          <p className="rounded-[8px] border border-[#C2DACB] bg-[#E8F3EC] px-3 py-2 text-xs leading-5 text-[#143628]">
            Grid factor used: <strong className="tabular-nums">{factor.value}</strong>{" "}
            {factor.unit} · version {factor.factor_version} · verification status:{" "}
            <strong>{factor.verification_status}</strong> (from the institution's emission-factor
            catalogue).
          </p>
        ) : (
          <p className="flex items-start gap-2 rounded-[8px] border border-[#F0C29E] bg-[#FFF4EB] px-3 py-2 text-xs leading-5 text-[#7A3109]">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B84E10]" aria-hidden="true" />
            <span>
              The emission-factor catalogue is unavailable, so no CO₂e estimate is computed here —
              EcoLearn does not substitute a made-up factor. Try again later or use the Carbon
              calculator module.
            </span>
          </p>
        )
      ) : null}

      {result ? (
        <div className="rounded-[10px] border border-[#C2DACB] bg-[#E8F3EC] px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#1B4332]">
            Estimated result
          </p>
          <p className="mt-0.5 font-display text-2xl font-bold text-[#143628] tabular-nums">
            {result.value}
          </p>
          <p className="mt-1 text-[11px] text-[#344A3F]">Formula: {result.formula}</p>
        </div>
      ) : allInputsValid ? null : (
        <p className="rounded-[8px] border border-[#E2E8E4] bg-[#F7F9F8] px-3 py-2 text-xs text-[#566B60]">
          Enter valid non-negative numbers to see the estimate.
        </p>
      )}

      {/* Backend-provided note — always shown with results. */}
      <p className="rounded-[8px] border border-[#DEC8B7] bg-[#FAF5F0] px-3 py-2 text-[11px] leading-5 text-[#7A3109]">
        {block.note}
      </p>
    </BlockShell>
  );
}
