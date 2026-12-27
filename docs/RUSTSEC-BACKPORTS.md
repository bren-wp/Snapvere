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


## Linux recording-overlay lifecycle reconciliation — 2026-12-09

At `8802e010f224b7a1a77ac1274b590ef60e9b94d5`, [Zbus native lifecycle CI](https://github.com/bren-wp/Snapvere/actions/runs/48420842871/job/148721374122) passed 313 library tests (2 ignored) and the real D-Bus FileManager/portal regression, then the primary panicked on the GTK main thread immediately after event-loop readiness. The captured backtrace identifies Tao 0.37.3 `event_loop.rs:459`, where `WindowRequest::CursorIgnoreEvents(true)` unconditionally unwraps `window.window()`. Snapvere pre-creates hidden recording drawing/frame windows, so the GDK surface may not yet exist. Use the existing Linux GTK dependency's widget-level input shape API on the main thread: GTK stores an empty Cairo region even before realization and reapplies it upon realization; `None` restores input. The recording setup, presentation, drawing toggle and terminal cleanup all use this helper; non-Linux behavior remains on Tauri's native API. No upstream dependency change or advisory suppression. The real-binary lifecycle test requires successful recording overlay preparation and foreground activation, and now runs on the production graph as well as the isolated Zbus candidate. The existing main quality CI passed before this correction; exact-head native runtime results are still required. Zbus migration and strict zero-advisory release remain blocked.


## GTK overlay formatting reconciliation — 2026-12-09

At `17375131acd4a346f602a3f6c416910758b80a74`, both [Windows](https://github.com/bren-wp/Snapvere/actions/runs/48423752987/job/148731698084) and [Linux](https://github.com/bren-wp/Snapvere/actions/runs/48423752987/job/148731698478) quality jobs stopped at `cargo fmt -- --check`, before compilation. Their identical formatter output required wrapping the overlay helper signatures and import list. Applied the exact reported diff; no functional code, dependency graph, CI gates or GTK input-shape behavior changed. The actual production and isolated candidate startup/lifecycle acceptance still requires successful exact-head native execution. Strict zero-advisory publication remains blocked.


## Zbus 6 production integration

The Single Instance 2.5.5 and Opener 2.7.3 registry releases are also checksum-pinned path backports. Linux activation follows upstream [PR #3759](https://github.com/tauri-apps/plugins-workspace/pull/3759); Opener uses asynchronous D-Bus with the FileManager1 and portal FD contract. Original source identities and licenses are preserved. The real Linux candidate passed [CI](https://github.com/bren-wp/Snapvere/actions/runs/48425126834). The 601-package production lock reproduces the candidate resolver output exactly. The unixexec session bus limitation remains open. proc-macro-error2 is unmaintained and must still be removed (RUSTSEC-2026-0173).


## Production direct Syn diagnostic integration

The [native macro candidate](https://github.com/bren-wp/Snapvere/actions/runs/48428512862/job/148748499340) passed 313 library tests (2 ignored), the GLib regression and expected compile-fail diagnostics for invalid GLib Enum/GTK CompositeTemplate inputs without macro panics. Artifact 16344948959 (archive SHA-256 289e80ee4e51c89d0fd47050bc34c335ed1cad799f15d634e3766a773848c757) contains the 599-package lock, SHA-256 edac6787c3ad8110a11ace03632b925de0acc93b74b101b2cd973aba21a9ab06; the production lock is byte-identical. The previously tested Syn transformations now run as part of the verified build-time source materializer, before Cargo resolves anything; neither proc-macro-error family remains in the production graph. The standalone candidate materializer is removed; compile-fail and GLib acceptance remain. Pull-request RustSec scans now deny all warnings including scanner dependencies, matching release gates. No advisory is suppressed. Final exact-head CI, physical hardware tests, unixexec compatibility and distribution license review remain open.

## 27 December 2026 — registry dependency remediation candidate

Unified CI [#2026](https://github.com/bren-wp/Snapvere/actions/runs/52172424040/job/161330419438) at `864668472bf16b96cce40b0ee87b4ba17d7eeb2b` failed the strict audit: [RUSTSEC-2026-0724](https://rustsec.org/advisories/RUSTSEC-2026-0724) affects Zbus 6.3.0, and field-offset 0.3.6 was yanked. Candidate advances to registry Zbus 6.9.0 and field-offset 0.3.8, with only required D-Bus dependency-family updates and the new Windows target support entries. Both versions are non-yanked in the crates.io index; their registry checksums are pinned. The initial static lock candidate failed locked resolution. The detached [Cargo resolver diagnostic](https://github.com/bren-wp/Snapvere/actions/runs/52173976570/job/161335451136) supplied the exact delta: add registry zoter 0.3.0 and its Zbus edge. The committed reconciliation matches the CI-generated Git blob prefix `6c4dc4c` (full local blob `6c4dc4cc5127a6308acfeaf6c443a2d4a1120442`, SHA-256 `fba8fba102cc17c28936436649570445c8a0405ce88b6492705975de4ef3dfab`). The temporary diagnostic is removed; exact-head locked Cargo resolution, strict RustSec audit and native D-Bus/Windows/Linux regression tests remain mandatory. No audit suppression, application permission, data migration, UI or user-data change.

The existing six checksum-verified backports remain; both Tauri plugin manifests and the direct Linux test dependency now select the same Zbus 6.9.0 version. The native regression workflow requires a single patched Zbus and the non-yanked field-offset release. All prior provenance and warning-denial checks remain mandatory.
