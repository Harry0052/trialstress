"""Aggregate parameters and held-out checks from a real trial's public tables.

The input is the CDISC pilot study (``CDISCPILOT01``) as packaged by the
pharmaverse. Only aggregates leave this module: arm counts, per-site dropout
counts, weekly randomization counts, and summary statistics of one continuous
vital-sign change. No subject-level record is kept.
"""

from __future__ import annotations

import csv
import io
import math
from collections import defaultdict
from datetime import date

import numpy as np
from scipy import stats

from trialstress.backtest import walk_forward
from trialstress.summarize import clopper_pearson

SCREEN_FAILURE = "Screen Failure"
ENDPOINT = {
    "name": "supine systolic blood pressure, change from baseline to Week 24",
    "unit": "mmHg",
    "test_code": "SYSBP",
    "position": "SUPINE",
    "visit": "WEEK 24",
}
GOF_SEED = 20261204
GOF_DRAWS = 4000


def _rows(text: str) -> list[dict[str, str]]:
    return list(csv.DictReader(io.StringIO(text)))


def accrual_distance(weekly: list[int], per_week: int) -> float:
    """Largest gap between real and constant-rate cumulative enrollment, as a fraction."""
    total = sum(weekly)
    real = np.cumsum(weekly) / total
    model = np.minimum(np.arange(1, len(weekly) + 1) * per_week, total) / total
    return float(np.max(np.abs(real - model)))


def derive_reference(adsl_csv: str, vs_csv: str, checksums: dict[str, str]) -> dict[str, object]:
    adsl = [r for r in _rows(adsl_csv) if r["ARM"] != SCREEN_FAILURE and r["RANDDT"]]
    arms: dict[str, dict[str, int]] = {}
    sites: dict[tuple[str, str], list[int]] = defaultdict(lambda: [0, 0])
    for row in adsl:
        arm = row["ARM"]
        stat = arms.setdefault(arm, {"randomized": 0, "completed": 0, "discontinued": 0})
        stat["randomized"] += 1
        discontinued = row["EOSSTT"] != "COMPLETED"
        stat["discontinued" if discontinued else "completed"] += 1
        cell = sites[(row["SITEID"], arm)]
        cell[0] += 1
        cell[1] += int(discontinued)
    for stat in arms.values():
        low, high = clopper_pearson(stat["discontinued"], stat["randomized"])
        stat["dropout_fraction"] = stat["discontinued"] / stat["randomized"]
        stat["dropout_ci95"] = [low, high]

    first = min(date.fromisoformat(r["RANDDT"]) for r in adsl)
    week_of = [(date.fromisoformat(r["RANDDT"]) - first).days // 7 for r in adsl]
    weekly = [0] * (max(week_of) + 1)
    for week in week_of:
        weekly[week] += 1
    best = min(range(1, 11), key=lambda k: accrual_distance(weekly, k))

    arm_of = {r["USUBJID"]: r["ARM"] for r in adsl}
    baseline: dict[str, float] = {}
    follow: dict[str, float] = {}
    for row in _rows(vs_csv):
        if row["VSTESTCD"] != ENDPOINT["test_code"] or row["VSPOS"] != ENDPOINT["position"]:
            continue
        subject = row["USUBJID"]
        if subject not in arm_of or row["VSSTRESN"] == "":
            continue
        if row["VSBLFL"] == "Y":
            baseline[subject] = float(row["VSSTRESN"])
        elif row["VISIT"] == ENDPOINT["visit"]:
            follow[subject] = float(row["VSSTRESN"])
    change: dict[str, list[float]] = defaultdict(list)
    for subject, value in follow.items():
        if subject in baseline:
            change[arm_of[subject]].append(value - baseline[subject])
    endpoint_arms: dict[str, dict[str, float]] = {}
    for arm, values in sorted(change.items()):
        data = np.asarray(values)
        fit = stats.goodness_of_fit(
            stats.norm,
            data,
            statistic="ks",
            n_mc_samples=GOF_DRAWS,
            rng=np.random.default_rng(GOF_SEED),
        )
        endpoint_arms[arm] = {
            "n": int(data.size),
            "mean": float(data.mean()),
            "sd": float(data.std(ddof=1)),
            "ks_statistic": float(fit.statistic),
            "ks_normal_fit_p_value": float(fit.pvalue),
            "shapiro_p_value": float(stats.shapiro(data).pvalue),
        }
    dof = sum(a["n"] - 1 for a in endpoint_arms.values())
    pooled = math.sqrt(sum((a["n"] - 1) * a["sd"] ** 2 for a in endpoint_arms.values()) / dof)

    site_rows = [
        {"site": site, "arm": arm, "randomized": n, "discontinued": d}
        for (site, arm), (n, d) in sorted(sites.items())
    ]
    return {
        "source": {
            "study": "CDISCPILOT01",
            "tables": ["pharmaverseadam adsl", "pharmaversesdtm vs"],
            "sha256": checksums,
            "license": "Apache-2.0 (pharmaverse packages); CDISC pilot study test data",
            "note": "Aggregates only. Dropout means any end-of-study status other than COMPLETED.",
        },
        "arms": dict(sorted(arms.items())),
        "sites": site_rows,
        "accrual": {
            "randomized": len(adsl),
            "weeks_spanned": len(weekly),
            "mean_per_week": len(adsl) / len(weekly),
            "weekly_randomizations": weekly,
            "best_constant_rate_per_week": best,
            "max_cumulative_gap_at_best_rate": accrual_distance(weekly, best),
        },
        "accrual_backtest": walk_forward(weekly),
        "endpoint": {**ENDPOINT, "arms": endpoint_arms, "pooled_sd": pooled},
        "held_out_dropout": held_out_dropout(site_rows),
    }


def held_out_dropout(site_rows: list[dict[str, object]]) -> list[dict[str, object]]:
    """Fit arm dropout on alternate sites, predict the other sites, in both directions.

    Each row compares the observed discontinuations at the held-out sites with an
    exact binomial test at the fitted probability, which is the independent-dropout
    model the simulator uses.
    """
    ordered = sorted({str(r["site"]) for r in site_rows})
    folds = {"even": set(ordered[0::2]), "odd": set(ordered[1::2])}
    out = []
    for fit_name, fit_sites in folds.items():
        for arm in sorted({str(r["arm"]) for r in site_rows}):
            fit = [r for r in site_rows if r["arm"] == arm and r["site"] in fit_sites]
            test = [r for r in site_rows if r["arm"] == arm and r["site"] not in fit_sites]
            n_fit = sum(int(r["randomized"]) for r in fit)
            p_hat = sum(int(r["discontinued"]) for r in fit) / n_fit
            n_test = sum(int(r["randomized"]) for r in test)
            k_test = sum(int(r["discontinued"]) for r in test)
            test_result = stats.binomtest(k_test, n_test, p_hat)
            out.append(
                {
                    "fit_sites": fit_name,
                    "arm": arm,
                    "fitted_dropout": p_hat,
                    "held_out_randomized": n_test,
                    "held_out_discontinued": k_test,
                    "expected_discontinued": n_test * p_hat,
                    "binomial_p_value": float(test_result.pvalue),
                }
            )
    return out
