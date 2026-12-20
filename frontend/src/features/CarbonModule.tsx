import { useMemo, useState } from "react";
import { Calculator } from "lucide-react";
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { StatusPill } from "../components/ui";

const FACTORS = {
  transport: {
    matatu_bus: { label: "Public bus / matatu", value: 0.105, unit: "kg CO2e/km" },
    petrol_car: { label: "Petrol car", value: 0.171, unit: "kg CO2e/km" },
    boda_motorcycle: { label: "Motorcycle / boda", value: 0.113, unit: "kg CO2e/km" },
    bicycle_walk: { label: "Walking / bicycle", value: 0, unit: "kg CO2e/km" },
  },
  electricity_ke: 0.052,
  waste_landfill: 0.467,
  waste_diverted: 0.021,
};

type ModeKey = keyof typeof FACTORS.transport;

const SERIES_COLORS: Record<string, string> = {
  Transport: "#E87A33",
  Electricity: "#3B8F6A",
  Waste: "#B88463",
};

const RECOMMENDATIONS: Record<string, string> = {
  Transport: "Shift short daily trips to walking, cycling, or consolidated public transit.",
  Electricity: "Audit idle lab/office loads during off-peak hours and verify kWh spikes.",
  Waste: "Separate clean recyclables at source to cut landfill mass and log verified recovery.",
};

export function CarbonModule() {
  const [days, setDays] = useState(30);
  const [mode, setMode] = useState<ModeKey>("matatu_bus");
  const [kmPerDay, setKmPerDay] = useState(10);
  const [kwh, setKwh] = useState(120);
  const [wasteKg, setWasteKg] = useState(20);
  const [recycledPct, setRecycledPct] = useState(40);

  const calc = useMemo(() => {
    const tf = FACTORS.transport[mode].value;
    const transport = Number((kmPerDay * days * tf).toFixed(4));
    const electricity = Number((kwh * FACTORS.electricity_ke).toFixed(4));
    const frac = recycledPct / 100;
    const waste = Number(
      (wasteKg * ((1 - frac) * FACTORS.waste_landfill + frac * FACTORS.waste_diverted)).toFixed(4)
    );
    const total = Number((transport + electricity + waste).toFixed(4));
    const data = [
      { category: "Transport", value: transport },
      { category: "Electricity", value: electricity },
      { category: "Waste", value: waste },
    ];
    const largest = [...data].sort((a, b) => b.value - a.value)[0].category;
    return { transport, electricity, waste, total, data, largest };
  }, [days, mode, kmPerDay, kwh, wasteKg, recycledPct]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B624A] pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            Carbon footprint calculator
          </h2>
          <p className="mt-1 text-sm text-[#B7CBC0]">
            Deterministic Python formula parity (
            <code className="rounded bg-black/25 px-1.5 py-0.5 text-xs text-[#FFCAA5]">
              ecolearn-carbon-v1.0
            </code>
            ). No LLM math.
          </p>
        </div>
        <StatusPill tone="burnt" label="Factors pending primary PDF check" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* 50% Forest Inputs Panel */}
        <section className="space-y-4 rounded-[8px] border border-[#2B624A] bg-[#143628] p-5 lg:col-span-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Calculator className="h-4 w-4 text-[#E87A33]" />
            <span>Activity inputs</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-[#B7CBC0]">
              Period (days)
              <input
                type="number"
                min={1}
                max={366}
                value={days}
                onChange={(e) => setDays(Math.max(1, Number(e.target.value) || 1))}
                className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-2 text-sm text-white tabular-nums"
              />
            </label>
            <label className="block text-xs font-medium text-[#B7CBC0]">
              Daily commute (km)
              <input
                type="number"
                min={0}
                value={kmPerDay}
                onChange={(e) => setKmPerDay(Math.max(0, Number(e.target.value) || 0))}
                className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-2 text-sm text-white tabular-nums"
              />
            </label>
          </div>

          <label className="block text-xs font-medium text-[#B7CBC0]">
            Transport mode
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as ModeKey)}
              className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-2 text-sm text-white"
            >
              {Object.entries(FACTORS.transport).map(([key, item]) => (
                <option key={key} value={key}>
                  {item.label} ({item.value} {item.unit})
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-[#B7CBC0]">
              Electricity (kWh)
              <input
                type="number"
                min={0}
                value={kwh}
                onChange={(e) => setKwh(Math.max(0, Number(e.target.value) || 0))}
                className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-2 text-sm text-white tabular-nums"
              />
            </label>
            <label className="block text-xs font-medium text-[#B7CBC0]">
              Waste generated (kg)
              <input
                type="number"
                min={0}
                value={wasteKg}
                onChange={(e) => setWasteKg(Math.max(0, Number(e.target.value) || 0))}
                className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-2 text-sm text-white tabular-nums"
              />
            </label>
          </div>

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
        </section>

        {/* Output + 20% Roasted Coffee Traceability */}
        <section className="space-y-4 lg:col-span-7">
          <div className="rounded-[8px] border border-[#E5884A] bg-gradient-to-br from-[#B84E10] to-[#9E3F0B] p-5 text-white shadow-md">
            <div className="flex flex-wrap items-baseline justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-[#FFE3D1]">Estimated footprint</p>
                <p className="mt-1 font-display text-4xl font-bold text-white tabular-nums">
                  {calc.total.toFixed(2)}{" "}
                  <span className="text-lg font-normal text-[#FFE3D1]">kg CO2e</span>
                </p>
              </div>
              <StatusPill tone="coffee" label={`Largest: ${calc.largest}`} />
            </div>

            <div className="mt-5 h-52 w-full rounded-[6px] border border-white/15 bg-[#0C241B] p-3">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={calc.data} layout="vertical" margin={{ left: 6, right: 18 }}>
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
                    {calc.data.map((entry) => (
                      <Cell key={entry.category} fill={SERIES_COLORS[entry.category]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-[8px] border border-[#6B4531] bg-[#3B2418] p-5 text-sm">
            <p className="font-semibold text-white">Assumptions and reduction focus</p>
            <p className="mt-2 text-[#FFE3D1]">{RECOMMENDATIONS[calc.largest]}</p>
            <ul className="mt-3 space-y-1 text-xs text-[#EADBD0] tabular-nums">
              <li>
                Kenya electricity factor: {FACTORS.electricity_ke} kg CO2e/kWh (starter draft — verify primary EPRA PDF).
              </li>
              <li>
                Transport factor: {FACTORS.transport[mode].value} kg CO2e/km ({FACTORS.transport[mode].label}).
              </li>
              <li>
                Waste split: {100 - recycledPct}% landfill ({FACTORS.waste_landfill}) / {recycledPct}% diverted ({FACTORS.waste_diverted}).
              </li>
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}
