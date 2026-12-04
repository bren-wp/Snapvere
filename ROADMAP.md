# Snapvere — product roadmap and release acceptance

Baseline: v1.0.5 was published on 2026-12-03 04:28 UTC with eight assets. PR #76 merged at `6c4f34583cb3753517d8ec93746e0454ce439121`; seven post-merge workflows reported success. The next development cycle targets v1.0.6 only after acceptance. Physical device and package installation coverage remains separately tracked.

## Product contract

- Windows and Linux only; original Snapvere design, English primary, one free local edition, offline capture/editor/library. No required account, telemetry, mandatory server or automatic media upload. Optional Snapvere Cloud may add explicitly opted-in paid hosted capabilities without restricting existing local or sharing tools. Preserve existing user data and upstream license rights.
- Keep one active development PR. Never disable a test, suppress a security finding, misrepresent a placeholder as functionality, or publish a package that did not pass its exact-revision gate.
- Capture and recording use real native devices; every visible control must have a working handler, validated input, progress, failure and cancellation states where applicable. Unavailable capabilities are clearly disclosed.
- Recording must support short and long sessions, with an explicit optional timer, streaming encoders and no arbitrary product-level file-size or duration cap. Storage capacity, filesystem limits, codec limits, RAM, CPU/GPU and failure handling remain real constraints. Do not remove resource limits on untrusted decoding, IPC payloads or image allocation; use streaming/seekable readers for large media instead.

## 30 mandatory development phases

Each phase is open until its exit evidence is attached to the exact commit and verified on applicable operating systems. Existing partial implementations must be audited before new development. The evidence column is a minimum, not a claim of completion.

| Phase | Implementation scope | Acceptance evidence |
|---|---|---|
| 01 Repository & architecture | Inventory every source, window, command, dependency and public web endpoint; domain modules and ownership | Complete option-to-handler-to-test matrix; no inaccessible controls or untracked code |
| 02 Unified media asset engine | Durable IDs, real metadata, shared image/video lifecycle and SQLite migration | Restart, migration and large-library tests; preserve old assets |
| 03 Automatic registration | Every full screen, region, clipboard capture and recording registers after durable write | Actual files, database records, gallery event and restart visibility |
| 04 Transactional media storage | Sequential names, collision-safe create, journaled rename/move/duplicate | Concurrency, existing files, Unicode, multi-volume and cancellation tests |
| 05 Recovery & reconciliation | Resolve pending capture, delete, rename, duplicate and restore intents | Forced shutdown and power-loss fixtures; no silent data loss |
| 06 Professional Media Manager | Grid/list, filters, stable SQL paging, favorites, smart collections, context menu, file properties | Every action against real files; 10k+ item load and keyboard tests |
| 07 Thumbnail & preview | Native still/GIF/MP4 frames, bounded persistent cache and automatic regeneration | Windows and Linux real decoders, corrupt/missing previews, large video seek and cache eviction |
| 08 Screenshot engine | Monitor/region selection, multi-DPI, overlays, annotations and file formats | Real one/multi-monitor Windows and X11/Wayland captures; pixel and dimensions verified |
| 09 Recording engine | MP4/GIF, first-frame timeout, real errors, pause/resume/stop, long sessions, audio | Seconds, minutes, hours, >64 MiB, >4 GiB on capable filesystem, disk-full and finalization tests |
| 10 Native platform parity | Windows DXGI/alternative capture; Linux X11, PipeWire/portal and GStreamer | Actual devices on supported versions, permission cancellation and disconnected monitors |
| 11 Image editor | Crop, resize, text, drawing, blur/redaction, undo, export | Pixel comparison of saved outputs and non-destructive original preservation |
| 12 Video editor | Timeline, trim/split/crop, audio, export and cancellation | Real playable renders with A/V sync and exact intended time range |
| 13 Offline OCR | Licensed local models, selection, text copy/search | Offline multilingual corpus, accuracy and memory benchmarks |
| 14 Recording studio | Device selection, levels, presets, annotations, privacy masks, cursor zoom | Actual encoded frames, 2× zoom at edges, privacy redaction before zoom, real audio levels |
| 15 Native P2P sharing | Explicit consent, authenticated transport, cancel/retry, receiving integrity | Cross-network real transfer, no plaintext storage on server, abuse/timeout tests |
| 16 Link shortener | Consistent app and snpv.re create/manage/revoke, validation and expiry | Real HTTPS round trip, no open redirect abuse, token and rate-limit tests |
| 17 Free local edition and optional Cloud | Keep all existing local tools and sharing free; design separate hosted authentication, subscriptions, quotas and consent boundaries | Offline entitlement independence, explicit opt-in, cancellation, privacy and verified hosted acceptance; no Cloud claims before deployment |
| 18 Encrypted backup | Native authenticated streaming backup of DB, settings and media | Large-file backup, wrong key rejection, tamper detection and recovery-key export |
| 19 Transactional restore | Independent recovery catalog, atomic staging/rollback and writer coordination | Crash interruption, disk full, existing user files and authenticated restore tests |
| 20 Signed updater | Independent native trust anchor, signed catalog, staged packages, anti-rollback | Wrong signer, stale version, substitution, interrupted install/rollback; no auto-execution of untrusted artifacts |
| 21 Premium UI/UX | Original branding, all states/windows/dialogs/context menus, responsive design | Real English screenshots, reference diff and focus/contrast tests at multiple DPIs |
| 22 Settings/accessibility | Every setting persisted and effective; native hotkeys, keyboard and screen reader support | Restart, conflicting hotkeys, permission failures and actual behavior tests |
| 23 Full security audit | Threat model, IPC, TOCTOU, native FFI, SQLite, updater, sharing, dependency/SBOM | Prior findings resolved or explicitly accepted; reproducible attack/regression tests |
| 24 Dead code & clone audit | Compiler warnings, unreachable Rust/TS, unused dependencies, structural duplicates | Complete source inventory, reachability and semantic review; justified retention |
| 25 Performance | CPU/GPU/RAM/disk profiling, bounded queues, large libraries and long media | Reproducible baseline and regression thresholds; no unbounded memory growth |
| 26 Localization & marketing | Finish original locales and add at least 12 new; real localized screenshots; English marketing README | No untranslated user-facing labels/errors/tray text; native-speaker review, RTL if later added |
| 27 Web acceptance | Original design on snapvere.com, snpv.re and update.snapvere.com | Deployment integrity, CSP, HTTPS, real download and short-link flows |
| 28 Native functional acceptance | All option matrix rows tested, especially reported recording failure | Physical single and dual-monitor sessions, MP4/GIF, pause/resume/stop, saved file and preview; no false pass |
| 29 CI/CD & distribution | Exact-commit build, test, signing, packaging, architecture matrix | Platform-specific artifacts and checksums, clean install/upgrade/uninstall and portable tests |
| 30 Verified release | Publish only after gates; independently confirm tag, release assets, checksums and install | v1.0.5 or later release URL, exact commit and downloaded verified packages |

