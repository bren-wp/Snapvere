#!/usr/bin/env python3
# Snapvere by Brendigo
"""Prepare an isolated, checksum-verified RustSec backport candidate.

Run only in a disposable checkout. This does not modify production sources or
suppress advisories. Keep original third-party sources and licenses intact
except for the explicitly described compatibility patches.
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
    path.write_text(source, encoding="utf-8")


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
    path.write_text(source, encoding="utf-8")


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
    path.write_text(source, encoding="utf-8")
    changed = 0
    for path in sorted((crate / "src").rglob("*.rs")):
        original = path.read_text(encoding="utf-8")
        source, count = re.subn(r"\bproc_macro_error::", "proc_macro_error2::", original)
        if count:
            path.write_text(source, encoding="utf-8")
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


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    args = parser.parse_args()
    root = args.checkout.resolve()
    manifest = root / "apps/desktop/src-tauri/Cargo.toml"
    vendor = root / "vendor/rustsec-candidate"
    if vendor.exists():
        raise ValueError("Candidate directory already exists")
    original = manifest.read_text(encoding="utf-8")
    if "patch" in tomllib.loads(original):
        raise ValueError("Existing Cargo patch configuration requires manual reconciliation")
    vendor.mkdir(parents=True)
    paths = {}
    for name, (version, checksum) in CRATES.items():
        paths[name] = unpack(name, version, checksum, vendor)
    edit_glib(paths["glib"])
    edit_serde_with(paths["serde_with"])
    for name in ("glib-macros", "gtk3-macros"):
        edit_macros(paths[name])
    patch = "\n[patch.crates-io]\n"
    for name, path in paths.items():
        relative = "../../../" + path.relative_to(root).as_posix()
        patch += f'{name} = {{ path = "{relative}" }}\n'
    manifest.write_text(original + patch, encoding="utf-8")
    # Exercise the exact affected public iterator API in the real patched graph.
    test = manifest.parent / "tests/rustsec_glib_backport.rs"
    if test.exists():
        raise ValueError("Candidate regression test already exists")
    test.parent.mkdir(exist_ok=True)
    test.write_text(
        """// Snapvere by Brendigo
#![cfg(target_os = "linux")]
use gtk::glib::{variant::ToVariant, Variant};

#[test]
fn variant_string_iterator_preserves_forward_and_reverse_values() {
    let v = Variant::array_from_iter::<String>([
        "zero".to_variant(),
        "one".to_variant(),
        "two".to_variant(),
        "three".to_variant(),
    ]);
    let mut iter = v.array_iter_str().unwrap();
    assert_eq!(iter.next(), Some("zero"));
    assert_eq!(iter.next_back(), Some("three"));
    assert_eq!(iter.nth(1), Some("two"));
    assert_eq!(iter.next(), None);
    assert_eq!(v.array_iter_str().unwrap().last(), Some("three"));
}
""",
        encoding="utf-8",
    )
    print(json.dumps({name: str(path.relative_to(root)) for name, path in paths.items()}, indent=2))


if __name__ == "__main__":
    main()
