"""JSON-in, JSON-out entry point used by the browser demo (Pyodide) and by tests.

It runs the same engine as the command line. The request is
``{"scenarios": [<scenario document>, ...]}`` with the baseline first.
Failures come back as ``{"error": {...}}`` instead of raising, so the page can
show them.
"""

from __future__ import annotations

import json

from trialstress.engine import run_scenario
from trialstress.errors import BudgetError, SchemaError, TrialStressError
from trialstress.report import ComparisonReport, comparison_payload
from trialstress.schema import MAX_INPUT_BYTES, MAX_SCENARIOS, scenario_from_mapping


def run_request(request_json: str) -> str:
    try:
        return json.dumps(_run(request_json), allow_nan=False)
    except TrialStressError as exc:
        error = {"category": exc.category, "message": exc.message, "field": exc.field}
        return json.dumps({"error": error})


def _run(request_json: str) -> dict[str, object]:
    if len(request_json.encode("utf-8")) > MAX_INPUT_BYTES:
        raise BudgetError("request is larger than the input budget", "request")
    try:
        document = json.loads(request_json)
    except json.JSONDecodeError as exc:
        raise SchemaError(f"request is not valid JSON: {exc.msg}", "request") from exc
    scenarios = document.get("scenarios") if isinstance(document, dict) else None
    if not isinstance(scenarios, list) or len(scenarios) < 1:
        raise SchemaError("request needs a non-empty 'scenarios' list", "scenarios")
    if len(scenarios) > MAX_SCENARIOS:
        raise BudgetError(f"at most {MAX_SCENARIOS} scenarios per request", "scenarios")
    results = tuple(run_scenario(scenario_from_mapping(item)) for item in scenarios)
    payload = comparison_payload(ComparisonReport(results))
    for row, result in zip(payload["scenarios"], results, strict=True):  # type: ignore[arg-type]
        summary = result.summary
        row["convergence"] = result.convergence
        row["mean_estimated_difference"] = summary.mean_estimated_difference
        row["mean_cohens_d"] = summary.mean_cohens_d
        row["ci_coverage"] = summary.ci_coverage
    return payload
