#!/usr/bin/env python3
# Snapvere by Brendigo
"""Install the exact reviewed upstream RustSec scanner development revision.

The published 0.23.0 dependency graph retains heapless 0.8 via faster-hex.
The pinned upstream 0.24.0 development revision upgrades gix to 0.91 and
faster-hex to 2.1, removing heapless from the full workspace lock.
No advisory suppression or target filtering is used.
"""

import argparse
from pathlib import Path
import re
import subprocess
import tempfile
import tomllib

UPSTREAM = "https://github.com/RustSec/rustsec.git"
REVISION = "d180e667cab425eab8e252d3b203b822dac964c7"
TREE = "10313ca680c0024d8025c493c7cc8089b90a6b9e"
# CI-only toolchain; application MSRV and native authentication tests are unchanged.
TOOLCHAIN = "1.100.0"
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


def run_git(root: Path, *args: str) -> str:
    return subprocess.check_output(
        ["git", "-C", str(root), *args], text=True
    ).strip()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--strict", action="store_true", help="Reject every RustSec warning")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="snapvere-rustsec-") as temp:
        root = Path(temp)
        run_git(root, "init", "--quiet")
        run_git(root, "remote", "add", "origin", UPSTREAM)
        run_git(root, "fetch", "--depth=1", "--no-tags", "origin", REVISION)
        run_git(root, "checkout", "--detach", REVISION)
        if run_git(root, "rev-parse", "HEAD") != REVISION:
            raise ValueError("Unexpected RustSec source revision")
        if run_git(root, "rev-parse", "HEAD^{tree}") != TREE:
            raise ValueError("Unexpected RustSec source tree")
        if run_git(root, "status", "--porcelain"):
            raise ValueError("RustSec checkout is not clean")

        lock = root / "Cargo.lock"
        corrected = remediate_lock(lock.read_text(encoding="utf-8"))
        packages = tomllib.loads(corrected)["package"]
        if any(p["name"] == "heapless" for p in packages):
            raise ValueError("Heapless remains in the scanner workspace lock")
        for name, version in (("cargo-audit", "0.24.0"), ("gix", "0.91.0"), ("faster-hex", "2.1.0")):
            if [p["version"] for p in packages if p["name"] == name] != [version]:
                raise ValueError(f"Unexpected scanner dependency identity: {name}")
        lock.write_text(corrected, encoding="utf-8")
        subprocess.run(["rustup", "toolchain", "install", TOOLCHAIN, "--profile", "minimal"], check=True)
        subprocess.run(
            ["cargo", f"+{TOOLCHAIN}", "install", "--path", str(root / "cargo-audit"), "--locked", "--force"],
            check=True,
        )
        if lock.read_text(encoding="utf-8") != corrected:
            raise ValueError("Cargo changed the verified scanner lock")
        deny = "warnings" if args.strict else "yanked"
        subprocess.run(["cargo", "audit", "--deny", deny, "--file", str(lock)], check=True)


if __name__ == "__main__":
    main()
