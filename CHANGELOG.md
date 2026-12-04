# Changelog

## 0.2.0 — 2026-12-04

- Live demo (GitHub Pages) that runs the real engine in the browser with Pyodide, NumPy and SciPy, deployed from `main` with a smoke test against the live URL.
- Real-trial reference data (CDISC pilot study tables via pharmaverse, Apache-2.0): checksum-verified fetch script, committed aggregates, held-out validation of the dropout model, accrual curve comparison.
- Effect size (Cohen's d), confidence interval and interval coverage per replication; Monte Carlo convergence diagnostics; walk-forward accrual forecast backtest with value-at-risk style metrics and a no-look-ahead test.
- `trialstress.web.run_request`, a JSON entry point shared by the demo and tests.
- The t-test p-value is computed directly from the pooled statistic (identical results, about four times faster).
- Docs: foundation, data sources, architecture, validation against real data; build log moved to `docs/history/`. CI runs lint, coverage, build, demo build and Playwright e2e; release and Dependabot configuration added.

## 0.1.0 — 2026-11-23

First working release.

- JSON scenarios for a fixed 1:1 trial with a synthetic continuous endpoint.
- Weekly accrual calendar, independent dropout by arm, and a complete-case two-sided pooled t-test.
- Monte Carlo rejection frequencies with Clopper-Pearson intervals, invalid-analysis counts, and a baseline comparison.
- Command-line validate, run, and compare commands, plus text, JSON, and HTML reports.
- Authored fixtures only. No remote data and no patient records.
