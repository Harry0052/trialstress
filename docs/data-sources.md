# Data sources

The engine itself draws hypothetical outcomes. Real data is used to set realistic assumptions in the demo presets and to test the simulator's assumptions against a real trial. No participant-level record is committed or shown.

| Source | What is used | Licence | Access |
| --- | --- | --- | --- |
| CDISC pilot study (`CDISCPILOT01`), subject-level table `adsl` from the pharmaverseadam package (1.4.0) | Arm, randomization date (as weeks since the first randomization), site, end-of-study status. 254 randomized participants. | Apache-2.0 (package licence; the package describes the data as test data) | `csv/pharmaverseadam/adsl.csv` in the Rdatasets collection |
| Same study, vital signs `vs` from pharmaversesdtm (1.6.0) | Supine systolic blood pressure, baseline and Week 24, to get the spread (SD) and test normality | Apache-2.0 | `csv/pharmaversesdtm/vs.csv` in Rdatasets |

Attribution: data from the CDISC pilot study as distributed by the pharmaverse project (https://github.com/pharmaverse). The Rdatasets collection (GPL-3) is used only as a CSV mirror; nothing from it is redistributed.

## Reproducing

```bash
python scripts/fetch_data.py
```

The script tries the canonical Rdatasets host first, then a commit-pinned GitHub raw copy (Rdatasets commit `1dcc2bf5f955cc1224a3e1307256e1fe86b68dae`). Either copy must match the same SHA-256 or the script stops:

| File | SHA-256 |
| --- | --- |
| `adsl.csv` | `91e2e40b0f4322770de0ee62a68e8284d41840269724bc1db50aa6e9091b5f6c` |
| `vs.csv` | `ae84db8e7db7d00c63abaabacb1b1becef1b38245c0e9ebab73ab0269b318bf8` |

Raw tables go to `data/raw/` (git-ignored). The committed output is `data/reference/cdisc_pilot_aggregates.json`: arm counts, per-site discontinuation counts, weekly randomization counts, endpoint summary statistics and the held-out checks. Re-deriving from the verified raw tables reproduces it exactly (`tests/test_realdata_and_diagnostics.py`).

## Definitions and limits

- Dropout means an end-of-study status other than `COMPLETED`. It includes every reason, not only loss to follow-up.
- The endpoint mean and SD are for participants who reached Week 24 and so exclude dropouts; the SD is used only as a realistic spread. The observed arm differences are not used as, or reported as, an effect.
- The study is a three-arm trial in a different clinical area. TrialStress uses it for realism of dropout, accrual and spread, not as the subject of the simulated trial. The demo's simulated study stays hypothetical, and makes no safety or efficacy claim.
