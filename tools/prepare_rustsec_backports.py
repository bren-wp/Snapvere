#!/usr/bin/env python3
# Snapvere by Brendigo
"""Materialize the reviewed RustSec source backports before a native build.

The committed manifest and lock are authoritative. Recreate exact registry
sources, preserve third-party licenses and compare any existing generated
tree against a fresh checksum-verified reconstruction. No runtime download,
advisory suppression or dependency resolver mutation is performed.
"""

import argparse
import hashlib
import json
from pathlib import Path
import re
import tarfile
import tempfile
import tomllib
import urllib.request

CRATES = {
    "glib": ("0.18.5", "233daaf6e83ae6a12a52055f568f9d7cf4671dabb78ff9560ab6da230ce00ee5"),
    "glib-macros": ("0.18.5", "0bb0228f477c0900c880fd78c8759b95c7636dbd7842707f49e132378aa2acdc"),
    "gtk3-macros": ("0.18.2", "52ff3c5b21f14f0736fed6dcfc0bfb4225ebf5725f3c0209edeec181e4d73e9d"),
    "serde_with": ("3.24.0", "df9adc193c780ef8f159aee8b61e2d5801aaa555e6eb0947fe45530ec506296f"),
    "tauri-plugin-single-instance": ("2.5.5", "726b6da0dd5bd1344f84f4108a622c07d01923baacb5c803a605189672c5352f"),
    "tauri-plugin-opener": ("2.7.3", "54592c6718b42ab198bf11bda6a428a3553ca2f2f8e506df56f6a063ec328331"),
}


def replace_once(source: str, old: str, new: str) -> str:
    if source.count(old) != 1:
        raise ValueError(f"Unexpected upstream source: {old!r}")
    return source.replace(old, new, 1)


def edit_glib(crate: Path) -> None:
    path = crate / "src/variant_iter.rs"
    source = path.read_text(encoding="utf-8")
    # Exact upstream gtk-rs/gtk-rs-core#1343 change, backported to 0.18.5.
    source = replace_once(source, "let p: *mut libc::c_char = std::ptr::null_mut();",
                          "let mut p: *mut libc::c_char = std::ptr::null_mut();")
    source = replace_once(source, "                &p,\n", "                &mut p,\n")
    path.write_text(source, encoding="utf-8", newline="\n")


def edit_serde_with(crate: Path) -> None:
    path = crate / "Cargo.toml"
    original = path.read_text(encoding="utf-8")
    before = tomllib.loads(original)
    # The optional Chrono integration remains available, but its std/alloc
    # flags are enabled only by explicitly opting into that integration.
    # This candidate is for Snapvere's std-only consumers, not a general
    # upstream no_std-compatible replacement.
    source = original
    for feature in ("alloc", "clock", "std"):
        pattern = r'(?m)^[ \t]*"chrono_0_4\?/' + feature + r'",[ \t]*\n'
        source, count = re.subn(pattern, "", source)
        if count != 1:
            raise ValueError(f"Unexpected weak Chrono feature: {feature}")
    source = replace_once(source, 'chrono_0_4 = ["dep:chrono_0_4"]',
                          'chrono_0_4 = ["dep:chrono_0_4", "chrono_0_4/alloc", "chrono_0_4/clock", "chrono_0_4/std"]')
    expected = before
    expected["features"]["alloc"].remove("chrono_0_4?/alloc")
    expected["features"]["std"].remove("chrono_0_4?/clock")
    expected["features"]["std"].remove("chrono_0_4?/std")
    expected["features"]["chrono_0_4"] += ["chrono_0_4/alloc", "chrono_0_4/clock", "chrono_0_4/std"]
    if tomllib.loads(source) != expected:
        raise ValueError("Unexpected serde_with manifest change")
    path.write_text(source, encoding="utf-8", newline="\n")


def edit_macros(crate: Path) -> None:
    path = crate / "Cargo.toml"
    original = path.read_text(encoding="utf-8")
    expected = tomllib.loads(original)
    old = expected["dependencies"].pop("proc-macro-error")
    if old != {"version": "1.0"}:
        raise ValueError(f"Unexpected macro dependency: {old}")
    expected["dependencies"]["proc-macro-error2"] = {"version": "=2.0.1"}
    source = replace_once(original, '[dependencies.proc-macro-error]\nversion = "1.0"',
                          '[dependencies.proc-macro-error2]\nversion = "=2.0.1"')
    if tomllib.loads(source) != expected:
        raise ValueError("Unexpected macro dependency changes")
    path.write_text(source, encoding="utf-8", newline="\n")
    changed = 0
    for path in sorted((crate / "src").rglob("*.rs")):
        original = path.read_text(encoding="utf-8")
        source, count = re.subn(r"\bproc_macro_error::", "proc_macro_error2::", original)
        if count:
            path.write_text(source, encoding="utf-8", newline="\n")
            changed += count
    if not changed:
        raise ValueError("No macro imports migrated")


