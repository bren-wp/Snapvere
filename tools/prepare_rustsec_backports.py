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


# These transformations reproduce the verified candidate source byte-for-byte.
# The intermediate spelling is only an in-memory/on-disk build preparation
# step inside the temporary tree; Cargo never resolves either retired crate.
def edit(path: Path, transform) -> None:
    original = path.read_text(encoding="utf-8")
    updated = transform(original)
    if updated == original:
        raise ValueError(f"No reviewed change in {path}")
    path.write_text(updated, encoding="utf-8", newline="\n")


def remove_dependency(crate: Path) -> None:
    path = crate / "Cargo.toml"
    original = path.read_text(encoding="utf-8")
    expected = tomllib.loads(original)
    if expected["dependencies"].pop("proc-macro-error2") != {"version": "=2.0.1"}:
        raise ValueError("Unexpected intermediate macro dependency")
    source = replace_once(original, '[dependencies.proc-macro-error2]\nversion = "=2.0.1"\n', "")
    if tomllib.loads(source) != expected:
        raise ValueError("Unexpected dependency change")
    path.write_text(source, encoding="utf-8", newline="\n")


def remove_attributes(source: str) -> str:
    source = replace_once(source, "use proc_macro_error2::proc_macro_error;\n", "")
    return source.replace("#[proc_macro_error]\n", "")


def callsite_errors(source: str, expected: int, entrypoint=False) -> str:
    source, imports = re.subn(r"(?m)^[ \t]*use proc_macro_error2::abort_call_site;\n", "", source)
    if imports == 0:
        raise ValueError("Missing call-site diagnostic import")
    pattern = r'abort_call_site!\(\s*("(?:\\.|[^"\\])*"|[A-Za-z_][A-Za-z_0-9:]*)\s*\)'
    def replacement(match):
        suffix = ".into()" if entrypoint else ""
        return "return syn::Error::new(proc_macro2::Span::call_site(), " + match[1] + ").to_compile_error()" + suffix
    source, count = re.subn(pattern, replacement, source)
    if count != expected:
        raise ValueError(f"Expected {expected} call-site diagnostics, found {count}")
    return source


def edit_closure(source: str) -> str:
    source = replace_once(source, "use proc_macro_error2::abort;\n", "")
    source = replace_once(source, '''abort!(
                idents,
                "Unknown keyword `{}`, only `watch`, `weak-allow-none`, `to-owned` and `strong` are allowed",
                k,
            )''', '''return Err(syn::Error::new_spanned(
                idents,
                format!("Unknown keyword `{}`, only `watch`, `weak-allow-none`, `to-owned` and `strong` are allowed", k),
            ))''')
    # Preserve the exact message and span; the second diagnostic is combined
    # rather than discarded (syn emits an additional compile_error).
    source = replace_once(source, r'''abort!(
                    name,
                    "Can't use `self` as variable name. Try storing it in a temporary variable or \
                    rename it using `as`."
                )''', '''return Err(syn::Error::new_spanned(
                    name,
                    "Can't use `self` as variable name. Try storing it in a temporary variable or rename it using `as`.",
                ))''')
    source = replace_once(source, '''abort!(
                    name.span(),
                    "`{}`: Field accesses are not allowed as is, you must rename it!",
                    name
                )''', '''return Err(syn::Error::new(
                    name.span(),
                    format!("`{}`: Field accesses are not allowed as is, you must rename it!", name),
                ))''')
    source = replace_once(source, '''abort!(
                            capture.start,
                            "Only one `@watch` capture is allowed per closure";
                            note = existing.start => "Previous `@watch` found here"
                        );''', '''let mut error = syn::Error::new(capture.start, "Only one `@watch` capture is allowed per closure");
                        error.combine(syn::Error::new(existing.start, "Previous `@watch` found here"));
                        return Err(error);''')
    source = replace_once(source, 'abort!(closure, "Async closure not allowed")', 'return Err(syn::Error::new_spanned(closure, "Async closure not allowed"))')
    source = replace_once(source, r'''abort!(
                closure,
                "Closure with captures needs to be \"moved\" so please add `move` before closure"
            )''', r'''return Err(syn::Error::new_spanned(
                closure,
                "Closure with captures needs to be \"moved\" so please add `move` before closure",
            ))''')
    return source


def edit_variant(source: str) -> str:
    source = replace_once(source, "use proc_macro_error2::abort;\n", "")
    source = replace_once(source, "let mode = get_enum_mode(&input.attrs);", """let mode = match get_enum_mode(&input.attrs) {
                Ok(mode) => mode,
                Err(error) => return error.into_compile_error().into(),
            };""")
    # Validate unsupported modes before entering the lazy quote iterator.
    start = source.index("        if !matches!(v.fields, syn::Fields::Unit) {")
    end = source.index("        match &v.fields {", start)
    old = source[start:end]
    if old.count("abort!(") != 2:
        raise ValueError("Unexpected enum validation")
    source = replace_once(source, old, "")
    marker = "    let to = data_enum.variants.iter().enumerate().map(|(index, v)| {"
    source = replace_once(source, marker, """    if let Some(v) = data_enum.variants.iter().find(|v| !matches!(v.fields, syn::Fields::Unit)) {
        let diagnostic = match &mode {
            EnumMode::Enum { .. } => Some("#[variant_enum(enum) only allowed with C-style enums using #[derive(glib::Enum)]"),
            EnumMode::Flags { .. } => Some("#[variant_enum(flags) only allowed with bitflags using #[glib::flags]"),
            _ => None,
        };
        if let Some(message) = diagnostic {
            return syn::Error::new_spanned(v, message).into_compile_error().into();
        }
    }

""" + marker)
    source = replace_once(source, "fn get_enum_mode(attrs: &[syn::Attribute]) -> EnumMode {", "fn get_enum_mode(attrs: &[syn::Attribute]) -> syn::Result<EnumMode> {")
    source = replace_once(source, "None => return EnumMode::String,", "None => return Ok(EnumMode::String),")
    source = replace_once(source, '_ => abort!(meta.path, "unknown type in #[variant_enum] attribute"),', '_ => return Err(syn::Error::new_spanned(meta.path, "unknown type in #[variant_enum] attribute")),')
    source = replace_once(source, "    })\n    .unwrap();\n    match mode {", "    })?;\n    Ok(match mode {")
    start = source.index("            let repr = get_repr(attrs).unwrap_or_else(|| {")
    end = source.index("            EnumMode::Repr(repr)", start)
    source = replace_once(source, source[start:end], '''            let repr = get_repr(attrs).ok_or_else(|| syn::Error::new_spanned(
                repr_attr,
                "Must have #[repr] attribute with one of i8, i16, i32, i64, u8, u16, u32, u64",
            ))?;
''')
    source = replace_once(source, "        e => e,\n    }\n}\n\nfn get_repr", "        e => e,\n    })\n}\n\nfn get_repr")
    return source


