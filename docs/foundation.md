# Foundation

What TrialStress builds on, and what it deliberately does not. Licences come from package metadata or the project's own licence file as read on 2026-12-03. Star counts and release cadence were not verified (the GitHub search API is not reachable from the build environment), so they are not used as evidence here.

| Choice | Role | Licence | Why |
| --- | --- | --- | --- |
| NumPy 2.2.6 | Seeded `SeedSequence` / `PCG64` streams, vectorised draws | BSD-3-Clause | The standard array library; the per-replication seed derivation depends on its stable bit generator. |
| SciPy 1.15.3 | Student-t and noncentral-t distributions, Beta quantiles for Clopper-Pearson, exact binomial test, Monte Carlo goodness-of-fit | BSD-3-Clause | Provides the closed-form oracle (`nct`) and every test used in `docs/validation.md`. |
| Pyodide 314.0.8 | Runs the unmodified Python engine in the browser | MPL-2.0 | Lets the demo execute the real engine rather than a re-implementation. Self-hosted from the official release archive (SHA-256 pinned). |
| pharmaverse CDISC pilot tables | Real parameters and held-out validation data | Apache-2.0 | A public, de-identified two-to-three-arm trial with dates, discontinuations and a continuous vital sign. See `docs/data-sources.md`. |
| pytest, pytest-cov, ruff, build | Development | MIT | Standard tooling. |

## Considered and not adopted

- **statsmodels** `TTestIndPower`: used once as an external check of the exact power value (agreement 2.2e-16, see `docs/validation.md`). Not a dependency: the engine needs only one formula, already in SciPy.
- **rpact (R)** and similar group-sequential packages: licensed LGPL-3, target survival and adaptive designs, and add an R toolchain. Out of scope (no adaptive decisions). See `docs/overlap.md`.
- **lifelines / scikit-survival**: time-to-event tooling; the endpoint here is a continuous score at a fixed readout.
- **Hypothesis**: property-based testing would be a reasonable addition; the current tests use fixed seeds and explicit boundary cases instead.