def unpack(name: str, version: str, checksum: str, destination: Path) -> Path:
    url = f"https://static.crates.io/crates/{name}/{name}-{version}.crate"
    with urllib.request.urlopen(url, timeout=60) as response:
        payload = response.read(32 * 1024 * 1024 + 1)
    if len(payload) > 32 * 1024 * 1024 or hashlib.sha256(payload).hexdigest() != checksum:
        raise ValueError(f"Invalid registry archive: {name}")
    with tempfile.TemporaryFile() as archive:
        archive.write(payload)
        archive.seek(0)
        with tarfile.open(fileobj=archive, mode="r:gz") as tar:
            prefix = f"{name}-{version}/"
            for member in tar.getmembers():
                if not (member.name == prefix.rstrip("/") or member.name.startswith(prefix)):
                    raise ValueError("Unexpected archive path")
                if not (member.isfile() or member.isdir()):
                    raise ValueError("Unexpected archive entry type")
            tar.extractall(destination, filter="data")
    return destination / f"{name}-{version}"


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


def edit_zbus_plugins(paths: dict, root: Path) -> None:
    single = paths["tauri-plugin-single-instance"]
    patch_manifest(single, True)
    source = single / "src/platform_impl/linux.rs"
    require_blob(source, SINGLE_BASE_BLOB)
    replacement = root / "tools/rustsec-patches/single-instance-linux-6.rs.txt"
    require_blob(replacement, SINGLE_PATCH_BLOB)
    source.write_bytes(replacement.read_bytes())

    opener = paths["tauri-plugin-opener"]
    patch_manifest(opener, False)
    source = opener / "src/reveal_item_in_dir.rs"
    require_blob(source, OPENER_BASE_BLOB)
    text = source.read_text(encoding="utf-8")
    start = text.index('#[cfg(any(\n    target_os = "linux",')
    end = text.index('#[cfg(target_os = "macos")]', start)
    replacement = (root / "tools/rustsec-patches/opener-linux-6.rs.txt").read_text(encoding="utf-8")
    source.write_text(text[:start] + replacement + "\n" + text[end:],
                      encoding="utf-8", newline="\n")


def expected_patches() -> dict:
    return {name: {"path": f"../../../vendor/rustsec-backports/{name}-{version}"}
            for name, (version, _) in CRATES.items()}


def verify_lock(root: Path) -> None:
    manifest = root / "apps/desktop/src-tauri/Cargo.toml"
    if tomllib.loads(manifest.read_text(encoding="utf-8")).get("patch") != {
        "crates-io": expected_patches()
    }:
        raise ValueError("Unexpected Cargo patch configuration")
    packages = tomllib.loads(manifest.with_name("Cargo.lock").read_text(encoding="utf-8"))["package"]
    for name, (version, _) in CRATES.items():
        matches = [p for p in packages if p["name"] == name]
        if len(matches) != 1 or matches[0]["version"] != version or "source" in matches[0] or "checksum" in matches[0]:
            raise ValueError(f"Unexpected patched lock identity: {name}")
    forbidden = {p["name"] for p in packages} & {"chrono", "proc-macro-error", "proc-macro-error-attr", "zbus_names", "zvariant", "zvariant_derive", "zvariant_utils"}
    if [p["version"] for p in packages if p["name"] == "zbus"] != ["6.3.0"]:
        raise ValueError("Expected exactly Zbus 6.3.0")
    if forbidden:
        raise ValueError(f"Retired dependencies in production lock: {forbidden}")


def tree_hashes(root: Path) -> dict:
    records = {}
    if root.is_symlink() or not root.is_dir():
        raise ValueError(f"Invalid source tree: {root}")
    for path in sorted(root.rglob("*")):
        if path.is_symlink():
            raise ValueError(f"Unexpected source symlink: {path}")
        if path.is_file():
            records[path.relative_to(root).as_posix()] = hashlib.sha256(path.read_bytes()).hexdigest()
        elif not path.is_dir():
            raise ValueError(f"Unexpected source entry: {path}")
    return records


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    args = parser.parse_args()
    root = args.checkout.resolve()
    verify_lock(root)
    vendor = root / "vendor/rustsec-backports"
    if vendor.parent.is_symlink():
        raise ValueError("Unexpected vendor symlink")
    vendor.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".rustsec-", dir=vendor.parent) as temp:
        prepared = Path(temp) / "sources"
        prepared.mkdir()
        paths = {name: unpack(name, version, checksum, prepared)
                 for name, (version, checksum) in CRATES.items()}
        edit_glib(paths["glib"])
        edit_serde_with(paths["serde_with"])
        for name in ("glib-macros", "gtk3-macros"):
            edit_macros(paths[name])
        edit_zbus_plugins(paths, root)
        expected = tree_hashes(prepared)
        if vendor.exists() or vendor.is_symlink():
            if tree_hashes(vendor) != expected:
                raise ValueError("Generated source differs from verified backports; remove the generated directory and prepare again")
        else:
            prepared.rename(vendor)
        print(json.dumps({"archive_sha256": {n: v[1] for n, v in CRATES.items()},
                          "verified_source_files": len(expected)}, sort_keys=True))


if __name__ == "__main__":
    main()
