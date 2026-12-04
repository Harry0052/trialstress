#!/usr/bin/env python3
"""Stage everything the browser demo loads, so the built site needs no third-party server.

* Pyodide runtime, NumPy, SciPy and OpenBLAS, taken from the official Pyodide
  release archive on GitHub (SHA-256 pinned below), into demo/public/pyodide/
* the trialstress wheel built from this checkout, into the same folder
* the committed real-data aggregates, into demo/public/data/
"""

from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VERSION = "314.0.8"
URL = f"https://github.com/pyodide/pyodide/releases/download/{VERSION}/pyodide-{VERSION}.tar.bz2"
SHA256 = "ce4ac9b450c22b1cee278ddda7c12ee5b83acb1f967d0675fff189be6739e574"
WANTED = {
    "pyodide.mjs",
    "pyodide.asm.mjs",
    "pyodide.asm.wasm",
    "python_stdlib.zip",
    "pyodide-lock.json",
}
PACKAGES = ("numpy", "scipy", "libopenblas")
PUBLIC = ROOT / "demo" / "public"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def download_archive() -> Path:
    cache = ROOT / ".cache"
    cache.mkdir(exist_ok=True)
    archive = cache / f"pyodide-{VERSION}.tar.bz2"
    if not archive.exists() or sha256(archive) != SHA256:
        print(f"downloading {URL}")
        with urllib.request.urlopen(URL, timeout=300) as response, archive.open("wb") as out:  # noqa: S310
            shutil.copyfileobj(response, out)
    if sha256(archive) != SHA256:
        raise SystemExit(f"{archive}: sha256 mismatch, expected {SHA256}")
    return archive


def main() -> int:
    target = PUBLIC / "pyodide"
    shutil.rmtree(target, ignore_errors=True)
    target.mkdir(parents=True)
    with tarfile.open(download_archive(), "r:bz2") as archive:
        members = {Path(m.name).name: m for m in archive if m.isfile()}
        lock = json.load(archive.extractfile(members["pyodide-lock.json"]))  # type: ignore[arg-type]
        files = set(WANTED) | {lock["packages"][name]["file_name"] for name in PACKAGES}
        for name in sorted(files):
            source = archive.extractfile(members[name])
            assert source is not None
            with (target / name).open("wb") as out:
                shutil.copyfileobj(source, out)
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(
            [sys.executable, "-m", "build", "--wheel", "--outdir", tmp, str(ROOT)], check=True
        )
        wheel = next(Path(tmp).glob("trialstress-*.whl"))
        shutil.copy(wheel, target / "trialstress-py3-none-any.whl")
    data = PUBLIC / "data"
    data.mkdir(parents=True, exist_ok=True)
    shutil.copy(ROOT / "data" / "reference" / "cdisc_pilot_aggregates.json", data)
    print("staged:", ", ".join(sorted(p.name for p in target.iterdir())))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
