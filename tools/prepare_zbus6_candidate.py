#!/usr/bin/env python3
# Snapvere by Brendigo
"""Prepare a Zbus 6 migration only in a detached disposable checkout.

The existing four production source backports must already be materialized.
Never change the primary checkout or promote an unverified resolver result.
"""
import argparse
import hashlib
from pathlib import Path
import re
import subprocess
import tomllib

from prepare_rustsec_backports import unpack, replace_once

PLUGINS = {
    "tauri-plugin-single-instance": ("2.5.5", "726b6da0dd5bd1344f84f4108a622c07d01923baacb5c803a605189672c5352f"),
    "tauri-plugin-opener": ("2.7.3", "54592c6718b42ab198bf11bda6a428a3553ca2f2f8e506df56f6a063ec328331"),
}
SINGLE_BASE_BLOB = "2e98ea5ed5f69324165741be331cb70e8f705339"
SINGLE_PATCH_BLOB = "4bb95403cdfdd592bc29b36cc091922823b6fc64"
OPENER_BASE_BLOB = "461898c928bb4ff7ee56aab563939d0f5a98a6d6"


def blob_sha(data: bytes) -> str:
    return hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()


def require_blob(path: Path, expected: str) -> None:
    if blob_sha(path.read_bytes()) != expected:
        raise ValueError(f"Unexpected upstream source: {path}")


def patch_manifest(crate: Path, single: bool) -> None:
    path = crate / "Cargo.toml"
    original = path.read_text(encoding="utf-8")
    expected = tomllib.loads(original)
    targets = [target for target in expected["target"].values()
               if "zbus" in target.get("dependencies", {})]
    if len(targets) != 1 or targets[0]["dependencies"]["zbus"] != {"version": "5.9"}:
        raise ValueError("Unexpected plugin Zbus manifest")
    features = ["default-rt", "service"] if single else ["default-rt"]
    targets[0]["dependencies"]["zbus"] = {
        "version": "=6.3.0", "default-features": False, "features": features
    }
    source, count = re.subn(
        r'(?m)^(\[target\.[^\n]+\.dependencies\.zbus\]\n)version = "5\.9"$',
        lambda m: m[1] + 'version = "=6.3.0"\ndefault-features = false\nfeatures = '
        + repr(features).replace("'", '"'),
        original,
    )
    if count != 1:
        raise ValueError("Unexpected Zbus manifest table")
    if single:
        tokio = expected["dependencies"]["tokio"]
        if tokio.get("features") != ["net"]:
            raise ValueError("Unexpected Tokio feature list")
        tokio["features"].append("rt-multi-thread")
        match = re.search(r'(?ms)^\[dependencies\.tokio\]\n.*?(?=^\[|\Z)', source)
        if not match:
            raise ValueError("Tokio table missing")
        updated, count = re.subn(r'(?ms)^features\s*=\s*\[[^\]]*\]',
                                 'features = ["net", "rt-multi-thread"]', match[0])
        if count != 1:
            raise ValueError("Unexpected Tokio manifest")
        source = replace_once(source, match[0], updated)
    if tomllib.loads(source) != expected:
        raise ValueError("Unreviewed plugin manifest change")
    path.write_text(source, encoding="utf-8", newline="\n")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    root = parser.parse_args().checkout.resolve()
    primary = Path(__file__).resolve().parents[1]
    if root == primary:
        raise ValueError("Refusing to modify primary checkout")
    head = subprocess.run(["git", "-C", str(root), "symbolic-ref", "-q", "HEAD"],
                          capture_output=True, check=False)
    if head.returncode != 1:
        raise ValueError("Candidate checkout must be detached")
    manifest = root / "apps/desktop/src-tauri/Cargo.toml"
    original = manifest.read_text(encoding="utf-8")
    if len(tomllib.loads(original).get("patch", {}).get("crates-io", {})) != 4:
        raise ValueError("Expected the four production source backports")
    vendor = root / "vendor/rustsec-zbus-candidate"
    vendor.mkdir(parents=True, exist_ok=False)
    paths = {name: unpack(name, version, checksum, vendor)
             for name, (version, checksum) in PLUGINS.items()}
    single = paths["tauri-plugin-single-instance"]
    patch_manifest(single, True)
    source = single / "src/platform_impl/linux.rs"
    require_blob(source, SINGLE_BASE_BLOB)
    replacement = primary / "tools/rustsec-patches/single-instance-linux-6.rs.txt"
    require_blob(replacement, SINGLE_PATCH_BLOB)
    source.write_bytes(replacement.read_bytes())

    opener = paths["tauri-plugin-opener"]
    patch_manifest(opener, False)
    source = opener / "src/reveal_item_in_dir.rs"
    require_blob(source, OPENER_BASE_BLOB)
    text = source.read_text(encoding="utf-8")
    start = text.index('#[cfg(any(\n    target_os = "linux",')
    end = text.index('#[cfg(target_os = "macos")]', start)
    replacement = (primary / "tools/rustsec-patches/opener-linux-6.rs.txt").read_text(encoding="utf-8")
    source.write_text(text[:start] + replacement + "\n" + text[end:],
                      encoding="utf-8", newline="\n")
    for name, (version, _) in PLUGINS.items():
        original += f'{name} = {{ path = "../../../vendor/rustsec-zbus-candidate/{name}-{version}" }}\n'
    # Direct dev dependency for the isolated real D-Bus regression test.
    original += '\n[target.\'cfg(target_os = "linux")\'.dev-dependencies]\nzbus = "=6.3.0"\n'
    manifest.write_text(original, encoding="utf-8", newline="\n")
    test = manifest.parent / "tests/rustsec_zbus6.rs"
    test.write_bytes((primary / "tools/rustsec-patches/zbus6-regression.rs.txt").read_bytes())


if __name__ == "__main__":
    main()
