"""Deterministic, versioned Carbon Footprint formulas (ZERO LLM math!)."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP

FORMULA_VERSION = "ecolearn-carbon-v1.0"
_QUANT = Decimal("0.0001")


@dataclass(frozen=True, slots=True)
class FactorSnapshot:
    category: str
    factor_key: str
    factor_version: str
    value: Decimal
    unit: str
    source_citation: str
    verification_status: str

    def to_dict(self) -> dict[str, str]:
        return {
            "category": self.category,
            "factor_key": self.factor_key,
            "factor_version": self.factor_version,
            "value": str(self.value),
            "unit": self.unit,
            "source_citation": self.source_citation,
            "verification_status": self.verification_status,
        }


@dataclass(frozen=True, slots=True)
class CarbonInput:
    days_in_period: int
    transport_km_per_day: Decimal
    transport_factor: FactorSnapshot
    electricity_kwh: Decimal
    electricity_factor: FactorSnapshot
    waste_kg: Decimal
    recycled_fraction: Decimal  # 0.0 .. 1.0
    landfill_factor: FactorSnapshot
    diverted_factor: FactorSnapshot
    diet_factor: FactorSnapshot | None = None


@dataclass(frozen=True, slots=True)
class CarbonResult:
    formula_version: str
    breakdown_kg_co2e: dict[str, Decimal]
    total_kg_co2e: Decimal
    largest_category: str
    factors_snapshot: list[dict[str, str]]
    assumptions: list[str]
    recommendations: list[str]
    provisional: bool = False


def _q(val: Decimal) -> Decimal:
    return val.quantize(_QUANT, rounding=ROUND_HALF_UP)


_RECOMMENDATIONS_BY_CATEGORY = {
    "transport": [
        "Shift short daily commutes to walking, cycling, or carpooling where safe and practical.",
        "Consolidate campus trips and prioritize higher-occupancy public transit (matatu/bus).",
    ],
    "electricity": [
        "Audit idle lab/office equipment and lighting schedules during off-peak and weekend hours.",
        "Prioritize LED retrofits and investigate building kWh anomalies logged in Module 3.",
    ],
    "waste": [
        "Improve clean source segregation (plastics, paper, cardboard, metal) to lower landfill fraction.",
        "Track actual verified recovery records in Module 2 rather than relying on estimated sorting.",
    ],
    "diet": [
        "Incorporate more plant-forward campus meals across the week while keeping balanced nutrition.",
        "Reduce avoidable plate and preparation food waste in dining facilities.",
    ],
}


def calculate_carbon_footprint(inp: CarbonInput) -> CarbonResult:
    """Compute exact kg CO2e deterministically and return full auditable snapshot."""
    if inp.days_in_period <= 0:
        raise ValueError("days_in_period must be positive.")
    if inp.transport_km_per_day < 0 or inp.electricity_kwh < 0 or inp.waste_kg < 0:
        raise ValueError("Activity inputs must be non-negative.")
    if not (Decimal("0") <= inp.recycled_fraction <= Decimal("1")):
        raise ValueError("recycled_fraction must be between 0 and 1.")

    days = Decimal(inp.days_in_period)
    transport_kg = _q(inp.transport_km_per_day * days * inp.transport_factor.value)
    electricity_kg = _q(inp.electricity_kwh * inp.electricity_factor.value)
    landfill_share = Decimal("1") - inp.recycled_fraction
    waste_kg = _q(
        inp.waste_kg
        * (
            landfill_share * inp.landfill_factor.value
            + inp.recycled_fraction * inp.diverted_factor.value
        )
    )

    breakdown: dict[str, Decimal] = {
        "transport": transport_kg,
        "electricity": electricity_kg,
        "waste": waste_kg,
    }
    factors = [
        inp.transport_factor,
        inp.electricity_factor,
        inp.landfill_factor,
        inp.diverted_factor,
    ]
    assumptions = [
        f"Calculation period covers {inp.days_in_period} day(s).",
        f"Transport computed as {inp.transport_km_per_day} km/day × {inp.days_in_period} days × {inp.transport_factor.value} {inp.transport_factor.unit}.",
        f"Electricity computed as {inp.electricity_kwh} kWh × {inp.electricity_factor.value} {inp.electricity_factor.unit}.",
        f"Waste assumes {float(inp.recycled_fraction * 100):.1f}% diverted/recycled and {float(landfill_share * 100):.1f}% landfilled.",
    ]

    if inp.diet_factor is not None:
        diet_kg = _q(days * inp.diet_factor.value)
        breakdown["diet"] = diet_kg
        factors.append(inp.diet_factor)
        assumptions.append(
            f"Diet computed as {inp.days_in_period} days × {inp.diet_factor.value} {inp.diet_factor.unit}."
        )

    pending = [f.factor_key for f in factors if f.verification_status != "verified"]
    provisional = len(pending) > 0
    if pending:
        assumptions.append(
            "WARNING: Starter factor(s) pending primary PDF citation check: " + ", ".join(sorted(set(pending)))
            + ". This calculation is PROVISIONAL and NOT an authoritative carbon footprint until "
            "every factor used is verified."
        )

    total = _q(sum(breakdown.values(), Decimal("0")))
    largest_category = max(breakdown.items(), key=lambda item: item[1])[0]
    recommendations = list(_RECOMMENDATIONS_BY_CATEGORY.get(largest_category, []))

    return CarbonResult(
        formula_version=FORMULA_VERSION,
        breakdown_kg_co2e=breakdown,
        total_kg_co2e=total,
        largest_category=largest_category,
        factors_snapshot=[f.to_dict() for f in factors],
        assumptions=assumptions,
        recommendations=recommendations,
        provisional=provisional,
    )
