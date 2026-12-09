# Snapvere by Brendigo — reviewed native source backports

The four path patches are build-time source materializations, not executable downloads performed by the installed application. Prepare them from the repository root with Python 3.12+:

```sh
python3 tools/prepare_rustsec_backports.py .
```

On Windows use `python`. The npm Tauri entry point runs the same materializer automatically. For direct Cargo commands, prepare the sources first. The exact upstream registry archives and SHA-256 values are defined in `tools/prepare_rustsec_backports.py`; a mismatch fails closed. Generated files retain the upstream license files and are not first-party source. Do not edit the generated files or replace the pinned versions without review.

| Source | Change |
| --- | --- |
| GLib 0.18.5 | Exact upstream [#1343](https://github.com/gtk-rs/gtk-rs-core/pull/1343) pointer mutability fix for RUSTSEC-2024-0429; not an upstream-supported release. |
| serde_with 3.24.0 | Move weak Chrono flags out of default std/alloc graph; only explicit Chrono integration activates them. Snapvere uses std, not the optional Chrono integration. |
| glib-macros 0.18.5 and gtk3-macros 0.18.2 | Migrate imports and manifests to maintained proc-macro-error2 2.0.1. |

The production lock is the resolver output of the successful isolated CI artifact 16337903617 (SHA-256 19c5480e2d82128e1091a3bae72588196f2d454d41bef44f178d43388cfc7c16). The original upstream licenses are preserved. A source build requires network access to reconstruct or reverify sources; offline installed application operation is unchanged. The SBOM lists these patched components with original archive provenance, not a false claim that the patched source has the original archive checksum. CI must pass on the final production graph. The advisory database may treat path packages differently; actual backport code and regression evidence remain mandatory. Zbus migration and third-party distribution license review remain open.


## Zbus 6 native activation reconciliation — 2026-12-09

At `94dff035973616bea98a4b8a7d5b84e4f24a68ee`, [Zbus 6 candidate CI](https://github.com/bren-wp/Snapvere/actions/runs/48416808585/job/148707043334) compiled the candidate, passed 313 library tests (2 ignored) and the real D-Bus FileManager/portal regression. The hidden secondary launch completed, but the normal secondary launch failed with NoReply and the primary aborted. The callback previously invoked window operations directly on the plugin callback thread; it now dispatches foreground activation onto Tauri's main event thread, preserves silent background launches, and logs activation results. The native test now requires event-loop readiness, successful callback completion, unchanged D-Bus owner, primary survival and absence of startup failure in each secondary log; it prints primary/secondary diagnostics on failure. The Zbus workflow also triggers for changes to this callback. This is a targeted correction of the thread/lifecycle boundary, not a proven crash root cause: the prior test discarded the primary crash log. Exact-head native validation is required before promotion. The [production audit](https://github.com/bren-wp/Snapvere/actions/runs/48416808207/job/148714450293) reports four warnings (proc-macro-error2 RUSTSEC-2026-0173, zbus_names, zvariant, zvariant_derive); no warning is suppressed and strict publication remains blocked.
