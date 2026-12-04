# TrialStress

Python engine for stressing a hypothetical two-arm continuous-endpoint trial design (accrual, dropout, assumed effect), plus a browser demo that runs the same engine in Pyodide.

## Commands

- Install: `make install` (or `python -m pip install -e ".[dev]"` and `cd demo && npm ci`)
- Fetch real data (checksum-verified): `make fetch-data` (`scripts/fetch_data.py`)
- Lint: `make lint` (ruff check and format check)
- Test with coverage: `make test`
- Package: `make build`
- Demo build: `make demo-build` (fetches data, stages Pyodide, builds `demo/dist`)
- Demo, one command: `DEMO_PORT=4208 make demo`
- E2E on the local build: `DEMO_PORT=4208 make e2e`
- README screenshot: `DEMO_PORT=4208 make screenshot`
- Notices: `python scripts/third_party_notices.py`

## Conventions

- Python 3.12, pinned dependencies in `pyproject.toml`, `requirements*.txt`.
- No fake data. Real data only via `scripts/fetch_data.py` with SHA-256 checks; commit aggregates, never raw tables or participant records.
- All simulated outputs are labelled simulated in the UI and reports. Research software, not medical advice.
- Replication `r` is seeded with `SeedSequence([seed, r])`; changing the draw order changes seeded results and breaks the documented counts (1691/2000 baseline).
- Test tolerances are preregistered in `docs/project-contract.md`.
- Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`, `ci:`, `build:`). Never force-push.
- The demo must load nothing from third-party servers; e2e enforces it. Do not edit `demo/public/*` by hand: it is generated.
- Version bump touches `pyproject.toml`, `src/trialstress/__init__.py`, `CHANGELOG.md`.
