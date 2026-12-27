# Snapvere by Brendigo — Release history

## Unreleased — v1.0.23 production completion candidate

- Short-link tab history mutations now fail closed when session storage cannot be read or contains malformed/non-array or oversized data; invalid new receipts cannot replace an existing revoke code. Explicit clear remains available. The focused Node 24.24.0 suite passes 4/4; the two new regressions fail on the original code. No new dependencies, server/API changes, account features, permissions or desktop database modifications. Candidate CI, actual browser/hosting and native acceptance remain pending.
- Synchronize the five desktop version manifests and lockfiles for v1.0.23.
- Security candidate: Zbus 6.9.0 (RUSTSEC-2026-0724) and field-offset 0.3.8 replace affected/yanked locked releases; strict Cargo/RustSec and native CI verification pending.

## v1.0.22 — published baseline (candidate-time evidence follows)

- The five desktop version manifests and lockfiles now identify v1.0.22 without dependency changes. Minimum-length video review and timeline clips tolerate only floating-point rounding at the 100 ms boundary, retaining original range and duration checks. The focused Node regression passed locally for short and long timecodes, append, preview and rejection of shorter ranges. Full frontend, native, visual and package acceptance remain pending.

- Preserve the opposite edge when resizing capture selections beyond the viewport; isolate the frontend update preview from the live full-release inventory; bound the isolated Linux screenshot session and child cleanup. Actual native visual acceptance remains pending.

## v1.0.21 — published baseline (candidate-time evidence follows)

- Native monitor selection and post-capture revalidation now reject ambiguous native monitor identifiers without substituting another display. A regression covers reordered, missing, duplicate and unrelated monitor identifiers. Export restart reconciliation pages by SQLite rowid and retains malformed evidence without blocking unrelated valid results; stage admission checks a bounded size, lowercase SHA-256 and nonempty identity. The 34-item two-page regression exercises malformed records and preservation. An isolated SQLite smoke test reached 32 valid candidates and retained both malformed records, all 34 journal rows preserved. Native compilation and actual Windows/Linux recovery and capture tests remain pending (Rust toolchain unavailable locally). No schema migration, automatic replay or deletion introduced.

- Synchronised desktop version metadata for the next candidate after the published v1.0.20 release. No dependency changes. Full native acceptance and exact-head CI remain pending.

## v1.0.20 — published baseline

- Native original export and image conversion now reserve per-item output UUID and selected destination before staging, persist synced staged output SHA-256, byte count and file identity before publication, and confirm published bytes and identity before recording success. Export admission is atomic and bounded, with the existing exclusive native ticket; a journal failure stops later items. The existing Recovery history reads both file and export journals and supports skipping never-started export items. The durable path is the native picker path, not Linux's ephemeral descriptor path. Unresolved results retain evidence, with no automatic replay or deletion. Added regressions for durable evidence without implied publication, failed journal writes and staged output identity. Full restart reconciliation of published exports, Windows directory durability, native visual acceptance and additional locales remain open. New CI pending.

- Added explicit user-controlled abandonment of never-started native batch items in the existing Recovery workspace. Home-only IPC holds the existing single-active-batch ticket, accepts only canonical operation UUIDs and changes only pending rows to skipped, retaining completed, running and uncertain evidence and all files. The action refreshes the same history page and reports unconfirmed updates without claiming failure to commit. New labels cover the twelve active languages; independent proofreading remains open. Added persistent native regression for isolation, idempotency, reopening and refusal to restart skipped items. Local synthetic SQLite 3.46.1 checks: 5/5 passed; new native and frontend build verification pending. No new dependencies, permissions, replay, file deletion or automatic recovery mutation.

- Added read-only native batch history with bounded keyset pagination (ten complete operations per page, stable UUID ordering), operation and media references, durable status and linked duplicate reference; no filesystem paths or replay authority exposed. Home-only IPC caller validation and the authorization matrix are synchronized. The existing Recovery workspace now displays this history with manual refresh, pagination and explicit load errors, using draft translations for all twelve active languages. A native regression covers complete-operation pagination, invalid cursor and read-only state preservation. No new dependencies or automatic media mutations. Full native/visual acceptance, chronology, recovery actions, export/conversion integration and twelve additional languages remain open. Prior CI #1994 failed frontend authorization guard and Rustfmt; correction 839e975 is on the branch, CI #1995 not yet established.

- Batch move and deletion now bind exact active native journal intents to their running batch items before filesystem mutation. Same-volume and cross-volume commits record batch success in the same SQLite transaction as the gallery relocation; move source, destination and digest remain durable history. Deletion commits record batch success atomically with gallery retirement. Rollback retains conservative unresolved evidence and retires only active links, preventing a later independent operation from being adopted. Acknowledgement cannot downgrade a committed success. New native regressions cover deletion before/after commit, same-volume move before/after filesystem relocation, invalid admission and independent later operations; existing cross-volume complete/partial staging regression now exercises linked batch recovery. No automatic replay, new dependencies or user-facing changes. Full UI, backup/rollback compatibility, export, storage-full and physical acceptance remain open. New exact-head CI pending.

- Native batch duplication now binds the generated result UUID to its source item and existing pending-media intent in one immediate SQLite transaction before staging. Verified gallery registration, digest and batch success commit together, including existing media recovery after interruption. Repeated binding is rejected, and successful acknowledgement is idempotent for a linked result. No automatic replay, new dependencies or user-facing changes. Existing unlinked batch evidence is retained; move/delete reconciliation, export integration, recovery UI, retention and backup compatibility remain open. New native regression covers staged duplicate recovery, repeat reopen and conflicting result admission. Exact-head tests pending.

- Native duplicate, move and delete batches now persist operation identity, item order and admission/outcome states in SQLite before and after each existing media transaction. Reused operation IDs are rejected, cancelled pending items are marked skipped, and errors or interrupted running items are retained as unresolved; no automatic replay is introduced. Additive schema-v12 table creation preserves existing rows and does not change media journal ownership. Native regression tests cover restart persistence, duplicate admission, invalid transition and atomic rollback. Durable destination/result identity, UI recovery, export/conversion and metadata integration, bounded retention policy, backup/rollback compatibility and native execution remain open. No dependency, IPC, branding or permission changes.

## Unreleased — v1.0.19 stabilization candidate

- Commit `4be681bbb82a9e30b7f96739e38337b5c2fd525f` binds new deletion intents to registered SHA-256 before any staging, for single and batch deletion. Legacy unattested records retain their existing policy. Added a native same-length altered-content regression checking gallery, source, thumbnail and journal preservation. Saved export profiles and smart collection mutations now fail closed on unreadable, malformed, oversized or ambiguous storage; retain unrecognized entries and extra fields as parsed JSON data; avoid rewriting missing removals; and count valid rather than raw rows against the 12-item limit. Four additional frontend regressions; eight of eight isolated tests passed using Node v22.16.0 with exact Git blob copies of the workspace module and test file and an extracted existing preset validator. Full repository and native execution remain pending; no claim of cross-process atomic workspace writes or complete persistent batch queue. No new dependencies, permissions, branding or database schema changes.

- Added 108 draft translations (nine existing batch metadata/cancellation strings across twelve target locales) in `tools/localization-batch-actions-candidates.json` with an exact English source-bound structural regression. All 108 entries checked for nonempty values, ordering and nonidentity with English. No candidate activation, native linguistic verification or independent proofreading; 12 active locales remain.