## Recording and large media acceptance

Mandatory scenarios: startup with one and multiple monitors; monitor 1/2 selection, negative coordinates, mixed DPI; region and full screen; permission denied, no first frame, device lost, disk full; MP4 and GIF; optional microphone/system audio when genuinely supported; pause, resume, stop, cancel and retry; 2× follow-cursor zoom and mask privacy. Verify output in an independent player and gallery, exact sequential filename, dimensions, duration, audio sync and poster.

Test 2 seconds, 30 seconds, 30 minutes and at least 2 hours; target multi-hour endurance with memory and disk metrics. Include >64 MiB, >2 GiB and >4 GiB MP4 files on NTFS/ext4 or another suitable filesystem. GIF is subject to practical format/encoder constraints. Large still images need bounded, scaled previews and safe decode; do not load an entire oversized source merely to display a thumbnail. Operations on large files (including duplicate, move, share, backup, checksum and preview recovery) must stream or seek and report errors/progress. FAT32 single-file limit remains a filesystem constraint. Current 64 MiB preview recovery and 16 GiB operation bounds are not claims of unlimited handling; replace them only with audited streaming equivalents. Preserve explicit existing timer preferences; fresh defaults record until manually stopped.

## Distribution and architecture matrix

The currently published baseline contains Windows x64 EXE setup/MSI/portable, Linux x86_64 DEB/AppImage, SHA256SUMS, SBOM and update catalog (eight assets). Add architecture-specific filenames and authenticated metadata before expanding.

| Target | Required packages and verification | Current release state |
|---|---|---|
| Windows 10/11 x64 (x86-64) | NSIS EXE, MSI, portable EXE; clean VM and physical hardware | Existing v1.0.5 baseline; next acceptance pending |
| Windows 10 x86 (32-bit/i686) | EXE, MSI where toolchain supports it, portable; memory bounds, 32-bit native APIs | Planned; no verified package |
| Windows 11 ARM64 | Native ARM64 EXE/MSI/portable where supported; real ARM device and codec tests | Planned; no verified package |
| Windows 7 SP1, 8, 8.1 | Separate audited legacy runtime/backend, per-OS x86/x64 installer and portable where feasible | Unsupported by current verified build |
| Windows Vista SP2 | Separate feasibility track: Win32 renderer/capture alternatives, compatible build tools, OS-specific APIs and secure offline behavior | Unsupported; no promise of full parity |
| Linux Debian/Ubuntu/Mint | DEB and portable AppImage, dependency and glibc floor | x86_64 baseline |
| Fedora/RHEL/openSUSE | RPM and portable AppImage; tested distro versions | Planned |
| Arch/Manjaro | Native package or audited PKGBUILD, portable AppImage | Planned |
| Linux ARM64 | DEB/RPM/AppImage as available; hardware and native-media parity | Planned |
| Linux x86 (i686) | Feasibility and distro-specific native dependency checks | Planned, may be limited by dependency support |
| Other Linux | Portable archive or Flatpak where feasible; verify supported distro families, glibc/musl, Wayland/X11 and portal permissions | Planned, not universal compatibility |

"x32" is interpreted as x86/32-bit; "x84" is not a standard architecture and is treated as a request to cover x86, x86-64 and ARM64, not a fictitious package. Never publish an x64 executable under an x86 or ARM64 label. AppImage is portable packaging, not a promise of zero native dependencies. No blanket "all distributions" claim without testing.