def edit_gtk(source: str) -> str:
    source = replace_once(source, "use proc_macro_error2::{abort, abort_call_site};\n", "")
    source = replace_once(source, "fn gen_template_child_bindings(fields: &syn::Fields) -> TokenStream {", "fn gen_template_child_bindings(fields: &syn::Fields) -> syn::Result<TokenStream> {")
    source = replace_once(source, '''let attributed_fields = match parse_fields(fields) {
        Ok(fields) => fields,
        Err(err) => abort!(err.span(), err.to_string()),
    };''', "let attributed_fields = parse_fields(fields)?;")
    source = replace_once(source, "    quote! {\n        #(#recurse)*\n    }", "    Ok(quote! {\n        #(#recurse)*\n    })")
    source = replace_once(source, '''Err(e) => abort_call_site!(
            "{}: derive(CompositeTemplate) requires #[template(...)] to specify 'file', 'resource', or 'string'",
            e
        ),''', '''Err(e) => return syn::Error::new(
            proc_macro2::Span::call_site(),
            format!("{}: derive(CompositeTemplate) requires #[template(...)] to specify 'file', 'resource', or 'string'", e),
        ).into_compile_error(),''')
    source = replace_once(source, '_ => abort_call_site!("derive(CompositeTemplate) only supports structs"),', '_ => return syn::Error::new(proc_macro2::Span::call_site(), "derive(CompositeTemplate) only supports structs").into_compile_error(),')
    source = replace_once(source, "let template_children = gen_template_child_bindings(fields);", """let template_children = match gen_template_child_bindings(fields) {
        Ok(children) => children,
        Err(error) => return error.into_compile_error(),
    };""")
    return source


def edit_macro_diagnostics(vendor: Path) -> None:
    glib = vendor / "glib-macros-0.18.5"
    gtk = vendor / "gtk3-macros-0.18.2"
    for crate in (glib, gtk):
        remove_dependency(crate)
    for name, count in {
        "boxed_derive.rs": 1, "derived_properties_attribute.rs": 1,
        "enum_derive.rs": 2, "error_domain_derive.rs": 2, "flags_attribute.rs": 1,
        "object_interface_attribute.rs": 1, "object_subclass_attribute.rs": 1,
        "shared_boxed_derive.rs": 2,
    }.items():
        edit(glib / "src" / name, lambda source: callsite_errors(source, count))
    edit(glib / "src/lib.rs", lambda source: callsite_errors(remove_attributes(source), 3, entrypoint=True))
    edit(glib / "src/closure.rs", edit_closure)
    edit(glib / "src/variant_derive.rs", edit_variant)
    edit(gtk / "src/lib.rs", remove_attributes)
    edit(gtk / "src/composite_template_derive.rs", edit_gtk)
    for crate in (glib, gtk):
        for path in (crate / "src").rglob("*.rs"):
            if re.search(r"\b(?:proc_macro_error2?|abort_call_site)\b|\babort!", path.read_text(encoding="utf-8")):
                raise ValueError(f"Remaining retired macro invocation: {path}")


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
        "version": "=6.9.0", "default-features": False, "features": features
    }
    source, count = re.subn(
        r'(?m)^(\[target\.[^\n]+\.dependencies\.zbus\]\n)version = "5\.9"$',
        lambda m: m[1] + 'version = "=6.9.0"\ndefault-features = false\nfeatures = '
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
    forbidden = {p["name"] for p in packages} & {"chrono", "proc-macro-error", "proc-macro-error-attr", "proc-macro-error2", "proc-macro-error-attr2", "zbus_names", "zvariant", "zvariant_derive", "zvariant_utils"}
    # Registry identities of the two security-audit remediation targets.
    for name, version, checksum in (
        ("zbus", "6.9.0", "e4adc72f1c326825fe21d3f56b348c70f0c300910f33154204b9b661f0803142"),
        ("field-offset", "0.3.8", "ad8997c5852f91b33ca373ba3682ce7bb3f17e42f92b801a138cd9ecec0b596c"),
    ):
        matches = [p for p in packages if p["name"] == name]
        if len(matches) != 1 or (
            matches[0].get("version"), matches[0].get("source"), matches[0].get("checksum")
        ) != (version, "registry+https://github.com/rust-lang/crates.io-index", checksum):
            raise ValueError(f"Unexpected security remediation lock identity: {name}")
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
        edit_macro_diagnostics(prepared)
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
