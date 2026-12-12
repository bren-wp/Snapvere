# Snapvere — current release, feature and acceptance register

**Documentation snapshot:** 2026-12-11, [PR #92](https://github.com/bren-wp/Snapvere/pull/92), based on published merge revision `f2066712053b25b20aaa4ed76c48ada50f3573a8` and GIF correction `fecaebb6ad8024d7442066523a9f26ec29229d86`. The historical evidence below retains its individual revision scope.

## Release identity

- Published: [v1.0.16](https://github.com/bren-wp/Snapvere/releases/tag/v1.0.16), 2026-12-10 01:42 UTC; release source `f2066712053b25b20aaa4ed76c48ada50f3573a8`.
- Active stabilization: PR #92, unpublished v1.0.17 candidate. All six desktop version declarations are synchronized; the v1.0.16 tag remains unchanged. Exact-head CI and release acceptance remain pending.
- Windows x64 and Linux x86_64 only. Stable distribution channel is not proof of device coverage or executable signing.
- Nine published assets: Snapvere-Portable.exe, Snapvere-Setup.exe, Snapvere-Setup.msi, Snapvere-Update.exe, Snapvere-Linux-amd64.deb, Snapvere-Linux-x86_64.AppImage, Snapvere-SBOM.cdx.json, SHA256SUMS.txt, Snapvere-update-stable.json.
- Repository Tauri/Rust packages are distinct from the separate WinUI/.NET website edition. Use the repository-specific download route. All executables/installers are unsigned; optional catalog signatures are separate. Never infer publisher identity from SHA-256 alone.

## Current candidate changes — PR #92

All nine workflows completed successfully at `90f5cc797471ce69d72d93e8baf16b8619f8c0cf`, including all six jobs of [Unified CI 48910381203](https://github.com/bren-wp/Snapvere/actions/runs/48910381203). For staged Windows updates, the wrapper now suppresses the child installer restart, publishes its transaction-bound receipt first and starts only the revalidated installed executable afterward. Missing intent, receipt failure or changed installation path prevents the corresponding unsafe operation. Manual restart behavior remains separate. Native receipt collision regression added; new CI and physical restart/rollback acceptance remain pending.

All nine workflows completed successfully at `c33f7941d6553c1fe5d0da4227f2cba4374874be`, including all six jobs of [Unified CI 48907791847](https://github.com/bren-wp/Snapvere/actions/runs/48907791847). New Linux distribution classification rejects unowned system binaries, incomplete AppImage runtime paths and unsupported installations before native release checks. Installed DEB update eligibility uses the same conservative classifier. No automatic Linux installation, restart or rollback is authorized by this change. New regression execution and physical DEB/AppImage acceptance remain pending.

At `a4e5196a393e30965b4beebefaca8481f905553a`, eight of nine workflows completed successfully; Unified CI [48905660051](https://github.com/bren-wp/Snapvere/actions/runs/48905660051) had five successful jobs, with Linux QA packaging still running at inspection. Windows Rust library tests reported 343 passed, zero failed, three ignored; the Windows build without MSI passed. The new web packaging guard validates actual provenance bytes and every covered artifact against published release metadata before any domain archive is produced. This is unsigned evidence, not publisher authentication. New regression execution and full release acceptance remain pending.

All seven predecessor workflows passed at `54947f4cfa88e30fb670baae2af9b7abb6555425`, including [Unified CI](https://github.com/bren-wp/Snapvere/actions/runs/48895197285). Current marketing deployment replaces MSI with the existing portable EXE and substitutes verified current package hashes into the PHP gate. No production deployment or new release is claimed. Native/build MSI retirement was subsequently implemented in [e5c8928](https://github.com/bren-wp/Snapvere/commit/e5c892859051885e2ce34200e96aadb3fa8310d0): Windows targets NSIS only, the release inventory excludes MSI starting at v1.0.17, and the ninth asset is an unsigned build record containing source SHA, workflow run identity and exact artifact digests. Historical release inventory is preserved. New native and web regressions are not yet executed; complete four-distribution automatic update, legacy-client compatibility, physical acceptance, exact-head CI and live deployment remain release blockers.

All seven PR workflows passed at `2eedb84280feb3a2b391383a9e167365ae6a8fc2`, including [Unified CI](https://github.com/bren-wp/Snapvere/actions/runs/48892496289). The Windows Rust library suite reported 342 passed, zero failed, three ignored; the Linux native and frontend/brand jobs succeeded. This is predecessor evidence, not certification of subsequent changes or physical acceptance.

Active-window screenshot capture now rechecks focus using the freshly enumerated native window after pixel acquisition. Explicit selected-window captures do not require focus; identity and dimensions remain mandatory for both routes. A deterministic regression covers focus loss and target replacement. Real Windows/X11 focus transitions and exact-head native tests remain pending.

Native screenshot admission now validates individual monitor geometry and applies the existing 256 MiB RGBA composition budget before invoking the platform capture backend; 8K geometry remains within the limit. The frozen PNG path also rejects zero-sized images. Regression tests are present but native execution and physical acceptance are pending. The owner-directed MSI retirement applies to new releases only: NSIS, portable, DEB and AppImage remain mandatory, minimum nine verified assets, and historical MSI packages and existing installation data must be preserved. Build, catalog, website and updater migration remediation is still outstanding. The published v1.0.16 inventory above remains historical fact.

## Product contract

Snapvere by Brendigo; dark-only desktop, English primary, one free local edition including Capture Studio. Permanent zero account registration, zero sign-in and zero Cloud storage. No mandatory network, subscription, telemetry or automatic upload. Explicit online sharing and update checks are optional. Preserve original media, existing data, reference images and licensing rights. No dependency bots.

## Capabilities and remaining acceptance

| Domain | Source/evidence scope | Outstanding acceptance |
|---|---|---|
| Screenshot | Region/full screen, monitor selection, overlay, window-capture and scrolling code paths | Real mixed-DPI multi-monitor, protected surfaces, window selection and scrolling parity |
| Recording | Native recorder, HUD controls, frame diagnostics, masks, audio configuration and recording profiles | Real Windows/Linux MP4/GIF, long sessions, disk-full, pause/resume/cancel, audio, cursor zoom and actual FPS; Linux experimental routes remain gated |
| Image editing | Annotation geometry, layers, history, editor project and export code | Non-destructive persistence, privacy masks/redaction, undo/redo, all controls and native save/reopen |
| Video editing | Viewer, timeline helpers and scoped GIF segment export evidence | Complete native multi-clip timeline, trim/split/merge/crop/resize/speed/audio, verified rendering and recovery |
| Media manager | SQLite/gallery, search, tags, collections, paging, thumbnails and media journals | All options against actual files, large libraries, stale-source rejection and crash/power-loss testing |
| OCR | Local indexing/privacy/model-dependent source paths | Native Windows/Linux language/model and offline acceptance |
| Profiles/settings | Named profile and preference paths; native shortcut and startup modules | Transactional persistence, rollback, defaults, DPI-aware lifecycle and recovery |
| Local backup | Native backup stream/manifest and recovery-lock modules, isolated reference evidence | Complete snapshot authority, scheduler, transactional restore, data preservation and independent recovery QA |
| Sharing | Explicit clipboard/export and scoped direct online share paths | Service/browser/native interoperability, consent and expiry; no account or Cloud storage |
| Updates | Independent native Windows NSIS admission; Linux read-only checks; separate optional signed catalog | NSIS/portable/DEB/AppImage transaction journals, installer receipt, health acknowledgement, restart and rollback; retire new MSI packaging while preserving legacy installation safety |
| Localization | 12 active locales in current source | Complete all 24, including native dialogs/tray, proofreading and responsive layout |
| Branding | 11 immutable owner reference images; sign-in reference archival | Genuine current native English captures, integrated settings review and applicable 1:1 comparisons |
| Security/quality | RustSec, npm, IPC, reachability and clone gates | Exact-head zero findings, full backdoor/dead-code/semantic-clone review and native regression acceptance |

Source names alone do not prove complete functional availability. Consult [functional option matrix](FUNCTIONAL-OPTION-MATRIX.md), [roadmap](../ROADMAP.md), [user guide](USER-GUIDE.md) and [production acceptance](PRODUCTION-ACCEPTANCE.md) for detailed evidence.

## Security and CI

Prior scanner audit [failed with seven vulnerabilities and ten allowed unsound warnings](https://github.com/bren-wp/Snapvere/actions/runs/48401821383/job/148653311683). Pinned compatible replacements target Serde, pin-project-lite, quinn-proto, quinn-udp, serde_json, form_urlencoded, url and rustix. Current clock source uses Jiff; transitive chrono remains in the desktop lock. GLib 0.18.5, proc-macro-error 1.0.4, zbus 5.19.0 and associated zvariant generation remain in the lock alongside zbus 6.3.0. Scanner heapless 0.8 is constrained by faster-hex. Review actual current audit results before closing any advisory. The release workflow denies RustSec warnings; no advisory suppression is acceptable.

**Next release gate: BLOCKED.** Exact-head unified CI, post-merge CI, physical Windows/Linux acceptance, all 30 phases, 24 localizations, original branding, full functional/security review and nine independently verified distribution assets remain mandatory. See [PR #92 checks](https://github.com/bren-wp/Snapvere/pull/92/checks).


## CI lock reconciliation — 2026-12-09

CI run [48405739056](https://github.com/bren-wp/Snapvere/actions/runs/48405739056) at `0680bed732bdebdd4b501d7b6176a38e42a2e3c5` failed the source-header gate and Windows/Linux locked Rust tests. The scanner script now carries the required Snapvere by Brendigo header. Cargo 1.100.0 resolved the existing lock in an isolated manifest-only workspace using `cargo update --workspace`: zero package upgrades, exactly two obsolete Chrono dependency edges (`js-sys`, `wasm-bindgen`) removed following the direct Jiff migration. Offline locked metadata could not finish because `aead 0.5.2` was not cached; full native CI is still required. The RustSec job completed under the PR policy with nine Heapless 0.8.0 unsound warnings in the scanner and six warnings in application dependencies. Strict publication remains blocked until all findings are remediated.


## Scanner dependency migration — 2026-12-09

The pinned upstream RustSec development revision `d180e667cab425eab8e252d3b203b822dac964c7` (cargo-audit 0.24.0, not a released version) uses gix 0.91.0 and faster-hex 2.1.0. Its full workspace lock has no heapless package; the installer verifies the immutable upstream commit and tree, updates only the three withdrawn Serde entries, checks locked dependency identities, and builds using a separate pinned CI toolchain. The upstream commit is unsigned; the pinned source identity is not a signature verification. Strict release audit remains mandatory. Scanner and application exact-head CI must confirm this candidate; no zero-findings claim is made.


## Isolated backport candidate

The heapless-free scanner and authentication lock were audited successfully in [Linux CI](https://github.com/bren-wp/Snapvere/actions/runs/48408765171/job/148678254895), without RustSec warnings. The desktop graph is not yet accepted. A separate disposable checkout now evaluates checksum-pinned registry sources: GLib's exact upstream #1343 fix, serde_with's weak Chrono feature references and proc-macro-error2 migration for the GTK macros. Resolver checks require actual dependency removal and confirm the patched source identities. Linux tests are required before promotion; the production manifest and lock remain unchanged. The candidate is not an upstream release or a zero-findings claim. Zbus migration remains open.


## Isolated backport CI reconciliation — 2026-12-09

At `cae656f6a6a5ff4d1e7e11ecaa7682eceda2ca17`, [frontend CI](https://github.com/bren-wp/Snapvere/actions/runs/48410302564/job/148688089409) rejected the isolated backport workflow's broad Cargo update command under the existing no-dependency-updater policy. The candidate now uses normal Cargo metadata resolution only in a detached disposable worktree, then requires locked metadata, the same removal/source-identity assertions and native tests; an always-run check verifies the primary checkout has no tracked changes. Read-only permissions, no persisted checkout credentials, no scheduled updates, and the original dependency-policy guard remain intact. [Previous isolated Linux candidate](https://github.com/bren-wp/Snapvere/actions/runs/48410302584/job/148683731354) passed 313 library tests (2 ignored) and the dedicated GLib iterator regression; it removed Chrono and the old macro dependencies only in the candidate. [RustSec CI](https://github.com/bren-wp/Snapvere/actions/runs/48410302564/job/148688089494) confirmed the heapless-free scanner and native authentication lock without warnings; the production desktop graph still reports six advisory warnings. Re-run the revised candidate and exact-head native CI before promotion. No strict release acceptance or v1.0.16 publication is claimed.


## Production source backport integration — 2026-12-09

All seven workflows passed on `51a0c9b66cb646325f4d626ffd10e03fb1b0ed0d`. The isolated [Linux backport CI](https://github.com/bren-wp/Snapvere/actions/runs/48412894268/job/148692992337) passed locked resolver verification, library tests and the affected GLib iterator regression. Artifact 16337903617 contains the resolved 627-package lock (SHA-256 `19c5480e2d82128e1091a3bae72588196f2d454d41bef44f178d43388cfc7c16`); the committed production lock is byte-identical to it. Production build manifests now use the four explicit local patches. Before a native source build, run `python3 tools/prepare_rustsec_backports.py .` (Windows: `python tools/prepare_rustsec_backports.py .`), or use the existing npm Tauri entry point which invokes the materializer. Python 3.12+ and registry access are build prerequisites. Generated sources retain upstream licenses and are compared byte-for-byte to a fresh checksum-verified reconstruction; source preparation is never part of the installed app runtime. The production provenance guard and SBOM explicitly identify the four backports rather than dropping path dependencies from the inventory. No advisory is suppressed. GLib remains a maintained-by-Snapvere backport of unsupported upstream 0.18.5, not a new upstream version. Exact-head Windows/Linux tests, the optimized iterator regression, Zbus 6 migration, release and third-party distribution license review remain open.


## Isolated Zbus 6 migration candidate

The production source backport integration is under exact-head CI. The remaining zbus 5 references are the Tauri Single Instance 2.5.5 and Opener 2.7.3 plugins. The candidate materializes their checksum-pinned registry releases, applies the reviewed Linux Single Instance code from upstream [PR #3759](https://github.com/tauri-apps/plugins-workspace/pull/3759) at `f88a7fdae2e6467803a5ac7fd5cc58f066b4eb58` (original/replacement Git blob identities checked), and migrates Opener to Zbus 6's async D-Bus API. The portal fallback uses the actual OpenDirectory file descriptor and variant dictionary contract. Isolated tests require removal of Zbus 5, zbus_names and zvariant crates, real FileManager1 and portal D-Bus calls, and launch forwarding by actual primary/secondary Snapvere binaries. The third-party source retains upstream copyright and licenses. Upstream notes that unixexec session-bus addresses are no longer supported; that is an open compatibility issue, not an accepted production regression. The production plugin dependencies and lock are unchanged until this candidate passes. No stable publication is claimed.


## Zbus 6 native activation reconciliation — 2026-12-09

At `94dff035973616bea98a4b8a7d5b84e4f24a68ee`, [Zbus 6 candidate CI](https://github.com/bren-wp/Snapvere/actions/runs/48416808585/job/148707043334) compiled the candidate, passed 313 library tests (2 ignored) and the real D-Bus FileManager/portal regression. The hidden secondary launch completed, but the normal secondary launch failed with NoReply and the primary aborted. The callback previously invoked window operations directly on the plugin callback thread; it now dispatches foreground activation onto Tauri's main event thread, preserves silent background launches, and logs activation results. The native test now requires event-loop readiness, successful callback completion, unchanged D-Bus owner, primary survival and absence of startup failure in each secondary log; it prints primary/secondary diagnostics on failure. The Zbus workflow also triggers for changes to this callback. This is a targeted correction of the thread/lifecycle boundary, not a proven crash root cause: the prior test discarded the primary crash log. Exact-head native validation is required before promotion. The [production audit](https://github.com/bren-wp/Snapvere/actions/runs/48416808207/job/148714450293) reports four warnings (proc-macro-error2 RUSTSEC-2026-0173, zbus_names, zvariant, zvariant_derive); no warning is suppressed and strict publication remains blocked.


## Linux recording-overlay lifecycle reconciliation — 2026-12-09

At `8802e010f224b7a1a77ac1274b590ef60e9b94d5`, [Zbus native lifecycle CI](https://github.com/bren-wp/Snapvere/actions/runs/48420842871/job/148721374122) passed 313 library tests (2 ignored) and the real D-Bus FileManager/portal regression, then the primary panicked on the GTK main thread immediately after event-loop readiness. The captured backtrace identifies Tao 0.37.3 `event_loop.rs:459`, where `WindowRequest::CursorIgnoreEvents(true)` unconditionally unwraps `window.window()`. Snapvere pre-creates hidden recording drawing/frame windows, so the GDK surface may not yet exist. Use the existing Linux GTK dependency's widget-level input shape API on the main thread: GTK stores an empty Cairo region even before realization and reapplies it upon realization; `None` restores input. The recording setup, presentation, drawing toggle and terminal cleanup all use this helper; non-Linux behavior remains on Tauri's native API. No upstream dependency change or advisory suppression. The real-binary lifecycle test requires successful recording overlay preparation and foreground activation, and now runs on the production graph as well as the isolated Zbus candidate. The existing main quality CI passed before this correction; exact-head native runtime results are still required. Zbus migration and strict zero-advisory release remain blocked.


## GTK overlay formatting reconciliation — 2026-12-09

At `17375131acd4a346f602a3f6c416910758b80a74`, both [Windows](https://github.com/bren-wp/Snapvere/actions/runs/48423752987/job/148731698084) and [Linux](https://github.com/bren-wp/Snapvere/actions/runs/48423752987/job/148731698478) quality jobs stopped at `cargo fmt -- --check`, before compilation. Their identical formatter output required wrapping the overlay helper signatures and import list. Applied the exact reported diff; no functional code, dependency graph, CI gates or GTK input-shape behavior changed. The actual production and isolated candidate startup/lifecycle acceptance still requires successful exact-head native execution. Strict zero-advisory publication remains blocked.


## Production Zbus 6 integration

All eight workflows passed at `3a95335eb7720ec8bb26b3ce7d639f2e9437f210`. [Zbus CI](https://github.com/bren-wp/Snapvere/actions/runs/48425126834/job/148736555787) passed 313 library tests (2 ignored), FileManager1/portal FD regression, and actual primary/secondary process activation. Artifact 16346140537 (archive SHA-256 56a56e995dfbca3259223e9aee0f79683498c0e6c9a0cbce3b83f96516507533) supplied the exact 601-package resolver lock (SHA-256 b9a3915705d3296091dabefd117fac5d2598799d41c31f9702d79bab7f89ccac). Both Tauri plugins are now materialized by the production source preparation tool; no broad update, advisory exception, or registry version spoofing. Existing licenses remain intact. CI verifies the same D-Bus contract against the locked production graph. The unixexec session-bus compatibility limitation and final distribution license review remain open; the previous macro replacement proc-macro-error2 is still unmaintained. Full exact-head CI and strict audit remain required.


## Direct syn diagnostics candidate

The remaining macro dependency proc-macro-error2 2.0.1 is unmaintained (RUSTSEC-2026-0173). Instead of adding another compatibility fork, the detached candidate converts GLib and GTK macro failures to existing syn::Error diagnostics, ordinary Result propagation and combined spans for multiple captures. Resolver checks require removal of both old macro families, and native valid-input and deliberately invalid-input compilation tests are mandatory. The production graph remains unchanged until verified. No audit suppression is used.


## Native capture source and screenshot regression

The recording fallback previously re-read geometry through its retained Xcap monitor object. The existing Source adapter now resolves the selected monitor identity before DXGI initialization and on either side of each Xcap grab. This fails closed on disappearance or changed geometry instead of accepting pixels using cached coordinates. Re-enumeration adds work to the fallback path; performance and physical hotplug/DPI acceptance remain open. The dedicated X11 CI test now captures real root pixels, crops them, writes PNG/JPEG/WebP files and independently decodes and checks their dimensions, codecs and color values. Empty images are rejected before invoking any encoder, and empty WebP output is rejected. Physical Windows/Linux multi-monitor, cursor and long-duration acceptance are not inferred from Xvfb. Linux experimental media remains gated.


## Native screenshot IPC finalization

The unannotated native finish_region_capture IPC route now requires a visible, revealed, current screenshot session and acquires a token-scoped native exclusive claim before copying or saving pixels. Concurrent and replayed requests fail; failed operations release the claim for retry; successful ones consume the frame. The already-registered image is not duplicated if editor opening fails. Hotkey cancellation and cancel_capture refuse while the claim is active. Tests cover pre-reveal, wrong token, recording-mode token, retry, replay, and stale claim isolation. Annotated frontend export and the broader IPC surface remain separate audit tasks; this is not a full IPC security certification.


## Native capture formatting reconciliation — 2026-12-10

At `ea4b94caf2e65e6a4e31051cf72ead4f1583edcf`, [Windows](https://github.com/bren-wp/Snapvere/actions/runs/48431891285/job/148760860580) and [Linux](https://github.com/bren-wp/Snapvere/actions/runs/48431891285/job/148760860651) stopped before compilation at `cargo fmt -- --check`: both reported the same single `Xcap` enum variant formatting diff. Applied the exact runner-reported correction without changing capture source identity checks, screenshot finalization, dependencies or CI gates. [RustSec audit](https://github.com/bren-wp/Snapvere/actions/runs/48431891285/job/148760860427) reports one remaining desktop advisory warning, proc-macro-error2 RUSTSEC-2026-0173. The scanner and native authentication graphs reported no warnings. Exact-head native tests, direct syn diagnostic migration and strict zero-advisory release verification remain required.


## Production direct Syn diagnostic integration

The [native macro candidate](https://github.com/bren-wp/Snapvere/actions/runs/48428512862/job/148748499340) passed 313 library tests (2 ignored), the GLib regression and expected compile-fail diagnostics for invalid GLib Enum/GTK CompositeTemplate inputs without macro panics. Artifact 16344948959 (archive SHA-256 289e80ee4e51c89d0fd47050bc34c335ed1cad799f15d634e3766a773848c757) contains the 599-package lock, SHA-256 edac6787c3ad8110a11ace03632b925de0acc93b74b101b2cd973aba21a9ab06; the production lock is byte-identical. The previously tested Syn transformations now run as part of the verified build-time source materializer, before Cargo resolves anything; neither proc-macro-error family remains in the production graph. The standalone candidate materializer is removed; compile-fail and GLib acceptance remain. Pull-request RustSec scans now deny all warnings including scanner dependencies, matching release gates. No advisory is suppressed. Final exact-head CI, physical hardware tests, unixexec compatibility and distribution license review remain open.


## GIF output metadata and durable finalization

The GIF encoder may scale the source to 480/720/960 pixels wide. The recorder now passes the actual encoded dimensions to the finalized recording journal and gallery rather than the unscaled capture rectangle. Exact input length and open-encoder state are required; the GIF writer flushes and syncs its own original file handle before the existing worker persistence checks. Added tests decode actual scaled GIF pixels and metadata, reject under/oversized frames and writes after close, and verify that a 700-second logical static GIF splits its centisecond delay without losing playback duration. This is a deterministic encoder timing regression, not a 700-second physical capture or a power-loss test. Linux MP4 production enablement, automatic scroll driving and physical Windows/Linux acceptance remain gated.


## GIF finalization formatting reconciliation — 2026-12-10

At `07a2ab42fc4b4a639f3fb97d0328762121bd77a4`, the [Windows quality job](https://github.com/bren-wp/Snapvere/actions/runs/48434604552/job/148770857375) stopped before compilation at the non-mutating Rustfmt gate. Its single reported diff compacted the GIF writer's `sync_all` error-mapping expression. Applied the exact formatting without changing flush, durable sync, encoded dimensions, atomic gallery migration, security dependencies or CI gates. The [previous main quality cycle](https://github.com/bren-wp/Snapvere/actions/runs/48432920209) passed on `304c7532fc52b504772d46380e4f7a8f6aa18388`; this is not evidence for the later changes. Exact-head native tests and strict RustSec verification remain required.


## Strict Clippy and RustSec reconciliation — 2026-12-10

At `1b28229167bdcada0d2e23e46b7c4bba15ea2d82`, [Windows quality CI](https://github.com/bren-wp/Snapvere/actions/runs/48435639038/job/148774180386) passed formatting, compilation, 336 library tests (0 failed, 3 ignored), three gallery snapshot tests, the delta codec test and native staging/transaction acceptance. Strict Clippy then rejected `chunks_exact(4)` in the scaled GIF decoding regression (`chunks_exact_to_as_chunks`). The regression now uses fixed-size RGBA chunks and explicitly rejects a trailing partial pixel; existing dimensions, buffer length, color and alpha assertions remain unchanged. No lint allowance, dependency change or production encoder change. The [strict RustSec job](https://github.com/bren-wp/Snapvere/actions/runs/48435639038/job/148774180266) passed without advisory warnings on the 409-crate scanner, 599-crate desktop and 39-crate native authentication locks, including `--deny warnings` for both application locks. This verifies the locked graphs at that revision, not the whole application security audit. Exact-head Windows/Linux quality, packaging and native runtime acceptance remain mandatory.


## Post-merge reconciliation and GIF timing correction — 2026-12-11

PR #91 merged on 2026-12-10. Seven push workflows succeeded at the exact merge revision, including [quality and strict RustSec checks](https://github.com/bren-wp/Snapvere/actions/runs/48439153071) and [package publication](https://github.com/bren-wp/Snapvere/actions/runs/48439153006). The GitHub release API records v1.0.16 as published, not draft or prerelease, with nine assets. Release notes explicitly retain Linux preview and physical Windows acceptance limitations. Asset listing is not independent package verification. PR #92 fixes the existing GIF encoder's cumulative rounding drift (30 FPS previously encoded 60 nominal seconds as 54 seconds). Adjacent integer centisecond boundaries distribute rounding, preserve static-frame coalescing and keep preview timestamps aligned. Decoder regression at 24/30/50 FPS is added; native Rust execution and physical recording acceptance remain pending. No new feature or dependency, no binary signing mandate, no changes to user data or visual reference bytes. All remaining production criteria are still required.

## Failed CI reconciliation — 2026-12-11

[CI #1920](https://github.com/bren-wp/Snapvere/actions/runs/48873725278) at `5d2322e45d970280b444f67a59ab17e39c5c5863` failed the duplicate v1.0.16 tag gate and the same outdated GIF preview assertion on Windows (336 passed, 1 failed, 3 ignored) and Linux (319 passed, 1 failed, 2 ignored). The actual 30 FPS timestamp for frame 100 was 33,000,000 ticks (3.3 s), versus the obsolete constant-delay expectation of 29,700,000 ticks. Native Wayland, PipeWire and RustSec jobs passed at that revision. The correction retains the encoder and adds decoded per-frame timing and end-of-stream checks at 24/30/50/60/10 requested FPS. v1.0.17 is a source candidate only. No native test or package result is claimed for the corrective commit until its CI completes.


## NSIS launcher mutual exclusion — 2026-12-11

At `ddab7fc1ea11329e2656f6fab49415787917a94b`, all seven PR workflows passed, including [Windows/Linux quality and strict RustSec](https://github.com/bren-wp/Snapvere/actions/runs/48875301462). Windows library tests: 337 passed, zero failed, three ignored; the GIF cadence regression passed. The source candidate is v1.0.17, not yet published. The existing native NSIS launcher previously allowed simultaneous mutating invocations to validate the same older installation. Manual and --apply modes now atomically claim a fixed named kernel object before validation and retain it across child execution and final result checks; a competing launcher fails closed without writing an installer receipt. Read-only --check is unchanged. The existing MSVC test executable now tests duplicate claim rejection, release/reacquire and a named-object type collision against actual Windows APIs. This is same-session launcher exclusion only, not a cross-session lock, a child-survives-parent-crash guarantee, a restart/rollback engine or protection against unrelated external installers. Native execution and exact-head CI for these changes remain pending. No new dependency or distribution support is claimed.


## Continuous Windows installer staging ownership — 2026-12-11

At `054c086f0a8e2ffe73db11e9dc597dda5eb0375d`, [Windows quality CI](https://github.com/bren-wp/Snapvere/actions/runs/48878602554/job/150313847575) reported 337 library tests passed, zero failed, three ignored; the native MSVC process inventory (7/7) and exclusive claim duplicate/reacquire/type-collision cases passed. All six quality jobs succeeded. At the time of this check, six of seven PR workflows had succeeded and the macro candidate was still running. The existing installer download previously released its pinned directory at publication and reopened the pathname only at launch. Carry the original directory handles into the ready installer, through consent and launch verification, with explicit drop ordering before temporary directory cleanup. The native regression checks directory identity, rejection of rename while ready, intact fixture bytes and cleanup after discard. Exact-head test execution remains pending. This change is not a full updater journal, cross-session lock, rollback, health acknowledgement or crash recovery guarantee. No installer identity, trust policy, dependency or user-facing option changed.


## Native event-loop startup acknowledgement — 2026-12-11

At `156276709f149fd8b40ffd6d5e60db90d0f97b79`, all seven PR workflows passed. [Windows quality](https://github.com/bren-wp/Snapvere/actions/runs/48882215059/job/150326487996) reported 338 library tests passed, zero failed, three ignored, including continuous pinned staging ownership and the MSVC exclusive-claim regression. Move the existing local NSIS reconciliation from early setup to the native Ready event after successful setup (persistent gallery and tray initialization). A separate immutable startup-ready.json record requires the exact target version, matching observation token/version and successful installer receipt. Missing, failed or mismatched evidence cannot create a startup acknowledgement; historical records are preserved. Added a reopen, no-overwrite and invalid-token regression. This is bounded startup evidence only, not a full application health test or an authenticated installer receipt; a receipt published after the one-time startup scan requires a later startup for reconciliation. No automatic replay, restart, rollback or deletion is authorized. Native execution and exact-head CI for the new change remain pending.


## Transaction-bound installer receipt — 2026-12-11

At `a6e1798b876a593b9332b72d13c92ace6df52c2c`, all seven PR workflows passed. [Windows quality](https://github.com/bren-wp/Snapvere/actions/runs/48885293458/job/150337906184) reported 339 library tests passed, zero failed, three ignored, including native startup acknowledgement. The native NSIS launcher now captures the exact handoff.json SHA-256 through a bounded, single-link, non-reparse read handle before mutation, retains the handle through receipt publication and emits schema 2 with intent_sha256. Rust verifies the original bytes and preserves schema 1 as legacy diagnostic evidence only; legacy success cannot create new readiness evidence. No historical records are deleted or rewritten. Native SHA-256 known-answer and invalid-handle tests and Rust legacy/mismatched-byte regressions are added. This binds local evidence to the exact intent, not cryptographic authentication of its writer; same-user tampering, full crash durability, late receipt reconciliation, health, restart and rollback remain open. No new user feature or third-party dependency; Windows system bcrypt is linked. Exact-head tests and packaging remain pending.
