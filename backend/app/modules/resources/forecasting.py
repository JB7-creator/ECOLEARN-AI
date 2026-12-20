"""Tiered water/electricity anomaly detection & forecasting engine (Module 3).

Integrates Nixtla/statsforecast (Apache 2.0) when installed:
- < 14 daily buckets (Africa/Nairobi): status = 'insufficient_history' (no fake forecasts)
- 14–59 daily buckets: SeasonalNaive / AutoETS (season_length=7) 95% prediction interval
  (graceful robust IQR/MAD statistical fallback when statsforecast isn't installed yet)
- >= 60 daily buckets: ready for XGBoost (.json/.ubj) + SHAP benchmarked against SeasonalNaive

Critical honesty rule:
- Anomalies are ALWAYS labeled as indicators for investigation ('open_investigation'),
  never automatic proof of a leak or electrical fault.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
import statistics

try:
    import pandas as pd
    from statsforecast import StatsForecast
    from statsforecast.models import AutoETS, SeasonalNaive

    _HAS_STATSFORECAST = True
except ImportError:
    _HAS_STATSFORECAST = False


@dataclass(frozen=True, slots=True)
class DailyBucket:
    bucket_date: str  # YYYY-MM-DD in Africa/Nairobi
    delta: float


@dataclass(frozen=True, slots=True)
class AnomalyCandidate:
    bucket_date: str
    observed_delta: Decimal
    expected_value: Decimal
    upper_bound: Decimal
    detector_method: str
    severity_score: float
    explanation: str


@dataclass(frozen=True, slots=True)
class ForecastOutput:
    status: str  # insufficient_history | statistical_baseline | ml_ready
    tier: str
    model_name: str
    history_days: int
    points: list[dict]
    anomalies: list[AnomalyCandidate]
    note: str


def _mad_anomaly_check(buckets: list[DailyBucket]) -> list[AnomalyCandidate]:
    """Robust median + MAD detector (works identically offline with zero extra packages)."""
    if len(buckets) < 14:
        return []
    anomalies: list[AnomalyCandidate] = []
    # Check each trailing point against its prior window (temporal — zero future leakage!)
    for idx in range(13, len(buckets)):
        history = [b.delta for b in buckets[max(0, idx - 28) : idx]]
        med = statistics.median(history)
        abs_devs = [abs(v - med) for v in history]
        mad = statistics.median(abs_devs) or 0.0
        # Scaled MAD ~= std for normal data; minimum floor avoids false alerts on flat meters
        spread = max(1.4826 * mad, 0.15 * abs(med), 1.0)
        upper = med + 3.0 * spread
        current = buckets[idx]
        if current.delta > upper:
            z = (current.delta - med) / spread
            anomalies.append(
                AnomalyCandidate(
                    bucket_date=current.bucket_date,
                    observed_delta=Decimal(f"{current.delta:.4f}"),
                    expected_value=Decimal(f"{med:.4f}"),
                    upper_bound=Decimal(f"{upper:.4f}"),
                    detector_method="rolling_median_mad_v1",
                    severity_score=round(min(z / 6.0, 1.0), 3),
                    explanation=(
                        f"Observed {current.delta:.2f} exceeded upper robust bound "
                        f"{upper:.2f} (prior median {med:.2f}). Indicator for physical "
                        "investigation — not proof of a leak or fault."
                    ),
                )
            )
    return anomalies


def _statsforecast_baseline(
    buckets: list[DailyBucket], horizon_days: int
) -> tuple[str, list[dict]]:
    """Run Nixtla/statsforecast AutoETS + SeasonalNaive with 95% intervals."""
    df = pd.DataFrame(
        {
            "unique_id": ["meter"] * len(buckets),
            "ds": [date.fromisoformat(b.bucket_date) for b in buckets],
            "y": [float(b.delta) for b in buckets],
        }
    )
    sf = StatsForecast(
        models=[SeasonalNaive(season_length=7), AutoETS(season_length=7)],
        freq="D",
        n_jobs=1,
    )
    sf.fit(df)
    fcst = sf.predict(h=horizon_days, level=[95])
    points = []
    for _, row in fcst.iterrows():
        yhat = float(row.get("AutoETS", row.get("SeasonalNaive", 0.0)))
        lo = float(row.get("AutoETS-lo-95", yhat))
        hi = float(row.get("AutoETS-hi-95", yhat))
        points.append(
            {
                "date": str(row["ds"])[:10],
                "predicted": round(max(yhat, 0.0), 4),
                "lower_95": round(max(lo, 0.0), 4),
                "upper_95": round(max(hi, 0.0), 4),
                "seasonal_naive": round(max(float(row.get("SeasonalNaive", yhat)), 0.0), 4),
            }
        )
    return "statsforecast_AutoETS_SeasonalNaive", points


def evaluate_meter_series(
    buckets: list[DailyBucket],
    *,
    anomaly_min_days: int = 14,
    forecast_min_days: int = 60,
    horizon_days: int = 7,
) -> ForecastOutput:
    """Apply strict history-tiered intelligence to daily Africa/Nairobi meter deltas."""
    ordered = sorted(buckets, key=lambda b: b.bucket_date)
    n = len(ordered)

    if n < anomaly_min_days:
        return ForecastOutput(
            status="insufficient_history",
            tier="<14d",
            model_name="none",
            history_days=n,
            points=[],
            anomalies=[],
            note=(
                f"Only {n} daily bucket(s) available; minimum {anomaly_min_days} days required "
                "for anomaly checks and {forecast_min_days} days for ML forecasting."
            ).format(forecast_min_days=forecast_min_days),
        )

    anomalies = _mad_anomaly_check(ordered)

    if n < forecast_min_days:
        if _HAS_STATSFORECAST:
            model_name, points = _statsforecast_baseline(ordered, horizon_days)
            note = "Statistical baseline forecast (Nixtla statsforecast) with 95% intervals."
        else:
            last7 = [b.delta for b in ordered[-7:]]
            avg = round(sum(last7) / len(last7), 4)
            model_name = "trailing_7d_mean_fallback"
            points = []
            note = (
                "Install statsforecast for AutoETS/SeasonalNaive 95% intervals. "
                f"Trailing 7-day average baseline = {avg:.2f}."
            )
        return ForecastOutput(
            status="statistical_baseline",
            tier="14-59d",
            model_name=model_name,
            history_days=n,
            points=points,
            anomalies=anomalies,
            note=note,
        )

    # >= 60 days: run statistical benchmark (mandatory!) ready to compare vs XGBoost (.json/.ubj)
    if _HAS_STATSFORECAST:
        model_name, points = _statsforecast_baseline(ordered, horizon_days)
        note = "60+ day history reached: AutoETS/SeasonalNaive benchmark ready alongside XGBoost+SHAP."
    else:
        model_name = "xgboost_pending_artifact"
        points = []
        note = "60+ day history reached; train/load XGBoost .json/.ubj artifact & compare vs SeasonalNaive."
    return ForecastOutput(
        status="ml_ready",
        tier=">=60d",
        model_name=model_name,
        history_days=n,
        points=points,
        anomalies=anomalies,
        note=note,
    )
