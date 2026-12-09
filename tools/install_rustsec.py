#!/usr/bin/env python3
"""Install the pinned RustSec scanner from its verified registry archive.

Only the four withdrawn dependency entries in the published lock are changed.
Cargo still validates the resulting dependency graph and builds with --locked.
This tool is CI-only; it never runs in the desktop application.
"""

import hashlib
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile
import tomllib
import urllib.request

VERSION = "0.23.0"
ARCHIVE_SHA256 = "956f85aedfb64db887ec38466f982fc2b1ae55de726d4a12f2fddd5b812c6446"
# Registry index: rust-lang/crates.io-index, se/rd/{serde,serde_core,serde_derive}
# and pi/n-/pin-project-lite. No non-development dependency list changes.
REPLACEMENTS = {
    "serde": (
        "1.0.229", "4148590afebada386688f18773da617792bf2ef03ffc1e4cbd2b1d45b023e0ba",
        "1.0.230", "8437a8b4601ee770ce0c773480d21c760ee62f8fd64acfa662c4ab70a984f7a9",
    ),
    "serde_core": (
        "1.0.229", "67dca2c9c51e58a4791a4b1ed58308b39c64224d349a935ab5039aa360942a48",
        "1.0.230", "10d1b8f4d9b0d838d1d99669695e4f1624eee663c864b8082bf19e9ee97d9d28",
    ),
    "serde_derive": (
        "1.0.229", "e7a5d71263a5a7d47b41f6b3f06ba276f10cc18b0931f1799f710578e2309348",
        "1.0.230", "b0ae7ca74a3d1f19b1f0505dd53c9be96d8f4b54175516764124da7422cfb85e",
    ),
    "pin-project-lite": (
        "0.2.17", "a89322df9ebe1c1578d689c92318e070967d1042b512afbe49518723f4e6d5cd",
        "0.2.19", "f120c8d5021b34abd2f2ffd7ee96687cbcd6c54a3e68d86b6169f4a5cd480ffe",
    ),
}


def remediate_lock(original: str) -> str:
    parsed = tomllib.loads(original)
    expected = tomllib.loads(original)
    chunks = original.split("[[package]]")
    seen = set()
    for i, chunk in enumerate(chunks[1:], 1):
        match = re.match(r'\s*name = "([^"]+)"', chunk)
        if not match or match[1] not in REPLACEMENTS:
            continue
        name = match[1]
        old, old_hash, new, new_hash = REPLACEMENTS[name]
        if name in seen:
            raise ValueError(f"Duplicate locked package: {name}")
        seen.add(name)
        entry = parsed["package"][i - 1]
        if (entry["name"], entry["version"], entry.get("checksum"), entry.get("source")) != (
            name, old, old_hash, "registry+https://github.com/rust-lang/crates.io-index"
        ):
            raise ValueError(f"Unexpected upstream lock entry: {name}")
        chunks[i] = chunk.replace(f'version = "{old}"', f'version = "{new}"', 1).replace(
            f'checksum = "{old_hash}"', f'checksum = "{new_hash}"', 1
        )
        expected["package"][i - 1].update(version=new, checksum=new_hash)
    if seen != set(REPLACEMENTS):
        raise ValueError(f"Missing expected lock entries: {set(REPLACEMENTS) - seen}")
    result = "[[package]]".join(chunks)
    if tomllib.loads(result) != expected:
        raise ValueError("Unexpected additional lockfile changes")
    return result


def main() -> None:
    with tempfile.TemporaryDirectory(prefix="snapvere-rustsec-") as temp:
        root = Path(temp)
        archive = root / "cargo-audit.crate"
        url = f"https://static.crates.io/crates/cargo-audit/cargo-audit-{VERSION}.crate"
        with urllib.request.urlopen(url, timeout=60) as response:
            payload = response.read(16 * 1024 * 1024 + 1)
        if len(payload) > 16 * 1024 * 1024 or hashlib.sha256(payload).hexdigest() != ARCHIVE_SHA256:
            raise ValueError("RustSec scanner archive checksum mismatch")
        archive.write_bytes(payload)
        with tarfile.open(archive, "r:gz") as source:
            source.extractall(root, filter="data")
        crate = root / f"cargo-audit-{VERSION}"
        lock = crate / "Cargo.lock"
        corrected = remediate_lock(lock.read_text(encoding="utf-8"))
        lock.write_text(corrected, encoding="utf-8")
        subprocess.run(["cargo", "install", "--path", str(crate), "--locked", "--force"], check=True)
        if lock.read_text(encoding="utf-8") != corrected:
            raise ValueError("Cargo changed the verified scanner lock")
        subprocess.run(["cargo", "audit", "--deny", "yanked", "--file", str(lock)], check=True)


if __name__ == "__main__":
    main()
