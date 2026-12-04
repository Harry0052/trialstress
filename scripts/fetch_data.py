#!/usr/bin/env python3
"""Download the real trial tables, verify SHA-256, and derive the committed aggregates.

Source: the CDISC pilot study tables (STUDYID CDISCPILOT01) as packaged by the
pharmaverse (Apache-2.0) and mirrored as CSV by Rdatasets. The canonical host
is tried first; the commit-pinned GitHub raw copy is the fallback. Both must hash
to the same SHA-256 or the script stops. Raw tables go to data/raw (git-ignored);
only the aggregate file data/reference/cdisc_pilot_aggregates.json is committed.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from trialstress.realdata import derive_reference  # noqa: E402

RDATASETS_COMMIT = "1dcc2bf5f955cc1224a3e1307256e1fe86b68dae"
SOURCES = {
    "adsl.csv": {
        "table": "pharmaverseadam::adsl (Subject Level Analysis)",
        "path": "csv/pharmaverseadam/adsl.csv",
        "sha256": "91e2e40b0f4322770de0ee62a68e8284d41840269724bc1db50aa6e9091b5f6c",
    },
    "vs.csv": {
        "table": "pharmaversesdtm::vs (Vital Signs)",
        "path": "csv/pharmaversesdtm/vs.csv",
        "sha256": "ae84db8e7db7d00c63abaabacb1b1becef1b38245c0e9ebab73ab0269b318bf8",
    },
}
CANONICAL = "https://vincentarelbundock.github.io/Rdatasets/{path}"
MIRROR = (
    "https://raw.githubusercontent.com/vincentarelbundock/Rdatasets/" + RDATASETS_COMMIT + "/{path}"
)


def fetch(path: str, expected: str) -> tuple[bytes, str]:
    errors = []
    for template in (CANONICAL, MIRROR):
        url = template.format(path=path)
        try:
            with urllib.request.urlopen(url, timeout=60) as response:  # noqa: S310
                body = response.read()
        except OSError as exc:
            errors.append(f"{url}: {exc}")
            continue
        digest = hashlib.sha256(body).hexdigest()
        if digest != expected:
            errors.append(f"{url}: sha256 {digest} != {expected}")
            continue
        return body, url
    raise SystemExit("could not fetch a verified copy:\n  " + "\n  ".join(errors))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--raw-dir", type=Path, default=ROOT / "data" / "raw")
    parser.add_argument("--out", type=Path, default=ROOT / "data" / "reference")
    args = parser.parse_args()
    args.raw_dir.mkdir(parents=True, exist_ok=True)
    args.out.mkdir(parents=True, exist_ok=True)
    used = {}
    for name, info in SOURCES.items():
        target = args.raw_dir / name
        if target.exists() and hashlib.sha256(target.read_bytes()).hexdigest() == info["sha256"]:
            used[name] = "cached (sha256 verified)"
            continue
        body, url = fetch(info["path"], info["sha256"])
        target.write_bytes(body)
        used[name] = url
        print(f"fetched {name} from {url}")
    reference = derive_reference(
        (args.raw_dir / "adsl.csv").read_text(encoding="utf-8"),
        (args.raw_dir / "vs.csv").read_text(encoding="utf-8"),
        {name: info["sha256"] for name, info in SOURCES.items()},
    )
    destination = args.out / "cdisc_pilot_aggregates.json"
    destination.write_text(json.dumps(reference, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"wrote {destination} (sha256 {hashlib.sha256(destination.read_bytes()).hexdigest()})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
