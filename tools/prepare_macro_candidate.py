#!/usr/bin/env python3
# Snapvere by Brendigo
"""Remove both retired proc-macro-error implementations in a disposable graph.

Use syn's existing error reporting and ordinary Result propagation. The
production materializer must have run first; never edit a primary checkout.
"""
import argparse
from pathlib import Path
import re
import subprocess
import tomllib

from prepare_rustsec_backports import replace_once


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
                    "Can't use `self` as variable name. Try storing it in a temporary variable or \\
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
                "Closure with captures needs to be \\"moved\\" so please add `move` before closure"
            )''', r'''return Err(syn::Error::new_spanned(
                closure,
                "Closure with captures needs to be \\"moved\\" so please add `move` before closure",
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    root = parser.parse_args().checkout.resolve()
    if root == Path(__file__).resolve().parents[1]:
        raise ValueError("Refusing to edit primary checkout")
    head = subprocess.run(["git", "-C", str(root), "symbolic-ref", "-q", "HEAD"], capture_output=True)
    if head.returncode != 1:
        raise ValueError("Detached disposable checkout required")
    vendor = root / "vendor/rustsec-backports"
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
            if re.search(r"\b(?:proc_macro_error2?|abort_call_site|abort!)\b", path.read_text(encoding="utf-8")):
                raise ValueError(f"Remaining retired macro invocation: {path}")
    print("Both GTK macro crates now use syn errors; candidate resolver verification required.")


if __name__ == "__main__":
    main()
