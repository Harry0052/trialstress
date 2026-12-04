# Architecture

```mermaid
flowchart LR
  J[Scenario JSON] --> S[schema: validate, hash]
  S --> M[sampler: seeded draws]
  C[calendar: accrual and cutoff] --> M
  M --> A[analysis: t-test, CI, Cohen's d]
  A --> Z[summarize: Clopper-Pearson, diagnostics]
  Z --> R[report: text, JSON, HTML]
  Z --> W[web: JSON in, JSON out]
  W --> P[Pyodide worker in the browser]
  D[(real trial aggregates)] --> V[realdata, backtest: validation]
  D --> P
```

- `schema.py` validates scenario documents and computes the parameter hash. Budgets (planned size, replications, scenarios, input bytes) live here.
- `calendar.py` and `sampler.py` turn a scenario into per-replication draws. Replication `r` uses `SeedSequence([seed, r])` with PCG64, so replications are independent of each other and of the number of replications.
- `analysis.py` is a complete-case pooled t-test with explicit invalid states, estimate, interval and Cohen's d. `power.py` is the exact noncentral-t oracle.
- `summarize.py` and `diagnostics.py` produce rejection frequencies with Monte Carlo intervals and convergence checks. `engine.py` composes them.
- `report.py` and `cli.py` give the command line and static report. `web.py` is the same engine behind a JSON function.
- `realdata.py` and `backtest.py` derive and check real-trial aggregates (offline, used by `scripts/fetch_data.py`).
- `demo/` is a Vite and TypeScript page. A web worker loads self-hosted Pyodide with NumPy and SciPy and the built wheel, then calls `trialstress.web.run_request`. `scripts/stage_demo_assets.py` assembles the runtime into `demo/public/pyodide`.