Legacy Windows risk: Microsoft WebView2 109 was the final version for Windows 7/8/8.1 and Tauri 2.12 dropped Windows 7 support. Vista is not a supported current WebView2 host. Evaluate a separate native renderer/capture path and toolchain without weakening modern security; legacy systems have ended mainstream security support. Offline use and no automatic network/update claims until independently secured. See [Microsoft support notice](https://blogs.windows.com/msedgedev/2022/12/09/microsoft-edge-and-webview2-ending-support-for-windows-7-and-windows-8-8-1/) and [Tauri 2.12 announcement](https://tauri.app/blog/tauri-2.12/).

## Localization expansion

Retain en, hr, de, es, fr, it, pt, nl, pl, cs, sk, sl. Target at least 12 additional locales: Swedish (sv), Danish (da), Norwegian Bokmål (nb), Finnish (fi), Estonian (et), Latvian (lv), Lithuanian (lt), Hungarian (hu), Romanian (ro), Bulgarian (bg), Greek (el), Ukrainian (uk). Total target: 24 locales.

Before enabling each locale, inventory core/general/editor/help/feedback/misc keys, gallery/media actions, recording setup, updater, backup/recovery, tray and native error/consent messages; translate all user-visible text, validate placeholders/plurals, language and date/number formats, layout, font rendering and persisted language preference. Keep English fallback for unexpected runtime failures, not as evidence of completed translation. Native speaker review and real screenshot evidence are required before calling a locale complete. New locales are not shipped by this roadmap.

## Release gate and audit evidence

Require successful exact-revision quality, screenshot, native update authentication, differential package, and web acceptance; baseline workflows do not certify new changes. Do not publish from a failing revision. Require actual physical capture acceptance before describing the reported issue as resolved. See [audit register](docs/AUDIT-2026-12-01-v1.0.4.md), [QA](docs/TASK-BREAKDOWN.md), [specification](docs/SPECIFICATION.md) and [source provenance](SOURCE-PROVENANCE.md). Keep a single active PR and record each finding, fix, test, commit and remaining blocker. 

## Media integrity and functional audit

See [functional matrix](docs/FUNCTIONAL-OPTION-MATRIX.md) and [current audit](docs/AUDIT-2026-12-03-media-integrity.md). Persistent SHA-256 registration is implemented in schema v4; native acceptance is pending. Legacy rows remain unattested; do not silently rebaseline them. FTS5, filesystem import, full collection and duplicate workflows, 10,000 real media fixtures and hosted Cloud implementation remain open.

### Indexed search and large-library acceptance

Schema v5 adds FTS5 name/tag search with preserved literal fallback. The native 10,000-PNG fixture tests database pagination and file metadata; mixed-media, UI responsiveness and physical-device acceptance remain separate mandatory gates. v1.0.5 manifests and root lockfile entries are synchronized; do not merge until the remaining required gates pass.

### Exact duplicate detection

The properties dialog can request an explicit native read-only SHA-256 scan. Same-size candidates are bounded, indexed and prioritized by registered fingerprint; results report incomplete scans rather than claiming absence of duplicates. Whole-library duplicate management, perceptual matching, MP4 import and native acceptance remain required.

### Filename templates and MP4 import

Schema v6 persists a validated filename template with a required monotonic `{seq}` and optional UTC `{date}`; the default remains `Snapvere_{seq}`. Existing names remain untouched. Windows MP4 import uses real Media Foundation frame decoding and preserves original bytes up to the existing 64 MiB decoder limit. Linux MP4, streaming large-file import, full native acceptance and other unfinished phases are not waived.

The third persisted Details layout displays real metadata and existing media actions. Independent local SQL acceptance over 10,000 physical PNG files completed in 3.114 seconds; see the audit for scope and limits. Mixed-media and native UI acceptance are still required.

Visual comparison is now available for bounded PNG/JPEG/WebP first-frame candidates with explicit approximate-result and incomplete-scan notices. Full-library visual indexing, threshold evaluation, video similarity and all native acceptance gates remain open.

### Persistent smart collections

Schema v7 migrates existing smart-filter definitions to SQLite, preserving legacy storage and preventing replay after deletion. Native writes are restricted to Home and await committed results. User-defined manual membership collections, native visual verification and the remaining acceptance gates are still required.

Batch metadata actions now support atomic add/remove tag and favorite changes for the existing 100-ID selection limit. Group filesystem operations, manual membership collections, native acceptance and other required phases remain open.

Schema v8 adds manual user collections with stable UUID membership, atomic selection changes, full-library filter/pagination, and preservation of dormant membership when a media ID is temporarily absent. All remaining native acceptance, visual testing, cloud, streaming, localization and release gates still apply.

Exact and visual comparison now supports successive bounded candidate batches rather than only the first 32 records. Continuation rejects changed gallery revision/reference bytes, and per-batch results remain explicitly scoped. Persistent visual indexing and native acceptance remain open.

Schema v9 adds a persistent derived visual fingerprint cache that is reused only after current source SHA-256 verification. Single and batch duplication share the same streaming journal implementation. Batch results are per-file, not an atomic filesystem transaction; cancellation and remaining acceptance are still required.

Batch move now uses a single native folder picker, same-volume relocation journals and per-file reporting; picker cancellation preserves the selection. Cross-volume move, batch deletion, active cancellation and native QA remain open.

Batch removal now requires native consent for the exact selection and uses the existing per-file deletion journal. Batch duplication, move and removal support ticket-scoped cooperative stop at file transaction boundaries; completed operations are not rolled back. Cross-volume moves and mid-file cancellation still require dedicated acceptance.

Schema v10 introduces an explicit full-library indexing pass with separate observed SHA-256 data and verified visual-cache population. Bounded pages expose failures and stop at page boundaries; indexing does not attest legacy content. Native mixed-media acceptance, indexed candidate optimization and large-file work remain open.

Native drag-in now reuses the bounded media import journal; native drag-out offers copy-only registered gallery files through Windows Shell and GTK. Physical desktop drag acceptance, Linux Wayland behavior, large media and cross-volume recovery remain open.

Schema v11 introduces journaled cross-volume relocation with retained source recovery copies and a shared 64 KiB digest-verifying copy primitive. Retention management, interruption recovery tests, native acceptance and disk-space reclamation remain open.

Large-media MP4 playback now uses an expiring registered-ID native range capability and bounded 2 MiB responses; verify actual multi-GiB seeking and native playback before release.

Optional Cloud now has a separately configured PHP storage API and browser dashboard, with operator-issued account tokens, quota and private storage. Real deployment, payment/registration, account recovery, desktop synchronization and security acceptance remain required.

Post-v1.0.5: recover a completely written cross-volume staging file after restart only when the original and staged digest are verified, preserving partial or ambiguous artifacts. Cloud downloads reject same-size corrupted content before sending a success response. New exact-revision CI and physical acceptance remain required.

### Cloud operator administration

Opt-in /cloud/admin.php operator panel provides authenticated inventory, paging, manual entitlements and non-destructive suspension. Exact-revision HTTP tests and deployment acceptance pending. Named administrators, roles/MFA, customer identity lifecycle, durable audit, billing management, backups, observability and persistent two-way synchronization remain mandatory; local use is unaffected.

Named operators now separate viewer, support, billing and administrator privileges. Web-issued invitation accounts start with inactive upload entitlement until paid or explicitly authorized. CLI/web entitlement changes share one policy and record the most recent 20 events in the atomic access state. MFA, full identity lifecycle, immutable audit and production deployment remain open.

Opt-in customer recovery uses an independently saved random recovery code and account ID. Recovery replaces the active bearer and recovery code together, preserves existing entitlements, operator history and media, and cannot bypass suspension. Email/password registration, email recovery and per-device sessions remain required.

Managed customers can optionally enroll an account-scoped email/password identity with existing bearer and recovery proof, mailbox verification, rate-limited sign-in and atomic bearer replacement. Existing access remains compatible. Production email delivery, public registration, password reset and individual device sessions remain open.

Native-first Cloud UX: account activation, sign-in, recovery enrollment and email verification now have desktop forms rather than requiring browser navigation. Complete public registration, email recovery, independent OS-protected sessions, optional hosted image/video links with explicit upload consent, and native verified update install/restart remain required. Avoid displaying infrastructure host names as product labels; actual links, security prompts and privacy disclosures remain accurate.

Optional hosted sharing now supports a 24-hour revocable link for an existing managed Cloud media original, with desktop create/copy/revoke and recipient preview/download without registration. Large files remain downloadable; browser preview limited to 64 MiB. Direct P2P remains free and independent; hosting, cleanup and physical acceptance remain required.

Desktop device sign-in and logout now use the scoped API, with optional Windows DPAPI saved sign-in, explicit native-consent resume and local forget. Linux OS-protected persistence, native device inventory and public registration remain required.

Verified email password reset now has an in-app localized request/finish form; all prior bearer credentials and device sessions revoked on success, existing original files and entitlements retained. Public account signup, mail transport deployment and native physical acceptance remain required.

## v1.0.7 continuation

Public registration API is opt-in and creates a managed unpaid account only after verified email proof. Bounded shared pending ledger and hourly send budget prevent unbounded unauthenticated account creation. Preserve account-scoped identity compatibility; no global unique-email migration is implied. Native form, production mail delivery, persistent synchronization, update activation/rollback and all 30 phase exit criteria remain required.

Registration lifecycle now supports retry after lost response and expiry, with localized restart controls. Cloud copy selections can be saved per account and restored after restart; only media IDs persist. Each transfer session still requires explicit native consent and fresh destination selection. Persistent unattended scheduling, Linux secure sessions, production mail and sharing acceptance remain open.

Gallery share dialog now supports explicit upload and hosted link creation for approved image/video originals, with same-account link retry/revocation after upload, separate partial-success reporting, and copy. Free direct P2P remains unchanged. Live deployment, large-video preview and native acceptance remain required.

Verified device sessions now provide a same-home-renderer memory-only lease to the gallery share dialog. Device sign-out/replacement aborts active lease operations; primary and legacy credentials are not distributed. Persistent background sync and Linux secure credential storage remain open.

Hosted MP4 playback now has a range transport candidate without full video buffering in browser memory. Preview explicitly creates a temporary first-party playback cookie; no raw capability in URL. Each request reauthorizes and verifies original digest. Production load/rate limits, real codec/seek acceptance, and persistent native background sync remain open.

Cloud copy session survives gallery batch-mode navigation, preserves visible active controls, links cancellation to the current scoped device lease, and uses bounded transient retry with authoritative server offsets. Explicit native approval and one-hour limit remain. Unattended restart scheduling, physical acceptance and production Cloud remain open.

Cloud saved selections are independent of the loaded gallery page: all saved IDs resolve through native consent and integrity validation; the native upload source supplies its verified basename. Off-page selections are visible and removable. Persistent unattended scheduling still requires a separate authorized native lifecycle.

Billing administration now supports role-gated provider reconciliation and last-verified subscription/latest invoice summaries; no manual grant from displayed status. Primary customer web view links to the existing hosted subscription and invoice portal. Live billing, native payment UX, background scheduler, signed activation/rollback and media integrity performance remain open.

## Product direction: capture-first personal media Cloud

Snapvere remains an offline-first screenshot, screen recording, editing and media organization application. Optional paid Cloud provides MEGA-like library, transfer, synchronization and device management specifically for captures and recordings, without mandatory account or network. Target private sharing, collections, recovery, storage and subscription management; end-to-end encryption is a separate unimplemented architecture goal, not implied by SHA-256 integrity. Native primary account billing panel adds verified summary and explicit hosted Stripe checkout/portal. Existing device scope and 30-phase/six-point/24-locale acceptance remain mandatory.

Session remediation: disconnect is local-first and reports remote revocation failure; saved sign-in removal is compare-and-remove bound to the exact resumed/remembered protected record. An unrelated saved sign-in is never erased. Remote revocation and storage failures are reported, not suppressed.

Native device dashboard shows verified active session IDs, creation/expiry and current session. Primary account authorization can explicitly revoke a selected session; device-scoped access cannot revoke other sessions. Same-token refresh retains saved-session association. Full native and production acceptance pending.

Hosted playback now enforces signed server-side expiry and player selector binding, including legacy link migration. Small requested ranges are retained from the full verified read (bounded 1 MiB); whole-file SHA-256 remains mandatory, with no insecure metadata-only cache. Full encrypted storage, production playback and native scheduler/installer remain open.

Native destination remediation: Cloud copy uses a duplicated approved directory handle; existing media digest verification and downloaded Cloud/update file publication no longer reopen the Linux internal descriptor pathname or discard directory ownership. Linux directory sync and replacement-path regression added. The approved directory identity is retained even if its pathname changes. Full native CI, update installation and unattended scheduler remain required.

Critical native transfer remediation: serialize child IPC authorization with operation and revocation, keeping replacement/stop cleanup inside the session lock. Prevents the check/use gap in Cloud copy transfer handles. Existing native approval and expiry remain unchanged. Background service, E2EE, signed update activation and release acceptance remain open.

Native update download admission now independently authenticates the signed catalog envelope with the existing locked Ed25519 library and build-provisioned public key plus DER fingerprint. Renderer-supplied filename/length/hash/version cannot override the signed package. No production trust anchor, execution, activation, rollback or new automatic update permission is introduced. Exact native CI pending.

## v1.0.8 candidate — media integrity and indexing

Baseline: v1.0.7 was published on 2026-12-03 21:14 UTC, with eight release assets. PR #78 merged; main 73155194a2cbb4c5e708705b5cb72600da2adf2f. The eight latest main workflow runs inspected were successful (including quality 47195796621, release 47195796811 and previews 47195796579). These are baseline results, not evidence for the new candidate.

- Shared open-handle source stamp checks size, file type and modification time before and after bounded SHA-256 and image reads. MP4 HEAD and GET reject a changed source and revoke the stream. This is best-effort concurrent modification detection, not cryptographic proof against timestamp-preserving external writers.
- Library index pagination consumes only the next native-issued cursor for the current gallery revision. Skipped and replayed pages cannot manufacture a completed scan; restarting starts at the beginning. No original media or schema is modified.
- Three Rust regressions cover source metadata changes, MP4 HEAD invalidation and index cursor progression. New exact-revision native execution is pending.
- Existing locale inventory is 12, not the required 24. Prior 10,000-file acceptance used PNGs, not a mixed native UI library. Full source/semantic clone audit, Windows/Linux physical acceptance, production Cloud, 24 locales and all 30 phase exits remain open. No version bump, merge, or release until the candidate is verified.

## CI remediation and mixed-media acceptance candidate

Run 47205513317 failed Windows and Linux at rustfmt (one formatting difference in media_index.rs) and frontend at duplicate release tag v1.0.7. Applied the reported formatting and synchronized Cargo, Cargo.lock, Tauri, npm and package-lock to 1.0.8 (candidate, not published). Prior web 47205513226 and HTTPS 47205513188 passed; Wayland/PipeWire jobs passed. New revision CI pending.

Extended the 10,000 physical-file database regression to 2,000 files of each PNG, JPEG, WebP, GIF and MP4, with valid encoded stills and a locally generated 16x16 one-frame H.264 MP4 (FFmpeg decode verified; base64 fixture is test-only). Reopen persistent SQLite, check all keyset IDs, actual bytes, observed SHA-256, five duplicate groups, image/video filters and FTS tag results. Fixtures deliberately repeat content; this is not 10,000 distinct media contents, production import/registration, video playback or UI/hardware acceptance. Native execution pending. No new dependencies or user data changes.

## Capture and recording continuation — PR #79

Previous run 47206233435: version, formatting, dependency policy and IPC checks passed; frontend failed because the candidate audit used a legacy brand name. Removed that name from the audit without weakening the check. Web 47206233436, HTTPS 47206233424, RustSec and Wayland passed. Other native jobs were still running at inspection.

The original mixed-library MP4 base64 was malformed; replaced with locally generated one-frame H.264, 16x16, 1 fps, independently decoded with FFmpeg using -v error -xerror; ffprobe confirmed codec, dimensions and one frame. SHA-256 pinned in regression: 0a5442ad7eb174c00e0335cf51432b2027ab4d39d079dac29b689d09a4551821. Prior claimed fixture verification is superseded by this actual check.

Selected monitor screenshot: Home fullscreen action offers an explicit choice when several real monitors are enumerated, directly captures the selected ID, preserves the single-monitor path and journaled gallery registration. A disappeared ID never falls back to another display. Capture verifies physical framebuffer size, monitor identity, origin and scale before/after; mismatches fail instead of silently rescaling. Native hardware and mixed-DPI acceptance pending. Recorder now counts missed scheduled capture opportunities (not hardware encoder-reported drops), exposes the count in native status and logs it at finalization; intentional pauses and valid repeated static frames are not counted. Two Rust regressions added; new CI pending.

Active/selected window, all-monitor and cross-monitor region, scrolling/freehand/delayed/repeat/pin, vendor encoder selection, output resolution presets, webcam, audio metering/noise reduction, key/click overlays, disk-space monitoring and two-hour physical acceptance remain open. No unimplemented controls enabled; original brand, offline Free contract, existing 12 of required 24 locales and all 30 phases remain unchanged. No release before acceptance.

## Recording studio: PCM peak and smooth cursor tracking

PR #79, prior revision 6f1e890: Windows Rust tests/packages, RustSec, Wayland portal, web and HTTPS passed; frontend brand gate failed (fixed in 81e6401). Latest unified run 47207120603 was pending at inspection; no final success claimed. Static review found a missing missed_frame_slots member in the recorder test constructor, now synchronized.

Mixed PCM16 peak is computed only after successful native encoder submission (WASAPI and opt-in PipeWire), accumulated per HUD interval, reset on pause, unavailable without audio. No raw samples sent to UI or persisted. Existing 12 locales have meter labels; this is a mixed peak meter, not per-device or calibrated loudness. Windows cursor zoom uses bounded time-based center smoothing on already privacy-masked pixels and resets outside selection or on pause. Factor remains fixed 2x; no new unsupported Linux zoom. Regression tests for PCM range/signed minimum and cursor tracking added, native CI pending.

Replaced the MP4 fixture with bytes generated in the current local execution environment, verified using FFmpeg -v error -xerror and ffprobe (H.264, 16x16, one frame). SHA-256 4154cb4932038549a16175900f5f56e1b82eb2b0d0d414a4a4fb559800dfc008 supersedes earlier fixture claims. Full mixed-media regression, GPU/physical acceptance, disk monitoring, webcam, all-monitor/window/scroll capture, expanded preview and profile acceptance, 24 locales and two-hour recording remain open. No release or data migration.

## Object editor and secure raster export candidate

At inspection PR #79 was the only open PR; no open non-PR issues or PR comments. Previous 47206233435 Windows/Linux native jobs, RustSec, Wayland passed; frontend failed on documentation brand name (corrected earlier), PipeWire pending. Runs 47207120603 and 47207978191 had no job records yet; latest web/HTTPS succeeded. No complete exact-revision CI or release claimed.

Editor now has per-object layers, selection via bounds or layer checkbox, shift multi-select, drag movement, order, visibility, opacity presets, bounded snapshot undo/redo (40 prior states), ellipse, numbered steps and 25–800% zoom. Uses shared annotation renderer instead of duplicate editor painter. Dedicated opaque black masks render last at full alpha with outward integer pixel coverage; layer visibility, ordering and opacity controls cannot disable them. Explicit undo can remove a mask; originals remain unchanged. Pixelation is not a secrecy guarantee. Export rerenders committed layers before encoding and refuses an active gesture or text dialog. UTF-8 path decoding and stale image callback protection added. Three frontend tests cover history/movement, mask bounds and paint order (mock context, not native pixel acceptance). Localized new layer labels for existing 12 locales. No project persistence, native video edit or OCR capability is advertised yet.

MP4 regression fixture generated using the actual local FFmpeg installation, independently decoded with ffmpeg -v error -xerror; ffprobe confirmed H.264, 16x16, one frame. SHA-256 af8e8e5fcfdd47737e1270323eefdcade40fbaa423508108501a2e035c37dc72 replaces earlier test fixture claims. Exact committed test execution still pending.

Outstanding: project save/reopen, transform handles, crop/resize, visual pixel acceptance, native video timeline rendering, local OCR and sensitive-pattern detection with human review, prior recording/capture gates, 24 locales, full audits and verified v1.0.8 release. Original source media and free local access unchanged. No new dependencies.

## Cloud candidate: recoverable trash, account catalog export and billing mode boundary

Existing production deployment uses PHP 8.1+/Apache and private account directories; no storage migration or new stack. Added primary-account-only trash move/list/restore, revoking links before atomic metadata rename, preserving original blob and quota accounting. Restore verifies SHA-256; sync refuses trashed deterministic IDs. Existing permanent delete API remains unchanged; restore before permanent deletion. No automatic deletion or retention period chosen. Account JSON catalog export includes explicit safe media fields, session metadata and billing summary, not credentials or media bytes. Existing download required for files. Test-mode paid grants no longer authorize writes when mode is live or missing. Separate test/live storage roots still required operationally. Browser labels test billing and exposes trash/export. No prices, live secrets or subscriptions created. Integration assertions added to existing isolated PHP lifecycle test. New package includes trash.php and Apache denies direct access. CI 47208753423 Windows/Linux failed only at reported rustfmt gate; frontend, Wayland and PipeWire passed. Visual preview 47208753342 failed outdated editor 8-tool assertion; corrected to 11 and named tool checks. New CI pending. Remaining: full account deletion, MFA/OAuth, multi-plan billing, durable webhook event ledger, E2EE, storage encryption, versioning, admin expansion, production host and Stripe test/live acceptance, legal review and prior desktop release gates.

## Cloud billing catalog and persistent webhook receipts

PR #79: 68b4451 prior web package, public HTTPS, browser preview, frontend/brand, RustSec, Wayland and PipeWire checks passed at inspection; Windows/Linux still running. No new failure confirmed before this commit.

Optional SNAPVERE_STRIPE_PLANS_JSON maps up to 20 operator-defined plan IDs to objects with price (Stripe recurring Price ID), quota (integer bytes, 1..1099511627776) and interval (month or year). Existing SNAPVERE_STRIPE_PRICE/QUOTA fallback remains. Default is named default if present, otherwise the first catalog entry; existing desktop checkout without selection still works. Browser offers the configured plan ID, quota and billing interval; actual price and currency are presented by Stripe Checkout, not invented locally. Provider price ID, active status, mode, recurring interval and interval count must match before a new catalog checkout. Snapshot persists price/quota/interval; existing checkout cannot silently change plan. No upgrade/downgrade migration implemented.

Signed, relevant Stripe events get account-scoped test/live SHA-256 event receipts after successful provider reconciliation under existing account lock. Receipt contains only event hash, binding, type, mode and completion time, not body or payment credentials. Duplicate receipts skip provider replay; conflicting/corrupt receipts fail closed. A crash between state publication and receipt publication retries authoritative reconciliation; this is idempotent state reconciliation, not exactly-once distributed transaction. No arbitrary deletion: 10000 receipts per account is an operational capacity gate; configure monitoring and reviewed archival/retention. Back up receipts with the private store. No raw event logs, no new dependencies. Real Stripe test-mode HTTP delivery/retry, hosting, MFA, full deletion, E2EE, backup/restore and other desktop acceptance remain open. No live charges, price configuration or deployment performed. Existing local access unchanged.

## Recovery and update reliability candidate

Prior PR head 19c1fcf: web package and public HTTPS checks passed; preview and unified CI pending at inspection (no confirmed new failure). Existing encrypted recovery implementation remains a POSIX reference, not a native full-application backup. Added authenticated preview and exact-name selective restore for both v1 and framed v2. All members, including unselected files, must authenticate before destination creation. Selected output is reread and verified; completion receipt includes selection hashes and a domain-separated MAC. Original format, anchors and existing files remain unchanged; no active files replaced. Advisory statfs capacity preflight (64 MiB reserve) for backup and staging restore, including streaming frame overhead. No disk reservation or physical ENOSPC/power-loss acceptance claimed. Three reference regressions added (both formats, unselected tamper, insufficient-capacity boundary).

Native update/cloud media download sink now checks available space at the pinned destination before opening a stage and across 8 MiB write boundaries, keeping 64 MiB headroom. Linux uses descriptor fstatvfs; Windows uses GetDiskFreeSpaceExW on the pinned path. Failure aborts the temporary session; capacity is advisory, not a reservation. Fixed the positive signed-catalog regression previously skipped after version bump: test injects historical installed base only into private admission helper, production still reads native CARGO_PKG_VERSION. Added same-version rejection and capacity boundary test. No activation or executable trust bypass. No dependency changes, no live data changes, no production deployment. Full native encrypted backup, portable keys, incremental scheduling, transactional active restore, cloud encrypted backup, installer rollback, performance/stress audit, prior cloud and desktop gates and 24 locales remain open. Release blocked pending exact-revision CI and physical acceptance.

## Optional authenticator MFA candidate

New PHP TOTP (six digits, 30-second steps, +/- one step, monotonic replay rejection) uses an independent operator-provisioned 32-byte hexadecimal SNAPVERE_CLOUD_MFA_KEY for AES-256-GCM encrypted per-account seeds bound to account ID. Requires OpenSSL and an existing verified identity plus independent recovery code. Start returns a setup key and eight random single-use recovery codes once; only code hashes persist. Confirmation proves a current authenticator code and revokes existing device sessions. New password/device sign-in, email password reset and saved-code recovery require a second factor once enabled; recovery codes are consumed in the same access update. Token rotation preserves MFA; disabling requires password and factor and revokes sessions. Existing bearer tokens remain bearer credentials, not per-request MFA; protect them separately. Browser enrollment/disable, desktop sign-in/reset inputs for existing 12 locales; browser saved-code recovery accepts factor. No default key or production activation; protect and back up the MFA key separately. Lost key fails closed for second-factor operations; no key rotation/recovery bypass implemented. Integration assertions added; not yet executed at exact revision. Current native backup, installer rollback and cloud backup gates remain open. No local or cloud data migration or new dependencies. Prior CI blocked on Linux prerequisite installation, not a confirmed new source failure; Windows prior revision passed.

## Production gallery snapshot and recovery integrity candidate

Prior head 7a6078f: Windows/Linux formatting failures in pinned_directory.rs confirmed by job logs 144639157224 and 144639157758; apply exact formatter output, no gate disabled. Frontend/brand and web package/HTTPS passed. Prior selective restore regression passed in frontend logs. Added a native Rust isolated production schema-v11 SQLite snapshot regression: real Db migrations, gallery/tag/favorite/manual and smart collection, FTS, naming settings, media and recording journals, WAL-consistent VACUUM INTO, integrity and foreign-key verification, read-only snapshot inspection without startup recovery, and post-snapshot live mutation isolation. The fixture uses no real user paths or files. It does NOT supply an encrypted native backup engine or live-media writer quiescence. Media intent commit now requires pending and existing media format/identity agreement before retiring journal, including idempotent retries. Added offline reference staging receipt revalidation: exact independent generation/selection, authenticated receipt, exact output membership and bounded reread of restored files. No active-file replacement. No new dependencies, no migration, no live deployment. Latest revision tests pending. Full native encrypted streaming, incremental backup, cloud restore, MFA production and all release gates remain open.

## Authenticated incremental streaming catalog (reference)

Added explicit incremental generation mode to the offline POSIX recovery reference. The encrypted v3 manifest stores a complete logical file list and direct references to already authenticated local ciphertext in earlier independently anchored v2/v3 generations. Same name, size and streaming SHA-256 must match; changed/new files are encrypted in bounded frames. References are flattened, must point backward to an exact local blob, and are validated against the original anchored encrypted manifest, plaintext and ciphertext hashes and frame AEAD context. All current generation files authenticate before publishing a new anchor or restoring, including unselected members. Reused snapshots are rehashed before publication; caller must still provide immutable, consistent source snapshots. Capacity estimate counts newly written blobs, not reused bytes. No retention deletion or garbage collection is authorized; origins and anchors must be preserved. Existing v1/v2 backup/restore remain supported. Two integration tests exercise v1 compatibility, changed files, physical reuse, three-generation flattening, corruption and missing origin. Native Rust engine, native scheduler, key vault, live writer quiescence, active-file replacement, cross-platform power-loss acceptance, cloud backup and retention remain open. No new dependency, no production data change. Previous web package run 47214866002, frontend preview 47214866072 and HTTPS 47214867826 passed; earlier PHP lifecycle and billing tests passed including MFA in the fixture. The prior native CI remains pending behind earlier prerequisite jobs. Exact new revision acceptance still required.

## Exact-revision acceptance and CI remediation

Head 2aabcbb: Windows 239 tests passed, 2 ignored; Linux 227 passed, 1 ignored. Both native runs verified the production schema-v11 snapshot, media format journal regression, prior update authentication and isolated snapshot example. Frontend/brand passed including all incremental catalog and staging receipt regressions. RustSec, Wayland, PipeWire, web packages and HTTPS passed. Native packaging blocked by Clippy too_many_arguments in update_download.rs and cloned_ref_to_slice_refs in db.rs (jobs 144648590286 and 144648590302). Group the independently provisioned catalog trust inputs into a private struct and borrow the singleton ID slice; no lint suppression or trust policy change. The visual preview job 144646016537 failed exact unified/light gallery card pixel parity; exact root cause is not yet established. Retried the same revision and now make fixture locale/timezone, idle pointer, decoded image, loaded fonts and paint explicit; preserve both card crops, exact difference image and state JSON on failure using the existing always-upload report. Geometry and zero pixel differences remain mandatory. No production UI redesign or data migration. New revision still requires full CI, packaging and all release gates. Native encrypted streaming backup and the remaining product requirements remain open.

## v1.0.9 — account architecture, first implementation slice
- Baseline v1.0.8, merged PR #79, main `568f5eed`. Target v1.0.9; no version bump or release before acceptance.
- Cloud Library removed from main navigation; Free plan badge removed. Account buttons open an isolated, branded WebView modal without changing the local workspace. Sign-in, registration, password recovery and legacy invitation/token flows are mutually exclusive views. Account and Cloud Library are separate authenticated views; media listing is explicit, not performed during sign-in. Existing server contract and legacy token/recovery paths are preserved.
- This is not a separate OS window or complete authentication redesign. Existing verified identity remains account-scoped; account ID and MFA field remain until a secure server migration/challenge protocol is implemented. Existing registration still requires saving the generated token; existing reset and protected-session mechanisms remain unchanged. Global identity uniqueness, duplicate handling, anti-enumeration, terms acceptance, challenge separation, OS vault parity, cross-window sessions, session expiry/revocation, full account categories, native responsive acceptance and all 24 locales remain open. No server deployment or data migration performed. New CI pending.

## Registration retry and visual regression remediation

- Visual workflow 47229547797 failed at the immediate Account ID visibility assertion while the lazy modal was loading (comparator 5 tests passed). The test now waits for the actual field, preserves the assertion, and records unexpected Cloud requests. Explicit Tab boundary handling added to the existing modal.
- PHP registration uses a private deterministic staging directory under the existing registration lock. It preserves pending proof until account publication and acknowledges an exact retry only when the current token, password, verified email and unexpired hashed proof match. Existing token lookups are never overwritten; only the exact staged reservation can resume. No new session/credential or account is created on successful replay. Isolated HTTP regression covers mismatches, unchanged completed state, interrupted staging and receipt expiry. Expired/orphan stage cleanup and physical power-loss remain open; no production migration/deployment performed. CI pending.

## Secure email index and two-stage device authentication candidate

- Previous Chromium visual workflow 47230171136 passed. Unified quality 47230171166 failed the localization source test for literal modal close glyph; replaced it with the existing icon library and localized accessibility label, not a test exception.
- Added explicit CLI migration of verified email identities into a private, HMAC-keyed per-mailbox index. The index is published by same-root directory rename; existing account files and tokens are not rewritten. Case-folded duplicate mailboxes are quarantined from email-only lookup (legacy ID-based sign-in remains). New identity verification and registration completion share a root lock and reserve a unique mailbox only after proof. A failed publication can leave a fail-closed orphan reservation; operator reconciliation and power-loss tests remain open. No automatic account merging.
- Added email-only device login endpoints with uniform failure responses, dummy password verification, bounded durable IP/mailbox rate buckets, server-issued five-minute MFA challenge bound to the exact credential state and requested token, five factor attempts, single-use completion, and scoped existing device session issuance. Legacy ID-based endpoints remain unchanged. Timing equality across historical password hashes is not claimed; host-level abuse controls remain required.
- Isolated PHP lifecycle tests cover migration, duplicate denial, correct/incorrect sign-in, existing media access, MFA token binding/replay/rotation, duplicate registration rejection and new mailbox indexing. New frontend integration, email-only reset, UI account categories, OS vault, 24 locales, native visual verification, production migration and live mail acceptance remain pending. No production deployment or user data changes.

## Desktop email authentication, challenge separation and development version

- Standard desktop login now posts email/password plus an internally generated token to the migrated email endpoint. A valid server MFA challenge switches to a separate modal surface with the factor only; password is cleared before transport, no Account ID or password is sent during factor completion. The legacy ID-based form is available exclusively via the recovery surface, retaining existing accounts and duplicate-mailbox access. Header localization is in an independent copy module so the account components are not statically imported by Home. Closing guest modal aborts current work and unmounts guest forms; restart-safe registration drafts remain open.
- Windows-only Remember me uses the existing native DPAPI wrapping and does not replace an unrelated saved sign-in. No plaintext token/password persisted, no new Tauri permission; ciphertext storage remains the previous localStorage design. Linux OS keyring and independent native session authority remain open. No broadening of scoped device privileges.
- Added client response contract tests and rendered guest/MFA/legacy route acceptance with isolated network fixtures. No production mock or new dependency. Previous web package 47231463056 passed including PHP lifecycle; previous quality 47231463074 passed typecheck/unit (150 tests) but duplicate tag gate rejected v1.0.8. Development npm, lock, Tauri and Cargo manifests now aligned to v1.0.9; no tag or release published. Exact new CI and real production migration pending.

## Versioned registration policy and recoverable modern signup

- Visual workflow 47232116880 failed to observe the new MFA transition. Source inspection found static index.html connect-src excluded both HTTPS origins already approved by Tauri configuration. Matched only those two exact origins; no wildcard or unsafe CSP relaxation. Added an explicit source regression; new rendered challenge acceptance pending.
- Added modern registration API: private operator-approved versioned terms/privacy document, digest-bound explicit acceptance, minimum 15 Unicode code points within the existing bcrypt byte bound, repeated-password rejection, server-generated registration ID, bounded persistent password hash/proof/consent draft, same-password restart recovery without duplicate mail, no account until proof. Legacy new signup is blocked when approved policy is active; old pending requests retain their protocol. Modern verified staging can rebind a lost volatile token only after exact mailbox/code/password/policy proof, before account publication. Old reserved token cannot authorize the published account. Completion retains consent version/digest/time; no plaintext credential stored by the server.
- Existing public site privacy text still incorrectly describes a no-account product. No unapproved legal terms or live consent document fabricated; operator must provide the actual approved terms/privacy text and archive its exact version. Modern registration fails closed without it. Isolated HTTP test provisions an explicit test-only document and verifies the interrupted registration boundary, mismatched acceptance, legacy bypass denial and existing account access. New desktop registration UI and real legal review/deployment pending.

## Desktop modern registration and explicit verification surface

- Replaced the combined signup/code/token form with separate Create account and Verify email views. Initial form collects email, password and confirmation; explicitly loads the real server policy on request, renders both documents as text and requires acknowledgement before sending mail. The registration identifier comes from the server; independent token is generated internally in volatile memory. No account ID/token display or manual credential copy. Verification shows only the address, code, retry and restart controls. Closing guest modal clears credentials; same-password restart obtains the server draft while the proof is valid. Existing primary authorization remains available initially; standard sign-in later yields the existing scoped device session. Privileged account-management reauthentication still required.
- Client validates policy shape and size, password length/repetition, opaque ID, exact response contracts and secret separation. No new Tauri opener privilege or fabricated legal text. Added unit contract and real rendered transition assertions with isolated HTTP fixtures (not production mail or marketing screenshots). Registration consent receipt survives primary-token rotation; old completion receipt is invalidated as before. New CI pending.

## Email-only reset with a separate second factor

- Standard Forgot password uses only verified email, generic request response and existing durable code rate/expiry controls. Reset password shows code and matching strong new password, with no Account ID or displayed bearer. A valid reset code on an MFA account creates a distinct short-lived server challenge bound to the code, credential state, proposed password hash and new token. The factor step sends no password or email code. Successful reset consumes proofs, revokes previous sessions/primary access, preserves media, quota, billing and consent. Legacy ID-based recovery is retained as a distinct advanced view. Client/HTTP/renderer regressions cover incorrect proof, token binding, replay, old-token denial and MFA recovery; no production mail or native QA claimed. New CI pending.

- Phase 1/10 session lifecycle follow-up: authenticated device expiry is verified against the server projection; expired or explicitly unauthorized sessions clear local authority, cancel current Cloud work and remove only the bound protected credential. Sign-out no longer waits for transfer completion or network revocation. Periodic/focus/reconnect checks distinguish authorization failure from temporary network errors. Unit coverage added; exact-revision CI and physical native acceptance remain required. Primary legacy bearer revocation, Linux OS keyring and independent native cross-window authority remain open.

- Phase 1/10 account center: isolated My account modal now separates Overview, Profile, Cloud library, Storage, Subscription, Security, Connected devices, Backup & sync, Privacy and Sign out. New authenticated read-only account_profile projection provides actual verified mailbox, quota/usage, security/subscription status and recorded policy acceptance, without secret material. Existing authorized billing/device/backup controls are routed into separate categories; primary-only management remains deliberately restricted. Account profile editing, device-scope management reauthentication, full MFA configuration, legal/privacy workflow and physical native acceptance remain open. PHP and TypeScript regression coverage added.

- Phase 1/10 privileged device operations: added purpose-specific server actions for first independent recovery setup, MFA enrollment/confirmation (bound to the initiating device), MFA disable, recovery-code regeneration and other-device revocation. Each sensitive action uses fresh password proof and existing MFA where enabled; MFA enrollment also requires independent recovery proof and a fresh authenticator code. No device bearer can become a primary bearer. Enabling/disabling MFA revokes all device sessions. Existing legacy primary endpoints remain compatible. Isolated HTTP regression covers cross-device enrollment denial, primary-route bypass denial, consumed recovery codes and revocation. Desktop integration and exact-revision CI remain pending.

- Desktop security center now connects scoped device actions to actual server responses. Recovery and authenticator setup, code replacement and device revocation prompt for fresh credentials, show recovery material only in volatile component state and never ask for a primary bearer. MFA activation/deactivation immediately clears the locally revoked device session. New copy covers the existing 12 locales; unit contract test added. Native cross-window authority, Linux keyring, privileged billing and full 24-language acceptance remain open. No live credentials or production policy introduced.

- Linux OS credential candidate: native C/GIO adapter loads the system libsecret Secret Service at runtime, fixed app-specific schema and random per-record IDs, bounded cancellation watchdog, no shell or file fallback. Windows DPAPI ciphertext and scope remain unchanged. The renderer persists only an opaque non-secret keyring marker on Linux, retires it before cleanup on sign-out and blocks resume/replacement while removal is unconfirmed. Home-only native IPC and explicit native consent for secret release. Linux provider missing/locked means no remembered credential; normal offline functionality remains available. Native Secret Service round trip test added but real Linux service and exact-revision CI must still be verified. Cross-window authoritative native HTTP transport is not yet implemented.

- Native Cloud copy revocation now increments an independent Rust authority epoch and invalidates pinned native transfer handles; a pending picker/consent cannot publish after this revocation. Sign-out initiates remote revocation concurrently with OS keyring cleanup. A single provider availability probe supplies both remembered-login surfaces. Added a required isolated Linux Secret Service test to the existing Linux CI job (not a production credential); real test result remains pending. Earlier visual parity failure evidence showed one differing edge pixel with identical geometry/text/styles; exact pixel comparator remains enabled. No tolerance changed.

- Production identity migration tooling now includes CLI-only preflight and post-migration verification with aggregate counts, duplicate quarantine, missing/mismatched/orphan/malformed record and abandoned-stage detection. The verifier exits nonzero on inconsistency and never auto-repairs or merges accounts. Isolated HTTP/CLI lifecycle tests check unchanged account records and deliberate orphan detection. Production private-store access, backup verification, approved policy and supervised execution are still required; no live migration performed.

- Device subscription management now uses purpose-specific authenticated billing status, refresh, checkout and portal actions with fresh password/MFA under the account lock. No primary token requested by the device billing UI. Existing primary routes remain compatible; provider absence fails closed. HTTP/TypeScript regression tests added; actual Stripe checkout/portal and exact-revision CI remain unverified.

- Verified device profile supports an optional persistent display name with fresh password/MFA, bounded Unicode validation, no markup or control characters, and preservation on legacy primary token rotation. Existing email identity remains read-only; changing a verified mailbox still requires a separate migration and proof workflow. Desktop profile edit and PHP/TypeScript tests added; full CI not yet verified.

- Native Cloud revocation now also covers standalone media download staging and picker completion. The native authority epoch is captured before a direct picker starts, checked under the existing Cloud lock before any staging capability is issued, and all Cloud staging is removed on revoke. Existing verified files and the independent application update sink remain untouched. Rust regressions cover stale picker and canceled staging; this is a native capability lifecycle improvement, not yet independent cross-window HTTP authentication.
