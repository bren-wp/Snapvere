#!/usr/bin/env python3
# Snapvere by Brendigo
"""Install the pinned RustSec scanner from its verified registry archive.

Only reviewed withdrawn or security-affected entries and required compatible
transitive updates in the published lock are changed.
Cargo still validates the resulting dependency graph and builds with --locked.
This tool is CI-only; it never runs in the desktop application.
"""

import argparse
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
# and pi/n-/pin-project-lite. The additional security fixes below use the
# same registry index and upstream cargo-audit/v0.23.0 lock identities.
# url 2.5.9 requires form_urlencoded >=1.2.3; its percent-encoding
# requirement is already satisfied by the upstream lock (2.3.2).
# serde_json's new optional preserve_order dependencies are not active here.
# heapless 0.8 is still constrained by faster-hex 0.10.1; do not force
# an incompatible major-version substitution or suppress its audit findings.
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
    "quinn-proto": (
        "0.11.18", "a9746dbde176634f4f2f1faf2404e30a31b2bc1e9cafb5329c95d8177a18c9fc",
        "0.11.19", "0e750cca55fe4f0439a15d0bb529da9651e79993e8e72c61a899a36d462befbe",
    ),
    "quinn-udp": (
        "0.5.15", "35a133f956daabe89a61a685c2649f13d82d5aa4bd5d12d1277e1072a21c0694",
        "0.5.16", "af66907df18639dcf4db56ca65490cabc4b27a97dbadd96f2926cca73298f016",
    ),
    "serde_json": (
        "1.0.151", "c841b55ecdae098c80dcae9cf767f6f8a0c2cdb3416bbef72181df4d0fe73f14",
        "1.0.157", "debc07d7854b58dfc9e9b75c1ed833dbc8fa7e5a1458fc0c7e33d217567eb9cc",
    ),
    "form_urlencoded": (
        "1.2.2", "cb4cb245038516f5f85277875cdaa4f7d2c9a0fa0468de06ed190163b1581fcf",
        "1.2.3", "afa489199eaffb1211795df1c6236ce1ad0d41a6fa45250add73e3b02420f06e",
    ),
    "url": (
        "2.5.8", "ff67a8a4397373c3ef660812acab3268222035010ab8680ec4215f38ba3d0eed",
        "2.5.9", "f00cd2407bb42c0ef17be88d4cf020f5cceffd121665bac9b8b9493a369b3b1a",
    ),
    "rustix": (
        "1.1.5", "891efababe418670775f199f0d233d84843c227a0949a883ce15b37c78d6629d",
        "1.1.6", "e5e76742e5294153d4dde1207dbec5bdd81eef6fabdc0d2118babadabfd858aa",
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
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--strict", action="store_true", help="Reject every RustSec warning")
    args = parser.parse_args()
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
        deny = "warnings" if args.strict else "yanked"
        subprocess.run(["cargo", "audit", "--deny", deny, "--file", str(lock)], check=True)


if __name__ == "__main__":
    main()