- At predecessor `82a7cc88d59bccf442abd198d904623cb81e4aa9`, [Unified CI #1986](https://github.com/bren-wp/Snapvere/actions/runs/49439099789) had six successful jobs at inspection: frontend, locked RustSec, isolated Wayland and PipeWire, and the Linux upload/Windows download probe. The latter verified identical archive SHA-256 `7bf67ea538b1131cd2f8ab096fc23a1f12c5d84a5fa01ba562bdbd4d844d53d3` and all 4096 deterministic payload bytes. No DEP0169 occurred in the three retrieved completed frontend and artifact transport logs. Native build jobs were not yet complete at that inspection.

- Commit `09231dbed6c07695e6837ac01cf67ffb4b137442` migrated all 17 existing artifact upload references to official upload-artifact v7.0.2 and the existing release download reference to download-artifact v8.0.2, both pinned to full upstream commit SHAs using Node 24. Added explicit fail-on-digest-mismatch for release downloads and a two-job Linux-to-Windows deterministic binary transport probe to Unified CI; only the synthetic probe uses overwrite for safe reruns. Preserved existing artifact names, paths, retention, checksum checks, release authorization and permissions. Added a static regression that enforces the pinned pair and strict digest handling. DEP0169 was observed in v4 upload logs; actual warning removal and exact-head transport, package and release acceptance remain pending.

- At `b357341aad9fbb4897ec9e4de6ba1626fc3f3529`, all seven workflows and all six jobs of [Unified CI #1983](https://github.com/bren-wp/Snapvere/actions/runs/49436136671) passed. Windows library suite: 351 passed, zero failed, three ignored; Linux: 333 passed, zero failed, two ignored; frontend: 223 passed, zero failed, on Linux, Windows and the frontend runner. The new user-tag cross-consumer regression passed on all three runners. npm audit reported zero vulnerabilities. The prior isolated Node v22.16.0 claim could not be independently substantiated; rely on the actual CI evidence.

- Gallery insights and smart selection now share one allocation-free user-tag predicate. Favorite-only media is not counted as user-tagged; whitespace-only and malformed tag values do not qualify. Added a cross-consumer regression for favorite-only, mixed, missing and malformed tags. The exact gallery regression was subsequently verified by Unified CI #1983 on all three runners; the previously stated isolated local result could not be independently substantiated. No data migration, media mutation, dependency, localization, capability or branding change.

- At `47093554b91e233f5ab3edff8a9d6328b0a103e2`, all seven workflows and all six jobs of [Unified CI #1982](https://github.com/bren-wp/Snapvere/actions/runs/49433269112) passed. Windows library suite: 351 passed, zero failed, three ignored; Linux: 333 passed, zero failed, two ignored. Frontend: 222 passed, zero failed, npm audit reported zero vulnerabilities. The native batch journal ownership/contention regression passed on both platforms; both batch stop regressions passed in frontend CI. Node DEP0169 remains. This evidence applies only to the predecessor revision, not physical acceptance.

- Batch tag and favorite mutations now validate request IDs before reserving an immediate SQLite writer, then check deletion/rename journal ownership and reuse one prepared availability statement and one prepared mutation statement per batch. Added native regression for writer contention, journal ownership, unchanged gallery revision and atomic retry. File batch stop requests now use a per-operation token and suppress duplicate in-flight requests; late acknowledgements and failures cannot alter a subsequent batch. Two frontend gate regressions cover retry and stale completion. No schema migration, source media mutation, new capability, dependency or visual reference change. Exact-head and physical acceptance remain pending.

- Gallery thumbnail recovery now rejects cancelled active requests immediately without releasing the native serialization slot prematurely. Requests cancelled before their first microtask skip decoding; an already-running IPC retains its slot until settlement, and late errors cannot strand pending work. Added three deterministic regressions covering pre-start cancellation, active cancellation with queue saturation and late native rejection. Existing 16-pending-request default, native capability and media data are unchanged. Exact-head CI and actual WebView acceptance remain pending.

- Clipboard and local media import copy now normalize runtime language identifiers through the existing allowlist before table lookup, preventing undefined or inherited object properties from replacing valid English copy. Added regression cases for unknown and inherited identifiers. Added 120 draft translations (10 live import/OCR strings x 12 target locales), with source-bound checks for ordering, nonempty translations, file formats, MP4 64 MiB limit, OCR and inactive language status. Drafts remain disabled pending linguistic and full-domain native acceptance. No native permissions, format support, branding or data changes.

- Unified CI #1976 stopped after all 215 frontend tests and the frontend build passed: the source backdoor guard still expected one recovery test self-launch. The guard now requires exactly the two reviewed test-only self-launches, fixed current-executable filters, expected environment names and abrupt-exit assertions; production subprocess/network restrictions and all native regressions remain intact. Exact-head security and native CI remain pending.

- Existing MP4 suffix reads now preserve the actual file tail when a request exceeds the 2 MiB response budget, with exact Content-Range and native byte regression coverage. The recovery lock gains a cross-platform subprocess regression for exit without destructor execution, reacquisition and retention of the lock file. No source media writes, schema changes, new dependencies, capability changes or branding changes. New native CI, actual WebView playback and physical recovery acceptance remain pending.

- Linux recovery lock admission now rechecks the live locked inode against the named pinned-directory entry after acquiring the OS lock, including type, empty length, permissions, single-link count and device/inode identity. A native regression exercises permission changes and replacement by a distinct empty inode. No file removal, truncation, migration, new dependency or change to Windows behavior. This is a cooperative admission check, not protection against later external unlink. Linux admission regression passed in CI #1975; physical recovery acceptance remains pending.
- Reconcile active acceptance documents with the published v1.0.18 release and successful main CI #1973. Synchronize npm, Tauri and Cargo application versions and lockfiles to v1.0.19 after the duplicate-release guard rejected v1.0.18 in Unified CI #1974. No dependency graph change or new release.

## v1.0.18 — Published 2026-12-12 (UTC); historical stabilization evidence (PR #93)

- Retain only the gallery-sized RGBA derivative of the first encoder-accepted recording frame; reuse the existing resize and shared 480 px bound. Add exact thumbnail equivalence coverage. Native execution and measured memory acceptance pending.

- Reserve the native SQLite writer before validating video review and timeline mutations; check registered SHA-256 even for empty review slots and reject mismatched first-write attempts without creating history. Preserve legacy fingerprint compatibility. Extended native regression execution pending.

- Verify marketing capture source commits against actual release ancestry and desktop/branding Git trees. Fetch full history for release inputs. Reject missing, unrelated and stale-source commits in regression fixtures; new execution pending.

- Detect Linux open-handle media changes using inode change time in addition to size and mtime, including same-size rewrites with restored mtime when ctime changes. Reject ambiguous repeated MP4 Range headers without invalidating the stream token. Add regression coverage; new native execution pending.

- Require all 17 owner-requested native Windows marketing screen states in the release screenshot gate. Linux native screenshots remain separate QA evidence. Add regression cases for Linux provenance and incomplete inventories; reconcile documentation. New exact-head execution pending.

- Correct packaged native Linux screenshot readiness to use the isolated production diagnostic log rather than debug-only stdout. Retain actual window identity checks and bounded failure diagnostics. New execution pending.

- Route existing GIF and WebP imports through the common verified seekable snapshot and transactional original-byte registration used by PNG/JPEG. Keep the existing encoded and decoded limits; create the anonymous snapshot using the pinned directory path. Add native preview-equivalence, animated GIF preservation and oversized-input regressions. Execution pending.

- Bind native capture candidates to the captured desktop and branding Git trees and DEB version, require combined window PID/title matching, and reject corrupt compressed PNG rasters before marketing admission. Execution pending.

- Require a current, reviewed native Home, Editor and Settings screenshot set permanently embedded in the README before new release publication. Verify source tree/version binding, distinct PNG hashes and dimensions, native provenance and explicit review flags. Regression execution pending.

- Collect a native Linux Home screenshot candidate from the real DEB payload in isolated virtual X11, with fresh local state and package/executable/PNG provenance. Keep native evidence separate from browser fixtures; require manual review before permanent README inclusion. Execution pending.

- Pin the staged NSIS transaction directory chain and verified single-use attempt digest through result publication and restart initiation. Reuse the exact-byte reader; preserve existing records on failure and allow concurrent read-only reconciliation. Native regression execution pending.

- Hold a native non-reparse directory handle chain across NSIS payload extraction, verification and execution; reject missing/redirected components and retain unverified staging rather than deleting an unowned payload. Native directory rename/delete regression pending.

- Revalidate the extracted embedded NSIS Setup byte-for-byte using a bounded pinned read handle before child execution, reject redirected or multiply linked payloads, and keep the verified file handle through installer completion. Native regression execution pending.

- Production three-domain packaging triggered by a publication event or completed release workflow now requires the independently retrieved latest release to match the event release identity, source SHA and exact asset inventory before downloading packages. PR/push checks remain non-production. Regression execution pending.

- Reject an already-published stable release in release preflight when the independently retrieved latest release has a different ID or tag, is not stable, or cannot be retrieved. Do not modify historical assets or release metadata. Regression execution pending.

- Synchronize desktop package versions and lockfiles for the next release without changing the dependency graph.

- Harden native installation-marker admission using bounded reads from the same verified file handle; regression tests added, execution pending.
- Explicitly designate and verify the latest release during future publication. Independent update discovery remains blocked until the public endpoint agrees with the published tag.
- Reconcile active documentation and remove obsolete marketing preview images. Real native screenshots remain required.

## v1.0.17 — Published 2026-12-12 (PR #92)

The notes below record development-time evidence; pending physical acceptance is not resolved by publication.

- Restrict NSIS startup reconciliation to the existing native installed-distribution classifier. Portable, historical MSI and unregistered processes sharing the same application data or version cannot create NSIS observations or startup acknowledgements. Reject malformed registry strings in the independent Windows update launcher. Add regression for skipped non-NSIS reconciliation and preserved transaction evidence. Physical installation acceptance remains pending.

- Reconcile native NSIS attempt records with the exact handoff digest. Distinguish unattempted, attempted without result, interrupted result publication, conflicting records and completed receipts. New schema-3 receipts require a matching durable attempt before startup acknowledgement; historical schema-2 receipts remain readable. Preserve every record without automatic replay or rollback. Regression execution remains pending.

- Require a staged intent for noninteractive NSIS apply and exclusively persist a single-use attempt claim bound to the exact intent digest before installation. Existing attempts, completed or partial results and inaccessible receipt paths fail closed without modifying the installation. The manual interactive path remains available; no automatic replay or rollback is authorized. Native regression execution remains pending.

- Serialize the staged NSIS restart after durable transaction receipt publication. Fail closed on missing staged intent, changed installation directory or failed receipt publication. Preserve manual installer restart behavior and distinguish installation success from restart failure. Add native no-overwrite receipt regression; physical upgrade/restart/rollback verification remains pending.

- Classify Linux full-release checks conservatively: require exact executable ownership in bounded dpkg package file lists for DEB, or coherent AppImage runtime paths and an existing image file. Reject incomplete or unsupported installations before requesting release metadata; reuse DEB classification for installed-update eligibility. This is read-only distribution classification, not update authorization. Regression tests and physical distribution acceptance remain pending.

- Require the actual new build provenance asset before generating any domain deployment archives. Check bounded bytes, GitHub digest, unique JSON fields, source SHA, version, workflow identity and every artifact size/digest against the published release. Historical inventories remain compatible. Regression execution and actual v1.0.17 publication/deployment remain pending.

- Remove MSI from new Windows build, quality and release staging, while preserving historical inventory validation. The new nine-asset contract replaces MSI with an unsigned build provenance record covering actual source revision, workflow run and artifact sizes/digests. Versioned native verifier, web inventory, exact-set checks and regression fixtures distinguish pre-1.0.17 releases from the new contract. Native execution, legacy-client upgrade compatibility, complete four-distribution lifecycle and live site acceptance remain pending.

- Replace the current MSI marketing download with the existing Windows Portable EXE and bind the PHP download gate hashes to the verified release bytes when generating the root-ready site. Preserve historical GitHub releases and existing stored download records. Added archive regression assertions; live deployment and native MSI retirement remain pending.

- Revalidate focus on the freshly enumerated window after native active-window capture, rejecting a changed or unavailable target instead of returning pixels. Explicit selected-window capture still supports unfocused windows. Added deterministic focus, identity and dimension regression coverage; native execution and physical focus-transition acceptance remain pending.

- Validate individual monitor geometry and the existing 256 MiB RGBA composition budget before invoking native screenshot allocation; reject empty frozen PNG input and add geometry and lossless PNG regressions. Native tests and physical acceptance remain pending. The owner-directed MSI retirement policy now replaces the previous five-distribution requirement; packaging and website implementation are still pending.

- Bind native NSIS installer receipts to the exact pre-install transaction intent SHA-256; preserve legacy receipts as diagnostic evidence without promoting them to new startup acknowledgements. Native and Rust regressions added; full receipt authentication and exact-head CI remain pending.

- Reconcile existing NSIS handoff records after native event-loop readiness and persist separate write-once startup evidence only for an exact target with a matching observation and successful installer result. Full application health, restart and rollback remain unverified.

- Retain the original pinned Windows installer staging directory from verified download publication through launch or discard; reject directory replacement during the ready state. Native regression added; exact-head CI pending.

- Serialize mutating NSIS launcher invocations within a Windows session using a named kernel object; competing launches fail closed without modifying receipt evidence. Native claim regression added; exact-head CI pending.

- Synchronize all six desktop version declarations without changing dependencies or reusing the published v1.0.16 tag. Correct the obsolete fixed-delay preview assertion and verify each timestamp against actual decoded alternating GIF frames, including the 50 FPS ceiling. Exact-head native CI remains pending.

- Correct cumulative GIF frame timing at existing fractional centisecond rates. Preserve the 50 FPS ceiling, duplicate-frame coalescing and matching preview timestamps. Decoder regression for 24/30/50 FPS added; native execution pending.

## v1.0.16 — Published 2026-12-10 (nine assets)

Published at 01:42 UTC from `f2066712053b25b20aaa4ed76c48ada50f3573a8`. [Official release](https://github.com/bren-wp/Snapvere/releases/tag/v1.0.16). The following development notes retain their historical acceptance scope; publication does not certify physical-device acceptance.

- Use fixed-size RGBA chunks in the scaled GIF regression, explicitly rejecting trailing partial pixels and retaining all pixel assertions. Strict RustSec audit passed on the preceding candidate; exact-head acceptance remains mandatory.

- Apply the exact Windows Rustfmt correction to durable GIF finalization, retaining the original file-handle sync and all error handling.

- Apply the exact Windows/Linux Rustfmt correction to the Xcap source variant; preserve monitor identity validation and screenshot finalization behavior.

- Apply the exact Windows/Linux Rustfmt correction for the GTK overlay lifecycle change; native runtime acceptance remains required.

- Fix Linux hidden recording-overlay input shape initialization using GTK's realization-aware API, preserving click-through and drawing interaction. Require actual Linux startup and single-instance lifecycle tests on both production and Zbus 6 graphs.

- Dispatch single-instance activation on the native UI thread and strengthen real D-Bus lifecycle acceptance with event-loop readiness, callback completion, retained bus ownership and failure diagnostics. Zbus 6 production promotion remains pending.

- Keep RustSec backport resolution confined to a detached disposable worktree; preserve the no-updater policy and require locked metadata plus a clean primary checkout. The previous isolated Linux candidate passed 313 library tests and the GLib regression; production promotion remains pending.

- Correct CI source branding and Cargo-resolver lock drift after direct Chrono-to-Jiff migration; no registry package version changes. Exact-head tests pending.

- Synchronize application versions after v1.0.15 publication.
- Replace withdrawn Serde lock entries; remediate pinned CI scanner dependencies and strengthen the RustSec release gate. Exact-head security acceptance remains pending.
- Reconcile active product, deployment and acceptance documentation; historical evidence remains revision-specific.

## v1.0.15 — Published 2026-12-09 (nine assets)

Published at 16:43 UTC, source `2793685743df72c5aae4e5b3644a92cabecfe164`. [Official release notes](https://github.com/bren-wp/Snapvere/releases/tag/v1.0.15) document separation of Tauri and WinUI distribution, version-specific update notices, compatible Windows installer admission and unsigned manual packages. Linux experimental MP4/audio and representative physical-device QA remain gated. See the [immutable release history](https://github.com/bren-wp/Snapvere/releases) for v1.0.12–v1.0.14.

## v1.0.11 — Development candidate (PR #86; not published)

- Reject malformed authenticated update package collections before counting; retain signature validation.
- Bind repository inventory to its recorded Git revision and test staged-tree divergence.
- Bound native diagnostic appends when log rotation fails; extract platform capability and installed-update classification into a dedicated module.
- Correct current/legacy web archive isolation and extend structural clone audit coverage.
- Synchronize application version fields to avoid reusing the published v1.0.10 tag. Exact-head CI, physical acceptance, remaining localization/security and release gates are pending.

## v1.0.10 — Published 2026-12-05 (nine distribution assets)

Published at 07:34 UTC, tag points to `5b2d2666c0d0808c42898e558729bb7e0fa1ab62`. Historical development notes below retain their original acceptance scope.

- Add a dedicated, current-user NSIS manual upgrade package and require it in the version-specific release inventory.

- Add optional local Linux OCR, explicit searchable OCR indexing, model discovery and native text export.
- Harden web short-link lifecycle and preserve explicit sharing boundaries.
- Add MP4 target rates up to 480 FPS, accepted-frame and source-delivery counters, adaptive high-rate pacing and independent decoder regression coverage.
- Optimize contiguous full-width BGRA crops without changing partial-frame handling or privacy mask ordering.
- Align all six package and lockfile version fields to 1.0.10 after the verified v1.0.9 publication. Exact CI and native hardware acceptance pending.

## v1.0.9 — Published 2026-12-04 (eight verified distribution assets)

- Correct stale public-site CSP hash in PR #81.
- Restore root-relative license navigation across all download templates, extend the distribution regression guard, and list canonical download routes in the sitemap.
- Consolidate the hosted billing launch into one cancellation-checked opener while retaining separate scoped device proof and primary-account verification.
- Synchronize the three existing home-only Cloud vault and revocation IPC commands with the mandatory authorization matrix.
- Update download regression coverage for explicit selection, legacy isolation and verified current deployment package hashes.
- Adopt prospective proprietary source terms, align commercial installer and website notices, and preserve earlier MIT and third-party rights.
- Align current version references and consolidate documentation navigation.

## v1.0.8 — Media integrity (published 2026-12-03)

Published release: eight assets, 23:13 UTC. The implementation and acceptance notes below record historical evidence; publication alone does not certify physical QA.

- Explicit monitor selection for full-screen captures, physical geometry checks, and recorder missed-slot diagnostics; native acceptance pending.

- Shared source consistency checks for hashing, import, previews and MP4 streaming.
- Native-issued library-index continuation rejects skipped or replayed pages.
- Mixed-format 10,000-file database regression; exact-revision native execution and release acceptance pending.

## v1.0.4 — Media manager and recovery (candidate)

- Persistent grid/list layout and native database sorting, stable page boundaries, saved-media visibility and sequential display and physical filenames, with UUID-only staging identity.
- Local WebP recovery with bounded SQLite cache, content digest validation, queued visible-card regeneration and clipboard verified-handle decoding.
- Branded editor text dialog, sharing panel and capture notifications; security-sensitive OS confirmation retained pending independent consent implementation.
- Prevent overwrite of existing thumbnail files and align all version manifests. Exact-revision CI, native acceptance and publication remain pending.

## v1.0.3 — Gallery reconciliation

- Preserve loaded gallery pages when returning to an unchanged library.
- Coalesce focus and periodic revision checks, ignore superseded results, and retry transient failures.
- Add regression coverage for unchanged revisions, stale responses, disposal and recovery.
- Align all desktop version manifests; publication remains gated on exact-revision CI and package verification.

## v0.2.37 — Recording privacy and gallery recovery (candidate)

- Bind recording redaction and pause IPC to a session ID and track mask revisions accepted by the encoder. Native frame-level privacy and physical acceptance remain open.
- Preflight staged media and thumbnail identities before destructive recovery cleanup; retain the journal on conflicts.
- Consolidate historical reports, record the owner's original-code statement, and update the documentation index. No change to active license terms or release status.

## v0.2.36 — Shared media safety and documentation (preview)

- Restore idempotent gallery-index maintenance for already migrated schema-v2 databases without repeating ALTER TABLE. Preserve the existing index-upgrade regression and all user records.

- Apply the exact Windows/Linux rustfmt correction for the missing-original identity guard; no behavior changes. Recheck isolated SQLite migration and commit predicates (5/5); native acceptance still pending.

- Use DELETE-capable verified Windows file handles for committed gallery cleanup with SetFileInformationByHandle; do not reopen a pathname for removal. Defer locked files and identity mismatches. Sync pinned Linux directory entries before SQLite commit and after restore/cleanup. Linux pathname unlink and both platforms' rename races remain open; Windows durability and native CI must be verified.

- Add SQLite schema v2 with persistent native directory/file identifiers for deletion intents. Reject mismatched or legacy unverifiable identities during staging, rollback and cleanup; add replacement and legacy-journal tests. A same-user leaf race remains because rename/unlink are pathname based.
- Wait for bounded Sway IPC/output readiness before native Wayland acceptance; preserve all three real capture sessions and strict output assertions.

- Retain uncommitted gallery recovery intents when neither the original nor staged file is present, including a replaced empty media directory. Add a restart/restore regression; retain current synchronous rollback behavior for already missing files. Apply the exact Rust formatting correction reported by both native CI jobs.

- Share native bounded source opening between Free clipboard copy and Pro batch export. Decode clipboard images from the same bounded byte snapshot used for dimension checks; reject redirected or multiply linked sources, unsupported formats and oversized data. Add regression tests.
- Refresh product specifications, download and acceptance guidance, documentation index, security audit register and seven-phase roadmap. No new network access or dependencies.

## v0.2.35 — Update notification and IPC hardening (preview)

- Reject multiply linked Windows gallery media using native file-handle metadata and add a cross-platform hard-link regression. Remove the unused Home import detected by strict TypeScript CI.

- Move localized destructive confirmation into the native backend. Cancel returns without touching gallery data; confirm rechecks the selected row before deletion.
- Reuse the pinned-directory implementation for gallery deletion and recovery; require journal/gallery path agreement and reject inconsistent recovery state. The same-user leaf-entry race and cross-restart directory identity require further verification.
- Validate native PipeWire caps and mapped PCM pointers before reading.

- Restrict global shortcut changes to Settings and require explicit caller identity for all registered native IPC commands. Audit all 50 handlers, including specialized export validation.
- Reject mismatched frozen monitor IDs rather than substituting another screen.
- Validate recovery intent paths and tokens, reject redirected ancestors and use OS no-replace rename for gallery staging and restoration. Directory-handle pinning was subsequently implemented in this release; physical acceptance and leaf identity races remain outstanding.

- Strictly validate JSON media type, declared byte length and version strings in the opt-in update notification feed. Bound streaming storage to a fixed 8 KiB allocation and abort the request on completion or rejection.
- Add regression tests for malformed headers, fragmented responses at the byte limit and invalid version strings.
- Correct prerelease download links and distinguish experimental Linux native media from distributed preview capabilities. No automated installer or new network permissions.

## v0.2.34 — Desktop-only distribution (development)

- Extend the experimental Linux native audio adapter with independently validated microphone and monitor gains on the selected GStreamer mixer pads. Preserve unity gain for Free, session identity checks and pause/resume behavior. Add a native zero-gain PCM probe; public Linux MP4/audio capability remains disabled pending acceptance.

- Add separate Windows Pro microphone and system audio gain controls (0–200%, validated locally and applied before mixing on the next recording). Free retains unity gain. Public Linux audio controls and live meters are not enabled.

- Add Pro MP4 segment review with A/B bounds, repeat playback, localized controls and explicit preview-only behavior. No video files are rewritten or exported by these controls.
- Stop unclaimed WASAPI endpoints after initialization timeout, check stop inside packet draining and isolate nonfinite samples from other mixed sources.

- Add locally named Pro smart collections (saved gallery queries and categories, evaluated using the existing paginated database search) and custom export profiles (saved validated native presets), with bounded storage, explicit save/remove and all 12 UI languages.

- Pair DXGI acquisition and GPU mapping with RAII release guards; invalidate cached pixels after capture or release failure. Reuse one bounded compressed-image input buffer for sequential Pro exports, clearing initialized bytes between items and preserving the original non-overwriting export policy.

- Coalesce preview refresh bursts into one active IPC request and one latest pending request; discard revoked responses, clear renderer pixel buffers, and reject late callbacks after teardown. Keep pause-only native preview authorization.
- Reject mismatched source/crop geometry before encoder initialization and incorrect frame byte lengths before processing in both editions.

- Expand Pro batch export to eight presets with PNG 1920/3840 and original-size/1280 WebP; preserve native limits, no enlargement, atomic no-clobber writes and all 12 locale labels.
- Harden shared Windows capture: bounded initial allocation, reject missing textures and mismatched geometry/format/row pitch, propagate frame-release failures and terminate capture on duplication access loss instead of reusing stale pixels or reconnecting by coordinates alone.

- Retire all seven browser add-ons, shared source, generated packages and dedicated CI. Desktop clipboard image import remains supported independently.
- Require exactly 13 desktop release assets: six Windows packages, four Linux packages, SBOM, version-only update manifest and SHA256SUMS. Preserve exact-commit CI and unsigned prerelease verification.
- Prior releases remain immutable historical records; no browser add-on packages will ship with new desktop releases.

## v0.2.33 — Preview release verification (development)

- Address post-merge recurrence of upstream portal duplicate-frame failure with a tracked CI-only FPS capture-timer cancellation patch, checked against pinned v0.9.0; require three independent successful native portal sessions.

- Disable redundant clock scheduling in the capture-only Wayland video pipeline: debug logs showed absolute producer PTS at 115.514 s while the pipeline was only 0.194 s old. Use a fixed NULL pipeline clock and disable source clock/sync where supported; preserve recorder monotonic pacing and all real-video safety checks.

- Detach bounded Wayland source buffers outside the internal PipeWire dequeue lock; retain exact geometry, packed system-memory caps and corrupted-frame rejection. Add parent-buffer lifetime regression coverage and isolated source diagnostics.

- Pin isolated Wayland CI to upstream portal v0.9.0, including the documented fix for the exact `session already has a frame object` protocol error and initial-frame scheduling. Keep all real video acceptance assertions mandatory.

- Exercise actual repaint damage on the authorized Wayland output, independently verify both fixture phases and require both through the real portal before moving the marker. Retain three consecutive marker samples and all production timeouts.

- Discard explicitly corrupted Wayland video buffers without resetting the valid-frame deadline; require a larger negotiated producer pool and preserve strict geometry/consent checks. Establish the synthetic baseline within a bounded startup interval before moving the marker.
- Require English document language for README frontend screenshot generation and clarify screenshot provenance; installed native screenshots remain pending.

- Restore valid shell syntax for the pinned Wayland portal test backend selection; retain all mandatory assertions.
- Avoid invalidating audio device enumeration on unrelated PipeWire graph removals, while still rejecting removed enumerated devices and selected identities. Add bounded diagnostic output for isolated mixer QA failures.

- Address isolated portal buffer starvation by testing the pinned upstream xdg-desktop-portal-wlr 0.8.4 revision; require sustained real marker samples instead of accepting a single frame. Distribution 0.8.1 and physical acceptance remain unresolved.

- Bind paused render receipts to actual nonempty frame packet issuance; reject premature, stale and repeated receipts and separate native sample-to-packet and packet-to-receipt timing. Physical display latency remains unverified.

- Reconcile unsigned preview labels after successful main release workflows, in addition to the scheduled and manual audit.
- Fail draft publication on missing or mismatched GitHub asset SHA-256 digests, upload state, size or target revision; resolve the published tag to the tested commit.
- Clarify experimental Linux recording and prohibit deploying the unsigned preview manifest to the stable channel.
- Record the successful isolated Sway portal marker test for v0.2.32; physical compositor and full UI acceptance remain open.

## v0.2.32 — Release integrity (preview)

- Add isolated real Wayland portal inclusion test and session-bound browser render receipts for paused preview latency; retain live window safety gate.

- Measure preview sample latency, freeze the exact last accepted frame at pause, render binary RGBA directly and verify codec frame identity and timing against preview packets.

- Add bounded timestamped latest-frame binary preview transport and configurable annotation color, width and opacity with enforced opaque masks.

- Expand crop-local annotations with bounded cached raster spans, transactional drawing-only undo/redo, protected committed masks and real encoder/decode fixtures.

- Add experimental paused crop-local preview and native rectangular annotations/opaque masks applied to future encoder frames, independent of global Wayland window placement.

- Validate output-local redaction viewport and map mask edges outward in Rust; add headless wlroots mixed-DPI compositor geometry acceptance.

- Bind experimental Wayland logical overlay selection to validated per-output physical crop dimensions and portal video caps, with strict monitor/viewport identity checks.

- Add independent Wayland compositor output inventory and exact inward fractional logical-to-physical region mapping; retain capture gating until real mixed-DPI overlay and stream validation.

- Validate explicit portal monitor geometry and native overlay coordinates for experimental regional capture and single-monitor selection in unscaled multi-monitor layouts; reject ambiguous or scaled layouts.

- Harden experimental Wayland portal ownership, revocation, bounded paused-frame discard, stream metadata validation and teardown before file finalization.

- Add an opt-in continuous Wayland ScreenCast Portal/PipeWire video source for one full monitor, with consent-scoped remote, bounded startup and validated BGRA capture. Native compositor acceptance pending.

- Add experimental bounded fractional audio-clock drift compensation and four-hour simulations, plus native X11 framebuffer acceptance in Free/Pro and monitor-geometry checks.

- Add experimental graphical audio source selection backed by the live native PipeWire registry, settings-window-only IPC and session-scoped selection, without persisting stale serials.

- Validate experimental Linux audio selections against native PipeWire node roles and server identity; reject stale sessions and reversed roles, and retain strict Rust formatting/dead-code checks.

- Wire the experimental Rust recorder to the native AAC encoder and explicit dual-input PipeWire mixer, with bounded PCM/video-clock alignment, pause teardown, same-target resume and fail-closed audio health checks. Public capabilities remain disabled.

- Add an experimental native AAC branch to the Linux MP4 adapter, plus real PipeWire PCM-to-AAC/H.264 mux, pause/resume and missing-device regression tests. Production recorder integration remains gated.

- Add an isolated native PipeWire PCM transport acceptance test with virtual source and sink-monitor devices, explicit target selection and missing-target rejection. No audio capability enabled yet.

- Introduce an opt-in native Linux H.264/MP4 encoder using GStreamer and an anonymous output inode, with real codec/decode CI tests. It is not enabled in public packages; PipeWire audio and native acceptance remain open.
- Fix Clippy pixel conversion lint without disabling checks.

- Linux Pro export publishes from an anonymous synced inode without a replaceable staging pathname; unsupported destination filesystems fail safely. Windows named staging remains under audit.
- Reject changed capture geometry in the native xcap fallback to preserve region and redaction correctness; validate lockfile registry provenance and integrity.

- Pro export stages and syncs output before publishing without replacement, pins the selected destination and rejects multiply linked source handles. Linux and Windows native regression verification pending.

- Pro batch export continues after individual failures, returns per-capture success status and keeps failed IDs selected for retry; cancellation preserves selection.
- Open and validate source handles, reject final symlink/reparse redirection on Linux/Windows, and bound original-copy writes to the validated size. Parent directory races and crash-safe publication remain under review.

- Gate preview publication on successful quality and frontend visual checks for the exact main commit.
- Reconcile unsigned Tauri release metadata from v0.2.25 onward, including future releases, without touching drafts or the legacy channel.
- Keep all ten native packages as unsigned previews until signing and real native acceptance are verified.
- Native device QA, commercial Pro entitlement, four isolated update channels and Linux recording parity remain open.

## v0.2.31 — Shared gallery reliability and Pro export preferences (development)

- Both Windows and Linux, Free and Pro: uncropped gallery previews, lazy asynchronous decoding, safe fallback from a failed thumbnail to a registered still image, and localized unavailable-preview state. Recording files never become still-image fallback paths.
- Show localized capture dates and GB/TB media sizes in both editions.
- Pro: persist the last validated export preset locally; safely recover if preferences are invalid or inaccessible. Flag oversized images in loaded selections using the native 64 MiB / 24 MP limits. Native validation remains authoritative.
- Linux MP4, system audio, microphone and cursor compositing remain open native parity tasks; do not advertise unimplemented capabilities. Native OS visual comparison and hardware acceptance remain required.

## v0.2.30 — Pro batch workspace (development)

- Warn about known incompatible selected files before image-preset export and offer explicit deselection of incompatible loaded files. Keep hidden selection intact for native validation; no original file is deleted. Localized feedback in all 12 languages and regression coverage.

- Add native Pro batch export presets: original files, original-size PNG, PNG up to 1280 px, and lossless WebP up to 1920 px. Resize without upscaling; keep originals, alpha and aspect ratio. Reject recordings in image-only presets before any export, cap input at 64 MiB/24 megapixels per image, validate formats and use exclusive synchronized output writes. Native picker and Free gating remain mandatory. All 12 locales updated.

- Add Pro selection of captures from the last seven days, files of at least 10 MiB, and items without tags; all twelve locales supported.
- Show known selected loaded bytes and selected IDs outside the current loaded gallery, with explicit keep-loaded-only action. No disk or network scan.
- Fix inversion at the 100-item cap by freeing old loaded slots before selecting replacements. Duplicate gallery IDs no longer toggle twice.
- Guard batch export with an immediate lock; prevent duplicate export requests, batch exit and selection changes during export. Block gallery deletion while the export dialog or copy is active.
- Preserve Free workflows, native Pro gating, offline export, and all ten platform packages. CI and native QA required before publication.


## v0.2.29 — Pro Studio and release reliability (preview)

- Fix the post-merge GitHub release failure: resolve private draft releases by their authenticated release ID, verify all required files and SHA-256 coverage, and publish only the verified draft as an unsigned prerelease.
- Free remains a fully usable offline screen capture, GIF/Windows MP4 recorder, annotation editor and local gallery.
- Pro Studio now has a visibly distinct professional workspace and direct navigation to advanced recording profiles and batch operations, in all twelve supported UI languages.
- Expand Pro workflows to eight optimized recording presets (Tutorial, Presentation, Compact GIF, Webinar, Smooth 60 FPS, Maximum Detail, Social Clip and Detailed GIF) and six private custom profile slots; preserve the first three saved profiles when upgrading.
- Add Pro-only gallery batch selection of images, videos, captures from the last 24 hours, tagged items, all loaded captures and inverse selection. A compact read-only Pro Insights panel shows image/video/tag counts and loaded gallery storage. Export remains native-gated, offline and limited to 100 items.
- Linux applies GIF-only silent recording constraints instead of falsely enabling MP4/audio/cursor capture. Pro remains a separate preview edition without payment entitlement or signing.
- New releases must include Free and Pro Windows Portable/Setup EXE/MSI, Linux DEB/AppImage, browser source ZIPs, SBOM and integrity hashes; do not bypass CI or hardware QA gates.


## v0.2.28 — Free and Pro editions (unreleased; native build and QA pending)

- Publish **two separate build flavors** from one audited Tauri/Rust codebase: Snapvere Free (`com.brendigo.snapvere`) and Snapvere Pro (`com.brendigo.snapvere.pro`), without restricting any existing Free features.
- Pro adds Tutorial, Presentation and Compact GIF recording presets plus three private, locally persisted custom recording profiles, translated for twelve languages. Linux applies GIF-only safe profiles; unsupported MP4/audio paths stay disabled.
- Pro update checks are offline/manual-only until a dedicated Pro-signed feed exists; no Free installer is proposed as a Pro upgrade. No accounts, payment processing or cloud uploads are added.
- Keep robust GIF static-frame coalescing and exclusive recording-file creation tests.
- Enforce distinct Windows Portable/Setup/MSI and Linux DEB/AppImage assets for both editions in CI and release, including SHA-256 verification. No unsupported 32-bit/ARM64 label.
- **The Pro build is not yet a paid, license-enforced product**. A secure entitlement and customer delivery process require additional audited work.

## v0.2.27 — Local storage durability and distribution compatibility (unreleased, pending CI/physical QA)

- Sync newly created PNG/JPEG/WebP captures to disk before indexing them in SQLite; reject failed persistence, preserve existing media, and add regression tests.
- Sync finalized MP4/GIF recordings and reject non-regular/symlink or truncated outputs before gallery registration.
- Name new recordings using a full 128-bit UUID instead of an abbreviated filename suffix.
- Add an explicitly user-initiated Linux link to official release downloads; do not silently activate the Windows-only update feed.
- Attempt x86_64 RPM builds in Linux quality CI as private **UNTESTED** artifacts, alongside current Debian and AppImage bundles, with CPU/dependency/checksum checks. Fedora-native installation is not yet certified.
- Document x86_64 versus 32-bit x86 and ARM64 packaging limits, and strict privacy requirements for potential opt-in SFTP/HTTPS or hosted cloud integrations. Do not enable any upload/telemetry.
- Update Cargo, Tauri, npm and lockfile versions together. Production release awaits full CI and real-device acceptance; previews must not be misrepresented as signed/stable.

## v0.2.26 — Windows/Linux parity work and release-channel hardening (unreleased, pending CI/QA)

- Avoid duplicate full Windows/Linux CI builds for one commit by running quality on PRs and post-merge main, with manual branch dispatch preserved.
- Fail safely when a selected monitor is disconnected instead of silently capturing a different monitor; reject mismatched region and monitor IDs, with unit regression tests.
- Clamp recorder HUD and annotation overlay positions across mixed-DPI and extreme virtual desktop coordinates.
- Make GIF recording quality meaningful on both Windows and Linux: adjustable 480/720/960-pixel output cap and palette sampling effort, keeping quality 80 at the familiar 960-pixel maximum.
- Keep GIF quality available in shared Settings, with browser regression checks for both platforms.
- Full Windows/Linux physical QA, authenticated signing and publication remain pending.

## v0.2.26 — Windows edition channel isolation (unreleased, pending CI/QA)

- Route Tauri/Rust updates to a dedicated download guide, never to incompatible WinUI/.NET installers.
- Identify existing WinUI/.NET v0.2.4 packages clearly; preserve their bytes and hashes.
- Restrict approved release destinations and add regression checks for edition separation.
- Synchronize Cargo, Tauri and npm manifests and lockfiles. Signing, native QA and publication remain outstanding.


## v0.2.25 — responsive browser extensions and bottom-right update notices (development)

- Extend popup Chromium regression coverage to the user's 260 px narrow browser toolbar width, including minimum 40 px capture button height and horizontal overflow checks in both themes.

- Resolve Home toast collisions: the corner update notification moves up while a transient capture/action message is visible, preserving both messages without clipping or overlap.
- Report accepted browser PNG downloads as started, rather than prematurely claiming completion before the browser finishes writing the file.

- Restore normal popup width in Chrome, Edge, Brave, Opera, Vivaldi, Firefox and Safari by giving the extension document a stable preferred width instead of constraining `body` with `100vw`; polish icon/label alignment and small-window controls.
- Bump the independently versioned browser source distributions to v0.2.2 and extend real Chromium layout checks at five viewport widths in dark and light modes.
- Move the existing official first-party update alert in the Tauri Windows Home to a bottom-right in-app notification, preserve close-per-version across restarts and synchronize the Settings opt-out with Home.
- Keep version-only HTTPS update notices separate from signed installer deployment: never silently download or execute releases.
- Align all Windows Cargo/npm/Tauri versions and release gates to v0.2.25; Windows native acceptance and store-signed browser distribution remain required before production sign-off.


## v0.2.24 — secure crop boundary and gallery workflow (development)

- Fix scanline bleed at the right monitor boundary: the BGRA recorder now clips every row independently and fills out-of-bounds pixels with black instead of copying from the next row.
- Validate output size and frame offsets before accessing native buffers, with regression tests for truncated driver data, oversized coordinates, and short destination buffers.
- Fail closed when a frame cannot be safely redacted: zero incomplete pixel buffers instead of silently leaving sensitive unpixelated content.
- Add **Open capture folder** directly to the gallery toolbar using existing translations for all 12 languages.
- Keep the gallery's folder and clipboard actions together as a responsive group instead of orphaning the clipboard action on a separate row at compact window widths.
- Keep the per-capture **Show in folder** and **Delete** buttons visible on touch devices (no hover required) with larger touch targets; preserve keyboard focus and desktop hover behavior.
- Add one-click **Copy file path** to every gallery card, using the existing Home-only native IPC clipboard command and localized feedback (no new webview permissions).
- Look ahead by one SQLite result when loading each page, so **Load more** appears only if another older capture actually exists. The look-ahead row is neither rendered nor counted as loaded.
- Apply **All / Images / Videos** in the SQLite query before pagination, instead of filtering only the first 120 loaded items.
- Prevent missing older captures after deletion from a paginated gallery by adjusting the SQL offset and invalidating pre-deletion requests.
- Harden asynchronous gallery loading: newer searches and refreshes invalidate older paging tasks immediately, and stale completion handlers cannot cancel the busy state of a newer request.
- Fix a review-identified stale-closure bug: a clipboard import or recording completing after a filter change must refresh using the **current** gallery query and category, not the earlier callback's captured values. Persist a retry banner when a refresh fails but cached gallery cards remain visible. Show a localized retry action instead of a misleading empty-gallery state when loading fails. Search, tags, and older capture paging now share the same bounded query. The native IPC permits only Home and Settings, never overlay, editor, or recorder views.
- Synchronize Cargo, Tauri and npm manifests/lockfiles to development version v0.2.24.
- Keep v0.2.23 installers published until all new CI and physical Windows checks complete.


## v0.2.23 — protected recording shutdown (development)

- Defer application exit during an active MP4/GIF recording to a single worker thread, keeping the GUI event loop responsive.
- Move native screen-source and encoder adapters into `record/transport.rs`, reducing the main recorder module by more than 100 lines.
- Extract the approximately 300-line recording worker loop into `record/worker.rs` to isolate frame acquisition, audio synchronization and finalization from lifecycle controls.
- Apply consistent publisher headers to canonical browser-extension scripts and their seven reproducibly generated sets, with a new static QA gate.
- Use overflow-checked, fallible, bounded BGRA allocations for full-monitor fallbacks and recording frames (up to 45 million pixels, including 8K); clear short fallback frames to avoid retaining pixels from earlier frames.
- Request recorder stop once, wait for the final media file and gallery entry, then exit the application. Do not exit silently after a finalization timeout; retain the resident process and record the problem in local diagnostics.
- Add concurrency regression tests for shutdown worker deduplication.
- Repair the broken `npm run format` script by pinning Prettier 3.10.1 with registry SHA-512 integrity and verifying the CLI in CI.
- Add a localized **Open Captures Folder** tray action across all 12 supported languages, reusing the authorized Settings folder-opening path rather than duplicating filesystem logic.
- Keep existing v0.2.22 release assets unchanged until the new build passes all quality gates and native Windows tests.


SNAPVERE is a Windows screenshot and recording workspace published by **BRENDIGO**.

## v0.2.22 — tray-first startup and preference reliability (proposed)

- Default to quiet login startup for fresh installations and installations without an explicit startup preference. Explicit user opt-outs remain authoritative.
- Prevent Windows startup from opening the gallery when a second instance is already running. Manual launches still bring the gallery forward.
- Abort initialization if the notification-area icon cannot be created, rather than leaving a hard-to-exit invisible process.
- Move login/startup logic from the main Rust entry module into a tested startup module with pure policy and argument checks.
- Extract recording HUD, overlay and frame positioning from the large IPC command file into a dedicated Rust module without modifying the public commands.
- Add Pause and Resume recording to the notification-area menu in all 12 languages, with phase-aware disabled states and a paused tooltip.
- Bound and rotate diagnostic logs during long-running sessions, with regression tests for line-size and newline injection.
- Improve Home heading legibility by reducing overly condensed letter spacing in capture and gallery titles, based on actual CI-rendered UI screenshots.
- Preserve existing system startup configuration when an invalid persisted autostart setting is detected.
- Disable the General startup toggle while its state is loading or changing. Persist choices immediately, and restore the previous preference and system entry if a change fails.
- Keep commercial installer text synchronized with the product's startup and privacy behavior while preserving independent MIT and third-party grants.
- Native Windows 10/11, login behavior under managed profiles and exact 1:1 reference matching still require device acceptance; no new binaries are represented as published.


## v0.2.21 — safe browser PNG export and trustworthy update status (development candidate)

- Browser extensions v0.2.1 render the **clean final PNG** for download and Windows clipboard, excluding dashed crop-selection outlines and unfinished pointer strokes. The editor preview retains visible selection guides.
- Browser area/edit captures verify the **original active tab before and after the browser screenshot**. If another tab becomes active, no screenshot is opened or saved. Added deterministic concurrency tests.
- Windows Settings no longer says **"You have the latest version"** when automatic update checks were disabled and no request ran. The interface shows a distinct idle state in all twelve supported languages. Server errors clear stale version-available notices; manual checks remain available.
- Playwright checks the automatic-updates-off state and manual retry without silently opting users back into automatic polling.
- Rebuild all seven browser-specific v0.2.1 bundles from the canonical extension sources and keep optional clipboard handoff fully local.
- Does **not** claim physical Windows 10/11, native camera/microphone, exact 1:1 pixel parity, browser-store publication, Safari signed package or automatic installer updates are verified.

## v0.2.19 — official self-hosted updates, manual dependencies and stability (release candidate)

- Add public version-only update feed check (`https://update.snapvere.com/stable.json`) with no cookies, redirection, telemetry, binary download or install. Home/Settings notifications support all 12 languages, user-controlled startup checks, official-only download link and manual retries.
- Defend against malformed product/version, nonofficial URLs, oversized manifests, unexpected content types and offline server failures. CSP permits only the update subdomain for outbound fetch; unit tests and network policy enforce the exception.
- Remove Dependabot bot configuration and scheduled updater workflow; explicitly refresh npm and Cargo graphs with tests and security reviews, then delete one-shot upgrade jobs.
- Upgrade Cargo major dependencies `windows`, `rusqlite` and `base64` and compatible npm packages only when Windows compiler tests, strict Clippy and RustSec succeed; keep lockfiles/SBOM synchronized.
- Fix unhandled Settings window creation/focus errors and diagnostics log opener failures.
- Make PrintScreen reliably start area selection while Snapvere is running in the tray, show Home when the EXE is launched manually and run invisibly only for opt-in Windows login autostart. Report the actual registered shortcut, offer a one-click PrintScreen rebind, and explain Windows Snipping Tool conflicts. Avoid self-capture when hotkey is pressed with the gallery visible.
- Remove GitHub and other external website links from the application UI; preserve official snapvere.com website, license and downloads.
- Add server deployment guidance in `docs/UPDATE-SERVER.md`. No actual signed installer update is implemented without a securely generated private signing key.
- Physical Windows 10/11, audio hardware, installed package upgrade and original per-screen 1:1 QA remain unverified.


## v0.2.18 — P1 Media Foundation COM cleanup and prerelease QA (development candidate)

- Fail MP4 startup on unexpected CoInitializeEx HRESULTs; handle S_OK, S_FALSE and RPC_E_CHANGED_MODE according to COM reference ownership.
- Release successful per-thread COM initialization when MFStartup fails before the session guard exists.
- Add Windows regression tests for COM status classification.
- Fix light-mode brand tokens, dark header/toolbar overrides, violet capture-card text contrast, and invalid RGB alpha styles.
- Synchronize Settings theme changes between open Tauri WebViews via storage and native event notifications.
- Expand Playwright visual state captures for light/dark, hover, focus, disabled GIF audio, recording palette and Stop error; require fail-closed PNG reference comparisons.
- Fix native recording HUD popup/error clipping: dynamically expand a caller-restricted 58px-to-216px WebView window, anchor toolbar bottom and correct mixed-DPI centering; assert popup bounds in screenshot tests.
- Track all unverified native WebView2/DPI cases in [VISUAL-CORRECTIONS-v0.2.18.md](https://github.com/bren-wp/Snapvere/blob/11a88c8278f60dea53edba53b3a21283998ff9ad/docs/VISUAL-CORRECTIONS-v0.2.18.md) without claiming 1:1 parity.
- Verify/correct GitHub Release prerelease metadata during publication until physical Windows QA is documented.
- Correct README release status, document GitHub's 2026-11-18 withdrawal of GHSA-fc5q-39xc-vjpf without treating it as a patched version, and retain fork tests and strict npm audits.
- Update compatible npm packages: Tauri API 2.12.5, Tauri CLI 2.12.6 and Lucide 1.75.0, together with a regenerated lockfile; audit remaining Cargo-compatible upgrades on Windows.
- Fix viewer Fit-to-window clipping for huge screenshots; add pure geometry regression tests.
- Add synthetic 100/125/150/200% DPI snapshots for both themes and local-only PowerShell evidence collector for actual Win10/11 WebView2 windows.
- Replace stale write-enabled dependency refresh workflow with read-only freshness reports; expand Dependabot review policies, CI policy guards and npm/Cargo CycloneDX SBOM.
- Add release SBOM checksums; documentation: `docs/SECURITY-STABILITY-v0.2.18.md` and `docs/NATIVE-WINDOWS-QA-v0.2.18.md`.
- See [AUDIT-v0.2.18-P1-com-release.md](https://github.com/bren-wp/Snapvere/blob/11a88c8278f60dea53edba53b3a21283998ff9ad/docs/AUDIT-v0.2.18-P1-com-release.md). Native Windows acceptance remains pending.

## v0.2.17 — P1 bounded audio buffering and safe PCM decoding (published 2026-11-17, hardware QA pending)

- Bound microphone and system-audio WASAPI packet frame counts to two seconds of validated device sample rate; reject malformed oversized driver buffers before scratch allocation, while still releasing acquired packets.
- Decode PCM16, PCM32 and IEEE float32 with unaligned-safe byte-pointer reads, eliminating undefined behavior when a driver returns an unaligned sample pointer.
- Bound MP4 audio catch-up to the mixer's two-second retention capacity: refuse unrecoverable gaps instead of generating long, misleading silent audio tracks.
- Encode recoverable audio backlogs in <=500 ms blocks instead of one potentially excessive PCM allocation, preserving time ordering and existing failure-aware recording cleanup.
- Add hardware-independent Windows Rust tests for oversized packet counts, misaligned samples, audio backlog overflow/boundaries and 5.1/7.1 multichannel downmix.
- Preserve center-channel speech and side/rear surround from 5.1/7.1 Windows audio using speaker-mask-aware normalized stereo downmix; reject malformed speaker masks.
- Pin a temporarily patched, independently published `@ryotsu/picomatch@4.0.7-a` alias for build tooling to address upstream `CVE-2026-112366`; add source/provenance assertions and timed ReDoS regression tests. Replace with an official fixed release once available.
- Keep saved settings, 12-language interface, window-scoped Tauri IPC, crash-recoverable SQLite gallery and existing recording formats unchanged.
- Full physical Windows capture/audio/DPI/installer QA remains an explicit prerelease gate; see [AUDIT-v0.2.17-P1-audio-memory.md](https://github.com/bren-wp/Snapvere/blob/11a88c8278f60dea53edba53b3a21283998ff9ad/docs/AUDIT-v0.2.17-P1-audio-memory.md).

## v0.2.16 — P1 WASAPI runtime failure propagation (published 2026-11-16)

- Keep a thread-safe recorder health state for requested WASAPI microphone/system-loopback sources after initial readiness.
- Stop the capture session with an explicit error when `GetNextPacketSize`, `GetBuffer` or `ReleaseBuffer` fails, rather than interpreting driver errors as silence.
- Reject malformed non-silent audio buffers with null pointers while always releasing successfully acquired packets.
- Detect unexpectedly finished audio workers before writing frames, during pause and before final encoder flush; preserve the existing failure-aware MP4 finalization behavior.
- Keep real WASAPI silent packets legitimate; only operating-system errors and unexpected worker termination trigger the fail-fast path.
- Add hardware-independent Rust regression tests for the worker-health error state.
- Preserve 12-language localization, crash-recoverable gallery deletion, window-scoped IPC, SHA256 release checks and version identity.
- Physical Windows 10/11 audio/device-change and 1:1 visual acceptance remain unverified and mandatory for production claims.
- See [AUDIT-v0.2.16-P1-audio-runtime.md](https://github.com/bren-wp/Snapvere/blob/11a88c8278f60dea53edba53b3a21283998ff9ad/docs/AUDIT-v0.2.16-P1-audio-runtime.md).

## v0.2.15 — P1 WASAPI format validation (published 2026-11-15, prerelease)

- Modularized Windows audio capture: the sample format decoder is now in `record/audio/format.rs`.
- Reject invalid WASAPI sample rate, channel count, sample type, precision, block alignment and malformed extensible data instead of silently producing silence.
- Free the COM mix-format allocation on validation failures and propagate the error through existing selected-audio startup checks.
- Add hardware-independent Windows format parser regression tests.
- Retain all 12 UI languages, the SQLite crash-recovery journal and scoped Tauri IPC without weakening their checks.
- Acceptance pending: native Windows CI, installation QA, audio hardware tests, and measured pixel-accurate screenshots.
- Details: [AUDIT-v0.2.15-P1-WASAPI.md](https://github.com/bren-wp/Snapvere/blob/11a88c8278f60dea53edba53b3a21283998ff9ad/docs/AUDIT-v0.2.15-P1-WASAPI.md).

## v0.2.14 — P1 integrity and IPC hardening (published 2026-11-15)

- Check existing SQLite integrity before schema changes; run schema migrations
  transactionally with an explicit database schema version.
- Defer file cleanup safely when media are locked or drives are disconnected,
  retaining recovery journals while permitting the app to open.
- Normalize effective GIF recording preferences to silent while preserving
  saved MP4 audio selections; reject explicit unsupported audio combinations.
- Journal gallery deletions before filesystem staging and atomically commit SQLite
  record removal; recover pending operations safely on restart.
- Restore original capture and thumbnail on failure; avoid following links,
  unlinking directories or overwriting existing user files on rollback.
- Restrict frozen-frame PNG/RGBA, capture completion, cancel and reveal IPC to
  the capture overlay window; add allowlist checks for 28 sensitive commands.
- Reject GIF audio options and fail recorder startup when selected WASAPI
  microphone/system audio is unavailable instead of silently losing audio.
- Add failure-injection and crash-window Rust tests and version metadata for a
  future verified **prerelease**, without claiming physical Windows QA.
- See [AUDIT-v0.2.14-P1-integrity-ipc.md](https://github.com/bren-wp/Snapvere/blob/11a88c8278f60dea53edba53b3a21283998ff9ad/docs/AUDIT-v0.2.14-P1-integrity-ipc.md) for acceptance gaps.

## v0.2.13 — recording HUD recovery and localized gallery (development candidate)

- Keep the recording HUD usable after a failed Stop/Discard/Pause call so the user can retry rather than losing access to recording controls.
- Complete the catalog of 225 app-interface keys across English, Croatian, German, Spanish, French, Italian, Portuguese, Dutch, Polish, Czech, Slovak and Slovenian; translate all user-visible React screens, dialogs, tooltips, keyboard hints, privacy and About/license copy.
- Localize the native Windows tray menu and recording tooltip; propagate saved-language changes immediately to native menus and all React windows.
- Use localized date and size formatting and validate empty/missing/duplicate translations, dynamic labels, JSX text, tooltips and accessibility attributes in CI.
- Test recorder UI action retries and translated editor, viewer, gallery and overlay controls.
- Keep native recorder APIs and the Windows application identity unchanged until QA gates pass.

## v0.2.12 — recorder failure integrity (published 2026-11-15, pre-release)

- Wait for DXGI/xcap, Media Foundation, audio, encoder and frame-buffer initialization before reporting READY; return startup errors immediately.
- Propagate capture, video encoding, audio writing and finalization errors; do not register incomplete recordings.
- Attempt finalization and release native file handles even after a failure; retain both root and finalization errors.
- Add hardware-independent Rust regression tests and bump Cargo, Tauri, npm and lockfile version metadata.
- Restricted Settings Store permissions to Settings only; all capture windows now use typed, origin-checked Rust IPC snapshots and overlay audio toggle commands.
- Enforced native IPC caller window roles for capture startup, recorder controls, redact commands, gallery deletion and clipboard export; bounded redact rectangles to 32 within the active recording frame.
- Refuse startup instead of silently replacing an unreadable on-disk SQLite gallery with volatile in-memory history; display a native Windows error dialog and preserve database/media for manual recovery. Added corruption regression test.
- Fixed Rust test channel type inference (E0282) and removed the unused SQLite in-memory fallback reported by Clippy/dead-code checks.
- Added a cross-window language selector with English default and 11 optional languages; settings are validated and persisted via window-restricted Rust IPC, and capture/Settings core copy is translated.
- Removed the customer-visible LOCAL-FIRST and LOCAL LIBRARY marketing/dev labels, streamlined saved-gallery copy, simplified hotkey diagnostic wording and adjusted Settings UI for longer translations.
- Added translation catalog tests and frontend CI gate; unreviewed copy falls back safely to English.
- **Pending:** Windows CI, actual-device failure injection, tested backup/migration recovery, remaining IPC/security audit and visual acceptance. The v0.2.12 Windows preview release passed GitHub CI; physical device QA remains pending.

## v0.2.9 — premium stability candidate (unreleased)

- Split the gallery viewer into image/video/error modules; extracted Settings controls and validated preference model.
- Expanded video speeds (including 0.75× and 1.25×), added keyboard-seek accessibility, repaired corrupted volume preferences and reduced playback CPU updates to 10 Hz.
- Added keyboard precision selection: arrows move by 1 px, Shift+arrow by 10 px, Alt+arrow resizes, with tested viewport clamping.
- Split native PNG editor validation and recording pixel-processing into isolated Rust modules; improved negative-coordinate capture and truncated-driver-frame guards.
- Serialized recording startup, guarded session cleanup against stale workers and gave recordings distinct filenames.
- Recovered from blocked WebView storage and corrupt settings, rolled back failed autostart changes and handled failed save-folder dialogs.
- Added a React error boundary with a recovery screen so a component render failure does not silently blank the WebView.
- Fixed a focus/keyboard collision between the video seek slider and gallery navigation; recovered from WebView localStorage getter failures before the player mounts.
- Removed `innerHTML` from consent/download flows to reduce web-script injection risk.
- Added detailed source/permission audit evidence and verified release metadata across Cargo, npm and Tauri.
- Removed the obsolete native fs/os plugin dependencies and prepared an isolated, manually reviewed dependency lockfile refresh (including React 19 migration checks), with RustSec and npm advisory gates.
- Split gallery capture cards and empty-state views into independent components and added an AST-based dead-module reachability audit alongside TypeScript noUnusedLocals and Rust Clippy.
- Migrated the desktop design system to Tailwind CSS 4, with CSS-first tokens, explicit source paths, dark/light theme parity, updated PostCSS plugin and no legacy autoprefixer; full visual regression validation is still required.
- Addressed RustSec RUSTSEC-2026-0459 / CVE-2026-119375 by upgrading the bundled SQLite abstraction to rusqlite 0.42 and requiring libsqlite3-sys >=0.39 in every locked release, subject to passing Windows DB migration tests.
- Reduced release supply-chain exposure: prevent Git checkout from persisting write-capable credentials and install npm packages with lifecycle scripts disabled.
- Added an explicit offline-app source guard rejecting unreviewed outbound HTTP/process-launch primitives, install-time npm lifecycle scripts and hidden WebView network requests. Reviewed the only public third-party script: consent-gated Google Analytics, not the native app.
- Retired obsolete branch-specific privileged workflows for earlier 0.2.4–0.2.6 releases. The active dependency refresh remains scoped to this open PR.

**Release gate:** this version remains an unmerged candidate until Windows Rust fmt/test/Clippy, portable+NSIS+MSI, hashes and device-level acceptance are complete. The public website still serves a separate WinUI edition.

## v0.2.8 — November 13, 2026 (Tauri/Rust preview)

- Added a versioned Brendigo commercial-use installer license with an acceptance page for NSIS/MSI, matching first-party website terms and an in-app About link; previously issued MIT and third-party open-source rights remain intact.
- Reduced peak memory usage for PNG saves by encoding borrowed RGBA pixels; bounded gallery search and tag input; eliminated duplicate tag-join results in SQLite with a correlated EXISTS query.
- Bounded image clipboard decoding by source size and pixel dimensions; added a one-click Copy file path option (also Ctrl+Shift+C) for images and recordings; corrected the web download guide to reflect opt-in autostart.
- Replaced the 600 ms fixed delay during Quit with a bounded wait for actual recorder finalization and SQLite registration, reducing truncated recordings on slower storage.
- Changed Save As to stage complete image bytes in the destination directory and rename only after a successful write, preventing truncation of existing files when an export fails.
- Added a CI contract check for every frontend-to-Rust IPC command, plus an audit report distinguishing verified static checks from device-level and third-party security review still outstanding.
- Hardened website and application CI to reject public GitHub links and verify the installer license and legal navigation.
- Removed unused Tauri filesystem and operating-system plugins and corresponding webview capabilities from runtime, reducing the native IPC attack surface.

- Fixed screenshot cropping at negative virtual-desktop coordinates and monitor edges, with Rust regression coverage.
- Connected fullscreen, region and editor Save operations to persisted image format and quality settings; Save As defaults to the configured extension, recognizes JPEG and rejects unsupported extensions. Added Node unit tests.
- Preserve the overlay and annotations when export fails. Clean up partial captures and generated thumbnails on disk or gallery database errors; never delete original recorded video on indexing failure.
- Made gallery search treat literal %, _ and backslash correctly instead of unintended SQL LIKE wildcards.
- Added stable, bounded SQLite pagination and a Load more action so galleries and search results no longer silently stop at 300/500 items. The pagination cursor remains correct after deletion or refresh, with duplicate prevention and frontend unit tests.
- Kept SQLite foreign keys enabled in the in-memory fallback, preserving referential integrity of tags.
- Propagated tag query errors rather than silently losing tags.
- Restricted environment-supplied WebView2 remote debugging flags to debug builds.
- Removed CI auto-commits of generated source/images and excessive quality workflow write permissions.
- Introduced non-mutating Rust formatting, strict Clippy gating, and a working TypeScript static-analysis lint command.
- Removed old release-note claims and distinguished the GitHub Tauri edition from the separately deployed .NET/WinUI website.

**Release type:** preview, pending native Windows hardware, DPI, multi-monitor, audio, install/upgrade and pixel-perfect reference validation. The TypeScript compiler's strict and unused-symbol checks are enforced; ESLint is not yet a locked dependency and must be added separately before claiming ESLint coverage.

## v0.2.7 — November 2026

- Improved Windows global shortcut rebinding with rollback and duplicate-key validation.
- Fixed dynamic version display, shortcut preferences and accessible Settings controls.
- Hidden gallery during full-screen capture, restoring the window afterward.
- Authorized newly saved files for immediate viewing in the editor.
- Replaced the old screenshot mockup with real source-rendered application previews.
- Aligned native and website navy/violet design tokens and regenerated matching favicon, ICO, ICNS and PNG assets.
- Added a visual check that rejects black or unloaded editor previews.
- Updated README, responsive-site review and Windows release QA.

**Validation requirements:** frontend/TypeScript build, npm audit, Rust tests, formatter, Windows Portable/NSIS/MSI packaging and SHA-256 verification. New binaries are not described as signed when no signing certificate is available.

## v0.2.6 — November 13, 2026

- Moved region screenshot transfer to in-memory RGBA with PNG fallback.
- Improved failure cleanup and tests for screenshot selection.
- Updated Tauri frontend/native dependencies and real screenshot documentation.
- Published Portable EXE, Setup EXE, MSI and SHA256SUMS.txt.

## Note on the public website

The separately deployed public snapvere.com currently serves a different implementation and its routing/assets are managed independently. Repository screenshots do not certify 1:1 identity with the deployed live site.

- Optimize large galleries with a composite SQLite ordering index on `(created_at DESC, id DESC)` and retire the redundant timestamp-only index through the transactional migration; add regression coverage.
- Add an accessible **Refresh gallery** action with labels in all 12 languages; it respects the current search/filter and prevents duplicate refreshes while loading.

- Improve keyboard productivity without changing the gallery layout: **Ctrl+F / Cmd+F** focuses and selects the gallery search field; **F5** refreshes the selected category and query (only while the gallery, not the viewer, owns the keyboard). Added shortcut collision regression coverage.

- Fix Codex-reported P2 keyboard propagation bug: register Home's shortcut handler in the capture phase, so Ctrl/Cmd+F and F5 work even when a capture-card Reveal/Copy/Delete button has focus; stop native WebView hard reload in that state. Advertise both shortcuts via `aria-keyshortcuts` and regression-test capture-phase registration.

- Harden media Viewer keyboard shortcuts: plain F, Delete and arrows no longer react to Ctrl/Cmd/Shift/Alt-modified combinations; Ctrl+F/Cmd+F cannot unexpectedly toggle fullscreen, Ctrl+Delete cannot initiate deletion, and video Ctrl+C no longer hijacks text clipboard. Keep explicit Ctrl/Cmd+Shift+C for copying the registered file path with localized error messages; add regression tests.

- Harden crash-recovery of deleted media: reject a staged file replaced with a directory or symlink before restoring it into the gallery, leave the durable journal pending, and recover normally once the valid staged file returns. Add a portable restart/recovery regression test.

- Polish Viewer accessibility: modal overlay now receives initial keyboard focus, keeps Tab/Shift+Tab inside its controls, restores focus to the launching gallery card after close, and honors Escape even while the recording scrubber is focused. This changes no visible layout; add focused-dialog boundary regression tests.

## Edition package and security hardening — v0.2.28 preview

Pro adds native-only multi-selection and local batch gallery export with an
OS folder picker, a maximum of 100 registered UUIDs, exclusive destination
creation, format and symlink checks, local streaming copy and durable sync.
The existing Free executable always rejects the Pro native IPC, independent
of a modified WebView or user-configurable settings. Pro also includes its
own title and app-data identifier; it has no cloud access or activation server.

The v0.2.28 release job now builds and runs native tests for **both** editions
and stages six Windows and four Linux artifacts. The release remains a private
**draft** until actual assets, dependency inventory and SHA-256 manifest have
been checked. Only then is it published as an **unsigned prerelease**. The
legacy Free updater remains version-notification-only; Pro has no dedicated
remote updater. Fedora RPM remains internal QA-only and 32-bit/ARM64 require
new binaries, not renamed files.
