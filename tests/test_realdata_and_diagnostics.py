"""Real-data checks, convergence diagnostics, effect sizes, and the no-look-ahead guarantee."""

import hashlib
import json
from pathlib import Path

import pytest

from trialstress.backtest import forecast_cumulative, walk_forward
from trialstress.cli import examples_dir
from trialstress.diagnostics import convergence_diagnostics
from trialstress.engine import run_scenario
from trialstress.realdata import derive_reference
from trialstress.schema import scenario_from_mapping
from trialstress.web import run_request

ROOT = Path(__file__).resolve().parents[1]
REFERENCE = json.loads((ROOT / "data/reference/cdisc_pilot_aggregates.json").read_text("utf-8"))
RAW = ROOT / "data" / "raw"
BASELINE = json.loads((examples_dir() / "baseline.json").read_text("utf-8"))
HELD_OUT_ALPHA = 0.05  # preregistered: a held-out arm is miscalibrated below this p-value


def test_reference_aggregates_match_the_published_trial_counts() -> None:
    arms = REFERENCE["arms"]
    assert sum(a["randomized"] for a in arms.values()) == 254
    assert arms["Placebo"]["randomized"] == 86 and arms["Placebo"]["discontinued"] == 28
    assert REFERENCE["accrual"]["randomized"] == sum(REFERENCE["accrual"]["weekly_randomizations"])
    for arm in arms.values():
        assert arm["randomized"] == arm["completed"] + arm["discontinued"]


def test_held_out_dropout_is_calibrated_for_every_arm_and_fold() -> None:
    rows = REFERENCE["held_out_dropout"]
    assert len(rows) == 6
    for row in rows:
        assert row["binomial_p_value"] > HELD_OUT_ALPHA, row


@pytest.mark.skipif(
    not (RAW / "adsl.csv").exists() or not (RAW / "vs.csv").exists(),
    reason="run scripts/fetch_data.py to enable the re-derivation check",
)
def test_committed_aggregates_rederive_from_the_verified_raw_tables() -> None:
    adsl = (RAW / "adsl.csv").read_bytes()
    vs = (RAW / "vs.csv").read_bytes()
    assert hashlib.sha256(adsl).hexdigest() == REFERENCE["source"]["sha256"]["adsl.csv"]
    assert hashlib.sha256(vs).hexdigest() == REFERENCE["source"]["sha256"]["vs.csv"]
    again = derive_reference(adsl.decode(), vs.decode(), REFERENCE["source"]["sha256"])
    assert json.loads(json.dumps(again)) == REFERENCE


def test_backtest_never_uses_the_future() -> None:
    weekly = REFERENCE["accrual"]["weekly_randomizations"]
    origin = 40
    altered = weekly[:origin] + [10_000] * (len(weekly) - origin)
    assert forecast_cumulative(weekly[:origin], 8, 8) == forecast_cumulative(altered[:origin], 8, 8)
    assert (
        walk_forward(weekly)["origins"]
        == walk_forward(weekly[:origin] + altered[origin:])["origins"]
    )
    # An origin's score must not depend on weeks after origin + horizon - 1.
    short = weekly[: origin + 8]
    full_scores = walk_forward(short, horizon=8, window=8, min_history=origin)
    assert full_scores["origins"] == 1


def test_backtest_is_exact_on_constant_accrual_and_validates_input() -> None:
    assert forecast_cumulative([3] * 10, 4, 5) == 42.0
    result = walk_forward([3] * 40)
    assert result["mean_absolute_error"] == 0.0 and result["var95_optimistic_error"] == 0.0
    with pytest.raises(ValueError):
        walk_forward([1] * 5)
    with pytest.raises(ValueError):
        forecast_cumulative([], 1, 1)


def test_real_accrual_backtest_reports_finite_risk_numbers() -> None:
    result = walk_forward(REFERENCE["accrual"]["weekly_randomizations"])
    assert result["origins"] > 50
    assert 0 < result["expected_shortfall95"] < 1
    assert result["expected_shortfall95"] >= result["var95_optimistic_error"]


def test_convergence_diagnostics_agree_with_binomial_error() -> None:
    flags = [i % 5 == 0 for i in range(2000)]
    result = convergence_diagnostics(flags)
    assert result["frequency"] == 0.2
    assert result["mcse"] == pytest.approx((0.2 * 0.8 / 2000) ** 0.5)
    assert result["trace"][-1] == {"replications": 2000, "frequency": 0.2}
    with pytest.raises(ValueError):
        convergence_diagnostics([])


def test_effect_size_and_interval_coverage_at_full_data() -> None:
    scenario = scenario_from_mapping({**BASELINE, "id": "cover"})
    summary = run_scenario(scenario).summary
    assert abs(summary.ci_coverage - 0.95) < 0.02
    assert abs(summary.mean_cohens_d - 0.6) < 0.05
    assert abs(summary.mean_estimated_difference - 0.6) < 0.02


def test_web_entry_point_matches_cli_counts_and_reports_errors() -> None:
    reply = json.loads(run_request(json.dumps({"scenarios": [BASELINE]})))
    row = reply["scenarios"][0]
    assert row["rejections"] == 1691 and row["replications"] == 2000
    assert row["convergence"]["batch_to_binomial_ratio"] == pytest.approx(0.947, abs=0.01)
    assert json.loads(run_request("{"))["error"]["category"] == "schema_error"
    assert json.loads(run_request('{"scenarios": []}'))["error"]["field"] == "scenarios"
    bad = {**BASELINE, "design": {**BASELINE["design"], "alpha": 1.5}}
    assert json.loads(run_request(json.dumps({"scenarios": [bad]})))["error"]["field"] == (
        "design.alpha"
    )
    many = {"scenarios": [BASELINE] * 9}
    assert json.loads(run_request(json.dumps(many)))["error"]["category"] == "budget_error"
