"""Walk-forward backtest of weekly accrual forecasts on a real enrollment series.

At week ``t`` the forecaster sees only weeks ``0..t-1``. It predicts cumulative
enrollment ``horizon`` weeks ahead as the current total plus the trailing-window
mean rate times the horizon. Errors are scored against what actually happened.
The risk numbers are an empirical value-at-risk and expected shortfall of the
(optimistic) forecast error, and the largest shortfall of cumulative enrollment
below a constant-rate plan.
"""

from __future__ import annotations

import math
from collections.abc import Sequence

import numpy as np


def forecast_cumulative(history: Sequence[int], horizon: int, window: int) -> float:
    """Cumulative enrollment expected ``horizon`` weeks after the end of ``history``."""
    if horizon < 1 or window < 1:
        raise ValueError("horizon and window must be at least 1")
    if len(history) == 0:
        raise ValueError("history must not be empty")
    recent = history[-window:]
    return float(sum(history)) + horizon * (sum(recent) / len(recent))


def walk_forward(
    weekly: Sequence[int], *, horizon: int = 8, window: int = 8, min_history: int = 8
) -> dict[str, object]:
    """Score every forecast origin ``t`` with ``min_history <= t <= len - horizon``."""
    cumulative = np.cumsum(weekly)
    rows = []
    for origin in range(min_history, len(weekly) - horizon + 1):
        predicted = forecast_cumulative(weekly[:origin], horizon, window)
        actual = float(cumulative[origin + horizon - 1])
        rows.append((predicted, actual))
    if not rows:
        raise ValueError("series too short for this horizon and history")
    errors = np.array([p - a for p, a in rows])  # positive: forecast was too optimistic
    relative = errors / np.array([a for _, a in rows])
    tail = np.sort(relative)[::-1]
    count = max(1, math.ceil(0.05 * len(tail)))
    mean_rate = sum(weekly) / len(weekly)
    gap = np.arange(1, len(weekly) + 1) * mean_rate - cumulative
    return {
        "origins": len(rows),
        "horizon_weeks": horizon,
        "window_weeks": window,
        "mean_absolute_error": float(np.mean(np.abs(errors))),
        "bias": float(np.mean(errors)),
        "mean_absolute_percentage_error": float(np.mean(np.abs(relative))),
        "var95_optimistic_error": float(tail[count - 1]),
        "expected_shortfall95": float(np.mean(tail[:count])),
        "max_shortfall_vs_constant_plan": float(max(0.0, gap.max())),
        "plan_rate_per_week": mean_rate,
    }
