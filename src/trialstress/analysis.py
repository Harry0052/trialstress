"""Complete-case two-sided pooled t-test, with explicit invalid states.

A valid analysis also reports the estimated mean difference, its (1 - alpha)
confidence interval, and Cohen's d, so effect sizes accompany every decision."""

from dataclasses import dataclass

import numpy as np
from scipy import stats

REASON_INSUFFICIENT = "insufficient_analyzable"
REASON_VARIANCE = "nonpositive_variance"
REASON_NONFINITE = "nonfinite_test"


@dataclass(frozen=True)
class AnalysisDecision:
    valid: bool
    rejected: bool
    reason: str | None
    p_value: float | None
    n_control: int
    n_treatment: int
    estimate: float | None = None
    ci_low: float | None = None
    ci_high: float | None = None
    cohens_d: float | None = None
    covers_truth: bool | None = None


def analyze_complete_case(
    control_scores: np.ndarray,
    treatment_scores: np.ndarray,
    *,
    alpha: float,
    min_analyzable_per_arm: int,
    true_difference: float | None = None,
) -> AnalysisDecision:
    """Reject only when both arms are large enough and the pooled variance is positive.

    Invalid analyses are not rejections. Callers that want an unconditional
    frequency keep them in the denominator.
    """
    n_control = int(control_scores.size)
    n_treatment = int(treatment_scores.size)
    if n_control < min_analyzable_per_arm or n_treatment < min_analyzable_per_arm:
        return AnalysisDecision(False, False, REASON_INSUFFICIENT, None, n_control, n_treatment)
    control = np.asarray(control_scores, dtype=float)
    treatment = np.asarray(treatment_scores, dtype=float)
    if not np.all(np.isfinite(control)) or not np.all(np.isfinite(treatment)):
        return AnalysisDecision(False, False, REASON_NONFINITE, None, n_control, n_treatment)
    variance_control = float(np.var(control, ddof=1))
    variance_treatment = float(np.var(treatment, ddof=1))
    degrees = n_control + n_treatment - 2
    pooled = ((n_control - 1) * variance_control + (n_treatment - 1) * variance_treatment) / degrees
    if not np.isfinite(pooled) or pooled <= 0:
        return AnalysisDecision(False, False, REASON_VARIANCE, None, n_control, n_treatment)
    estimate = float(np.mean(treatment) - np.mean(control))
    standard_error = float(np.sqrt(pooled * (1.0 / n_control + 1.0 / n_treatment)))
    # Same statistic as scipy.stats.ttest_ind(equal_var=True), without its per-call overhead.
    p_value = float(2.0 * stats.t.sf(abs(estimate / standard_error), degrees))
    if not np.isfinite(p_value):
        return AnalysisDecision(False, False, REASON_NONFINITE, None, n_control, n_treatment)
    margin = float(stats.t.ppf(1.0 - alpha / 2.0, degrees)) * standard_error
    ci_low, ci_high = estimate - margin, estimate + margin
    covers = None if true_difference is None else bool(ci_low <= true_difference <= ci_high)
    return AnalysisDecision(
        True,
        bool(p_value <= alpha),
        None,
        p_value,
        n_control,
        n_treatment,
        estimate=estimate,
        ci_low=ci_low,
        ci_high=ci_high,
        cohens_d=estimate / float(np.sqrt(pooled)),
        covers_truth=covers,
    )
