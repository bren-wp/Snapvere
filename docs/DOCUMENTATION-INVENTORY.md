# Snapvere — documentation inventory and maintenance register

## 27 December 2026 — v1.0.23 candidate

Reviewed and updated README, CHANGELOG, documentation index, current status, user guide, production acceptance, functional matrix and sharing service README for the confirmed publication baseline and receipt-history correction. Repository AGENTS reviewed unchanged; no historical evidence or license terms removed. Remaining documentation audit and live-domain checks are open.

The follow-up RustSec failure is recorded in CHANGELOG, CURRENT-STATUS, PRODUCTION-ACCEPTANCE and RUSTSEC-BACKPORTS. Reviewed the dependency policy and existing Linux D-Bus regression workflow; no public copy, user guide, branding, historical evidence or license terms changed by the security-only remediation. Exact-head tests and the remaining audit are open.

## v1.0.21 — production completion candidate (16 December 2026)

Native monitor selection and post-capture revalidation now reject ambiguous native monitor identifiers without substituting another display. A regression covers reordered, missing, duplicate and unrelated monitor identifiers. Export restart reconciliation pages by SQLite rowid and retains malformed evidence without blocking unrelated valid results; stage admission checks a bounded size, lowercase SHA-256 and nonempty identity. The 34-item two-page regression exercises malformed records and preservation. An isolated SQLite smoke test reached 32 valid candidates and retained both malformed records, all 34 journal rows preserved. Native compilation and actual Windows/Linux recovery and capture tests remain pending (Rust toolchain unavailable locally). No schema migration, automatic replay or deletion introduced.

Published [v1.0.20](https://github.com/bren-wp/Snapvere/releases/tag/v1.0.20) is the observed latest GitHub release (non-draft, non-prerelease), with all nine expected nonempty release asset names and SHA-256 metadata. Independent asset byte verification, installed execution, full physical and visual acceptance remain open. The predecessor `dca7958070bd0aa395bb56c0f7e9131a7f8f1cca` passed [Unified CI #2016](https://github.com/bren-wp/Snapvere/actions/runs/49685589831) (8/8 jobs), and the last PR #96 head passed #2015 (8/8). These are not new-candidate results. Twelve languages are active; all 24 target locales, 11 visual references, 30 phases and 30 production criteria remain mandatory. No stable publication or automatic merge is authorised.

The five desktop version manifests and lockfiles now identify v1.0.21 without changing dependencies. Candidate exact-head CI remains pending. Documentation paths have been inventoried; historical audits and screenshot provenance remain unchanged. Review of affected functional guides continues with implementation changes.

## v1.0.19 — registered deletion integrity and saved batch workspace preservation

At predecessor `82a7cc88d59bccf442abd198d904623cb81e4aa9`, [Unified CI #1986](https://github.com/bren-wp/Snapvere/actions/runs/49439099789) had six successful jobs at inspection: frontend, locked RustSec, isolated Wayland and PipeWire, and the Linux upload/Windows download probe. The latter verified identical archive SHA-256 `7bf67ea538b1131cd2f8ab096fc23a1f12c5d84a5fa01ba562bdbd4d844d53d3` and all 4096 deterministic payload bytes. No DEP0169 occurred in the three retrieved completed frontend and artifact transport logs. Native build jobs were not yet complete at that inspection.

Commit `4be681bbb82a9e30b7f96739e38337b5c2fd525f` binds new deletion intents to registered SHA-256 before any staging, for single and batch deletion. Legacy unattested records retain their existing policy. Added a native same-length altered-content regression checking gallery, source, thumbnail and journal preservation. Saved export profiles and smart collection mutations now fail closed on unreadable, malformed, oversized or ambiguous storage; retain unrecognized entries and extra fields as parsed JSON data; avoid rewriting missing removals; and count valid rather than raw rows against the 12-item limit. Four additional frontend regressions; eight of eight isolated tests passed using Node v22.16.0 with exact Git blob copies of the workspace module and test file and an extracted existing preset validator. Full repository and native execution remain pending; no claim of cross-process atomic workspace writes or complete persistent batch queue. No new dependencies, permissions, branding or database schema changes.

Added 108 draft translations (nine existing batch metadata/cancellation strings across twelve target locales) in `tools/localization-batch-actions-candidates.json` with an exact English source-bound structural regression. All 108 entries checked for nonempty values, ordering and nonidentity with English. No candidate activation, native linguistic verification or independent proofreading; 12 active locales remain.

The artifact policy regression additionally counts matched download configuration blocks, requiring exactly one explicit `digest-mismatch: error` for every download reference. A source-level JavaScript mirror of the corrected matcher accepted both actual workflow files and rejected missing, weakened and duplicated digest policy mutations (eight assertions); Python CI execution remains pending.

## v1.0.19 — artifact runtime migration

At `b357341aad9fbb4897ec9e4de6ba1626fc3f3529`, all seven workflows and all six jobs of [Unified CI #1983](https://github.com/bren-wp/Snapvere/actions/runs/49436136671) passed. Windows library suite: 351 passed, zero failed, three ignored; Linux: 333 passed, zero failed, two ignored; frontend: 223 passed, zero failed, on Linux, Windows and the frontend runner. The new user-tag cross-consumer regression passed on all three runners. npm audit reported zero vulnerabilities. The prior isolated Node v22.16.0 claim could not be independently substantiated; rely on the actual CI evidence.

Commit `09231dbed6c07695e6837ac01cf67ffb4b137442` migrated all 17 existing artifact upload references to official upload-artifact v7.0.2 and the existing release download reference to download-artifact v8.0.2, both pinned to full upstream commit SHAs using Node 24. Added explicit fail-on-digest-mismatch for release downloads and a two-job Linux-to-Windows deterministic binary transport probe to Unified CI; only the synthetic probe uses overwrite for safe reruns. Preserved existing artifact names, paths, retention, checksum checks, release authorization and permissions. Added a static regression that enforces the pinned pair and strict digest handling. DEP0169 was observed in v4 upload logs; actual warning removal and exact-head transport, package and release acceptance remain pending.

## v1.0.19 stabilization — shared gallery tag semantics

At `47093554b91e233f5ab3edff8a9d6328b0a103e2`, all seven workflows and all six jobs of [Unified CI #1982](https://github.com/bren-wp/Snapvere/actions/runs/49433269112) passed. Windows library suite: 351 passed, zero failed, three ignored; Linux: 333 passed, zero failed, two ignored. Frontend: 222 passed, zero failed, npm audit reported zero vulnerabilities. The native batch journal ownership/contention regression passed on both platforms; both batch stop regressions passed in frontend CI. Node DEP0169 remains. This evidence applies only to the predecessor revision, not physical acceptance.

Gallery insights and smart selection now share one allocation-free user-tag predicate. Favorite-only media is not counted as user-tagged; whitespace-only and malformed tag values do not qualify. Added a cross-consumer regression for favorite-only, mixed, missing and malformed tags. The exact gallery regression was subsequently verified by Unified CI #1983 on all three runners; the previously stated isolated local result could not be independently substantiated. No data migration, media mutation, dependency, localization, capability or branding change.

## v1.0.19 stabilization — batch metadata and cancellation ownership

Batch tag and favorite mutations now validate request IDs before reserving an immediate SQLite writer, then check deletion/rename journal ownership and reuse one prepared availability statement and one prepared mutation statement per batch. Added native regression for writer contention, journal ownership, unchanged gallery revision and atomic retry. File batch stop requests now use a per-operation token and suppress duplicate in-flight requests; late acknowledgements and failures cannot alter a subsequent batch. Two frontend gate regressions cover retry and stale completion. No schema migration, source media mutation, new capability, dependency or visual reference change. Exact-head and physical acceptance remain pending.

Reviewed batch metadata, native gallery journal tests, batch controls and selection tests. No public design or distribution change; measured runtime resource impact and full audit remain open.

## v1.0.19 stabilization — cancellable gallery preview recovery

Gallery thumbnail recovery now rejects cancelled active requests immediately without releasing the native serialization slot prematurely. Requests cancelled before their first microtask skip decoding; an already-running IPC retains its slot until settlement, and late errors cannot strand pending work. Added three deterministic regressions covering pre-start cancellation, active cancellation with queue saturation and late native rejection. Existing 16-pending-request default, native capability and media data are unchanged. Exact-head CI and actual WebView acceptance remain pending.

Reviewed gallery card lifecycle, preview queue and gallery paging regressions, current status, functional matrix and changelog. No visual reference, native API or distribution contract changes. Full audit and measured resource impact remain open.

## v1.0.19 stabilization — import and OCR localization

Clipboard and local media import copy now normalize runtime language identifiers through the existing allowlist before table lookup, preventing undefined or inherited object properties from replacing valid English copy. Added regression cases for unknown and inherited identifiers. Added 120 draft translations (10 live import/OCR strings x 12 target locales), with source-bound checks for ordering, nonempty translations, file formats, MP4 64 MiB limit, OCR and inactive language status. Drafts remain disabled pending linguistic and full-domain native acceptance. No native permissions, format support, branding or data changes.

Reviewed localization, import copy, OCR confidence label, existing import tests, functional matrix and changelog. No screenshot, native API or public package change. Full documentation audit remains open.

## v1.0.19 stabilization — bounded video suffix and process-exit regression

Existing MP4 suffix reads now preserve the actual file tail when a request exceeds the 2 MiB response budget, with exact Content-Range and native byte regression coverage. The recovery lock gains a cross-platform subprocess regression for exit without destructor execution, reacquisition and retention of the lock file. No source media writes, schema changes, new dependencies, capability changes or branding changes. New native CI, actual WebView playback and physical recovery acceptance remain pending.

Reviewed streaming/video.rs, recovery_lock.rs, current status, production acceptance, functional matrix, documentation index and changelog. No public UI, localization or distribution contract changed; the existing English marketing README and visual references do not require a change for these backend corrections. Full documentation and physical acceptance remain open.

## v1.0.19 stabilization — recovery lock admission and baseline reconciliation

Linux recovery lock admission now rechecks the live locked inode against the named pinned-directory entry after acquiring the OS lock, including type, empty length, permissions, single-link count and device/inode identity. A native regression exercises permission changes and replacement by a distinct empty inode. No file removal, truncation, migration, new dependency or change to Windows behavior. This is a cooperative admission check, not protection against later external unlink. Linux admission regression passed in CI #1975; physical recovery acceptance remains pending.

Updated current status, production acceptance, functional matrix, documentation index and changelog. Reviewed AGENTS.md and the pinned-directory implementation; no change to public UI, design, translation or package contracts. Other documentation and full repository audit remain outstanding.

## PR #93 — recording thumbnail retention

Reviewed recording worker and session handoff, gallery thumbnail write and recovery, existing resize algorithm, functional matrix, performance audit and changelog. Share the existing 480 px limit and retain the resized first accepted frame. Added exact RGBA regression. No new dependency, data migration, recording format or visual reference change. New native execution and measured memory acceptance remain open.

## PR #93 — native video metadata transactions

Reviewed video review and timeline storage, registered media fingerprint checks, current status, functional matrix and changelog. Reserve the SQLite writer before source and history checks for mutations; reject mismatched registered digest on review loads. Extend existing native regression fixtures. No migration or public UI change; new native execution and full acceptance remain open.

## PR #93 — capture revision validation

Reviewed the marketing admission verifier, unit fixtures, release checkout, production acceptance, status and changelog. Require actual ancestor commit and exact source trees; add three negative Git-history regression cases. No application source, user-facing README, visual reference or capture changed. Native Windows capture and independent review remain open.

## PR #93 — native media source consistency

Reviewed native source stamp, MP4 range responder, functional option matrix, current status, production acceptance, changelog and CI logs. Added Linux ctime validation and repeated Range rejection with native regression cases. Windows stamp behavior, IPC contracts, visual references, public README and user guide remain unchanged; malformed requests and changed source reads use existing error behavior. New native execution, performance measurement and full documentation reconciliation remain open.

## PR #93 — Windows marketing admission parity

Reviewed the owner-required inventory, native capture helper, marketing verifier and unit fixtures, public README, branding documentation, current status, user guide and production acceptance. Tightened the release gate to 17 Windows states and corrected stale release/candidate identity in the documentation index. Updated changelog and acceptance documentation. No reference raster, public screenshot, native application code or historical release changed. Actual reviewed Windows captures, physical QA and full documentation reconciliation remain open.

## PR #93 — release native screenshot readiness

Reviewed the failed Linux QA job 150795068777 in run 49024913788 and native logging implementation. Release-mode diagnostics are written to the isolated app-data log rather than stdout. Updated screenshot readiness and failure diagnostics without changing the product logging, screenshots or visual references. Exact-head capture and review remain pending.

## PR #93 — shared seekable GIF/WebP import

Reviewed media import, existing clipboard preview decoding, pinned directory implementation, functional matrix, user guide and status. Reused the existing bounded still-image snapshot and journal path, kept original format limits, added native regressions and updated affected documents. No new dependency or branding change. Current native marketing screenshots must be recaptured against the changed desktop tree. Native execution and full functional acceptance remain open.

## PR #93 — native screenshot provenance and raster decode

Reviewed capture script, release input and quality jobs, PNG admission and regression fixtures. Added exact combined window selection, native capture tree/version evidence and bounded full PNG decoding. No app dependency, public screenshot or reference changed. New execution and actual native images remain open.

## PR #93 — release marketing screenshot gate

Added a fail-closed release input verifier and regression fixtures; reviewed release and quality workflow integration, README image inventory and production acceptance. The actual README, original visual references and historic screenshots are unchanged pending real reviewed capture bytes. No synthetic fixtures are shipped as images.

## PR #93 — native marketing screenshot collection

Reviewed AGENTS.md, README.md, existing browser screenshot workflow, native Windows capture helper, current-product visual acceptance, production acceptance, and Linux QA build workflow. Added isolated packaged Linux capture and separate provenance; updated current status, changelog, production and visual acceptance. No reference PNG, historical screenshot or public README image was replaced with unverified evidence. Native execution, manual review and README embedding remain open.

## PR #93 — staged transaction handle lifetime

Reviewed native wrapper, receipt helpers, process regressions and Rust startup reconciliation. Updated changelog, current status, update-server and release-verification guides. Reused the existing bounded exact-file reader and directory-chain helper; no user-facing behavior or branding redesign. New native acceptance and full documentation review remain open.

## PR #93 — extracted payload directory lifetime

Reviewed native wrapper, receipt helpers, process tests and affected release documentation. Added pinned directory-chain lifetime and conservative failed-extraction cleanup; build script and branding unchanged. Native tests and physical acceptance remain open.

## PR #93 — native embedded payload admission

Reviewed AGENTS.md, the native Windows wrapper, receipt helpers, native process regressions and build script. Updated affected changelog, current status, update-server and release-verification records. Build script and original visual references remain unchanged. Full documentation and physical acceptance remain open.

## PR #93 — production web packaging discovery reconciliation

Reviewed the web packaging workflow, release identity verifier and inventory regressions. Updated the affected three-domain, update-server, release-verification, changelog and current-status documents. PR/push QA packaging and approved visual references remain unchanged. Full documentation and live deployment acceptance remain open.

## PR #93 — latest discovery preflight reconciliation

Reviewed AGENTS.md, release workflow, preflight regression, update-server guide, release-verification guide, changelog, current status and this register. Updated the affected release documentation; no visual reference, legal text or user-facing control changed. Full documentation review and native acceptance remain open.

## PR #93 — first reconciliation, 2026-12-12

Reviewed AGENTS.md, README, current status, functional matrix, roadmap, changelog, user guide, localization, update server, release verification, production acceptance, three-domain contract and this register. Updated active release identity in the affected files; removed obsolete frontend screenshots from the marketing README without deleting historical files. Updated native marker and release discovery documentation. AGENTS.md and three-domain contract remain consistent and unchanged. Full nested-document, source, visual and translation review remains open. See [current status](CURRENT-STATUS.md) for precise evidence.

Source inventory: `999f0ab75438a2f4f98b179b62d7a35b7fd27450`, 2026-12-09. Enumerated all tracked Markdown/text documentation and root license paths using the recursive Git tree (not truncated). This is a coverage register, not a declaration that all documents were read end to end. Active HTML/PHP website/help copy, JSON metadata, source comments, release assets, native screenshots and external services need separate cross-checks. Keep legal, historical and approved visual evidence immutable unless an authorized correction is explicitly documented.

## PR #92 — MSI retirement documentation scope

Updated active changelog, current status, update server, three-domain release, user guide and release verification for the versioned nine-asset inventory. AGENTS.md already records the owner-directed four-distribution policy. Historical release records and reference images remain unchanged. Other active guides and physical acceptance evidence still require complete reconciliation before release.

## Existing documentation (79 paths)

| Path | Disposition |
|---|---|
| [`.github/pull_request_template.md`](../.github/pull_request_template.md) | Updated in this documentation cycle |
| [`AGENTS.md`](../AGENTS.md) | Updated in this documentation cycle |
| [`CHANGELOG.md`](../CHANGELOG.md) | Updated in this documentation cycle |
| [`LICENSE`](../LICENSE) | Preserve legal/provenance record; substantive review pending if applicable |
| [`README.md`](../README.md) | Updated in this documentation cycle |
| [`ROADMAP.md`](../ROADMAP.md) | Updated in this documentation cycle |
| [`SOURCE-PROVENANCE.md`](../SOURCE-PROVENANCE.md) | Preserve legal/provenance record; substantive review pending if applicable |
| [`apps/desktop/public/fonts/LICENSE.txt`](../apps/desktop/public/fonts/LICENSE.txt) | Preserve legal/provenance record; substantive review pending if applicable |
| [`branding/BRAND_GUIDELINES.md`](../branding/BRAND_GUIDELINES.md) | Inventoried; full content/implementation cross-check remains pending |
| [`branding/README.md`](../branding/README.md) | Inventoried; full content/implementation cross-check remains pending |
| [`branding/UI_UX_STANDARD.md`](../branding/UI_UX_STANDARD.md) | Inventoried; full content/implementation cross-check remains pending |
| [`branding/VISUAL_ACCEPTANCE.md`](../branding/VISUAL_ACCEPTANCE.md) | Updated in this documentation cycle |
| [`branding/web/fonts/LICENSE.txt`](../branding/web/fonts/LICENSE.txt) | Preserve legal/provenance record; substantive review pending if applicable |
| [`deploy/snpv.re/README.txt`](../deploy/snpv.re/README.txt) | Inventoried; full content/implementation cross-check remains pending |
| [`deploy/update.snapvere.com/README.txt`](../deploy/update.snapvere.com/README.txt) | Updated in this documentation cycle |
| [`deploy/web-design/snapvere.com/assets/fonts/LICENSE.txt`](../deploy/web-design/snapvere.com/assets/fonts/LICENSE.txt) | Preserve legal/provenance record; substantive review pending if applicable |
| [`deploy/web-design/snapvere.com/core/disposable-domains.txt`](../deploy/web-design/snapvere.com/core/disposable-domains.txt) | Operational data/configuration; not rewritten as prose |
| [`deploy/web-design/snapvere.com/robots.txt`](../deploy/web-design/snapvere.com/robots.txt) | Operational data/configuration; not rewritten as prose |
| [`deploy/web-design/snpv.re/robots.txt`](../deploy/web-design/snpv.re/robots.txt) | Operational data/configuration; not rewritten as prose |
| [`deploy/web-design/update.snapvere.com/robots.txt`](../deploy/web-design/update.snapvere.com/robots.txt) | Operational data/configuration; not rewritten as prose |
| [`docs/AUDIT-2026-11-22-repository-wide.md`](../docs/AUDIT-2026-11-22-repository-wide.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-2026-11-26.md`](../docs/AUDIT-2026-11-26.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-2026-11-30-v1.0.1.md`](../docs/AUDIT-2026-11-30-v1.0.1.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-2026-12-01-v1.0.4.md`](../docs/AUDIT-2026-12-01-v1.0.4.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-2026-12-02-notifications.md`](../docs/AUDIT-2026-12-02-notifications.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-2026-12-03-media-integrity.md`](../docs/AUDIT-2026-12-03-media-integrity.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-2026-12-03-v1.0.6.md`](../docs/AUDIT-2026-12-03-v1.0.6.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-2026-12-03-v1.0.8-candidate.md`](../docs/AUDIT-2026-12-03-v1.0.8-candidate.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-2026-12-04-account-architecture.md`](../docs/AUDIT-2026-12-04-account-architecture.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-2026-12-04-editor-phase4.md`](../docs/AUDIT-2026-12-04-editor-phase4.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-2026-12-04-high-frame-rate.md`](../docs/AUDIT-2026-12-04-high-frame-rate.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-2026-12-04-media-manager-phase3.md`](../docs/AUDIT-2026-12-04-media-manager-phase3.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-2026-12-04-native-media-phase2.md`](../docs/AUDIT-2026-12-04-native-media-phase2.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-2026-12-04-ocr-native-increment.md`](../docs/AUDIT-2026-12-04-ocr-native-increment.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-2026-12-04-ocr-sharing-phase5.md`](../docs/AUDIT-2026-12-04-ocr-sharing-phase5.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-2026-12-04-phase9-increment.md`](../docs/AUDIT-2026-12-04-phase9-increment.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-2026-12-04-public-distribution.md`](../docs/AUDIT-2026-12-04-public-distribution.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-2026-12-04-recording-customer-report.md`](../docs/AUDIT-2026-12-04-recording-customer-report.md) | Historical evidence; retain original revision and claims |
| [`docs/AUDIT-v0.2.32-release-integrity.md`](../docs/AUDIT-v0.2.32-release-integrity.md) | Historical evidence; retain original revision and claims |
| [`docs/BROWSER-CLIPBOARD-HANDOFF.md`](../docs/BROWSER-CLIPBOARD-HANDOFF.md) | Inventoried; full content/implementation cross-check remains pending |
| [`docs/CROP-AND-GALLERY-QA-v0.2.24.md`](../docs/CROP-AND-GALLERY-QA-v0.2.24.md) | Historical evidence; retain original revision and claims |
| [`docs/DISTRIBUTION-PRIVACY-AND-TRANSFERS.md`](../docs/DISTRIBUTION-PRIVACY-AND-TRANSFERS.md) | Updated in this documentation cycle |
| [`docs/FULL-DEAD-CODE-AUDIT.md`](../docs/FULL-DEAD-CODE-AUDIT.md) | Updated in this documentation cycle |
| [`docs/FULL-SECURITY-AUDIT.md`](../docs/FULL-SECURITY-AUDIT.md) | Updated in this documentation cycle |
| [`docs/FULL-SEMANTIC-CLONE-AUDIT.md`](../docs/FULL-SEMANTIC-CLONE-AUDIT.md) | Updated in this documentation cycle |
| [`docs/FUNCTIONAL-OPTION-MATRIX.md`](../docs/FUNCTIONAL-OPTION-MATRIX.md) | Updated in this documentation cycle |
| [`docs/LINUX-PREVIEW-QA-2026-11-22.md`](../docs/LINUX-PREVIEW-QA-2026-11-22.md) | Historical evidence; retain original revision and claims |
| [`docs/LOCALIZATION.md`](../docs/LOCALIZATION.md) | Updated in this documentation cycle |
| [`docs/NATIVE-WINDOWS-QA-v0.2.18.md`](../docs/NATIVE-WINDOWS-QA-v0.2.18.md) | Historical evidence; retain original revision and claims |
| [`docs/PERFORMANCE-AUDIT.md`](../docs/PERFORMANCE-AUDIT.md) | Updated in this documentation cycle |
| [`docs/PHASE-1-EXECUTION-LEDGER.md`](../docs/PHASE-1-EXECUTION-LEDGER.md) | Inventoried; full content/implementation cross-check remains pending |
| [`docs/PHASE-2-EXECUTION-LEDGER.md`](../docs/PHASE-2-EXECUTION-LEDGER.md) | Inventoried; full content/implementation cross-check remains pending |
| [`docs/PHASE-3-EXECUTION-LEDGER.md`](../docs/PHASE-3-EXECUTION-LEDGER.md) | Inventoried; full content/implementation cross-check remains pending |
| [`docs/PHASE-6-ACCEPTANCE.md`](../docs/PHASE-6-ACCEPTANCE.md) | Inventoried; full content/implementation cross-check remains pending |
| [`docs/PRODUCTION-ACCEPTANCE.md`](../docs/PRODUCTION-ACCEPTANCE.md) | Updated in this documentation cycle |
| [`docs/QA-WAYLAND-COMPOSITORS.md`](../docs/QA-WAYLAND-COMPOSITORS.md) | Inventoried; full content/implementation cross-check remains pending |
| [`docs/QA-WINDOWS-BRANDED-CONSENT.md`](../docs/QA-WINDOWS-BRANDED-CONSENT.md) | Inventoried; full content/implementation cross-check remains pending |
| [`docs/QA-WINDOWS-DUAL-MONITOR-RECORDING.md`](../docs/QA-WINDOWS-DUAL-MONITOR-RECORDING.md) | Inventoried; full content/implementation cross-check remains pending |
| [`docs/README.md`](../docs/README.md) | Updated in this documentation cycle |
| [`docs/RECORDING-SHUTDOWN-v0.2.23.md`](../docs/RECORDING-SHUTDOWN-v0.2.23.md) | Historical evidence; retain original revision and claims |
| [`docs/RECOVERY-CATALOG.md`](../docs/RECOVERY-CATALOG.md) | Updated in this documentation cycle |
| [`docs/RELEASE-QA-2026-11-23-FREE-PRO.md`](../docs/RELEASE-QA-2026-11-23-FREE-PRO.md) | Historical evidence; retain original revision and claims |
| [`docs/RELEASE-VERIFICATION.md`](../docs/RELEASE-VERIFICATION.md) | Updated in this documentation cycle |
| [`docs/SECURITY-AND-DEAD-CODE-AUDIT-v0.2.21.md`](../docs/SECURITY-AND-DEAD-CODE-AUDIT-v0.2.21.md) | Historical evidence; retain original revision and claims |
| [`docs/SECURITY-STABILITY-v0.2.18.md`](../docs/SECURITY-STABILITY-v0.2.18.md) | Historical evidence; retain original revision and claims |
| [`docs/SECURITY-save-as-boundary.md`](../docs/SECURITY-save-as-boundary.md) | Inventoried; full content/implementation cross-check remains pending |
| [`docs/SITE-CSP-2026-11-22.md`](../docs/SITE-CSP-2026-11-22.md) | Inventoried; full content/implementation cross-check remains pending |
| [`docs/SPECIFICATION.md`](../docs/SPECIFICATION.md) | Updated in this documentation cycle |
| [`docs/STARTUP-AND-TRAY.md`](../docs/STARTUP-AND-TRAY.md) | Inventoried; full content/implementation cross-check remains pending |
| [`docs/TASK-BREAKDOWN.md`](../docs/TASK-BREAKDOWN.md) | Updated in this documentation cycle |
| [`docs/THREE-DOMAIN-RELEASE.md`](../docs/THREE-DOMAIN-RELEASE.md) | Updated in this documentation cycle |
| [`docs/UPDATE-SERVER.md`](../docs/UPDATE-SERVER.md) | Updated in this documentation cycle |
| [`docs/V1.0.13-WORKSPACE-ACCEPTANCE.md`](../docs/V1.0.13-WORKSPACE-ACCEPTANCE.md) | Historical evidence; retain original revision and claims |
| [`docs/WINDOWS-VISUAL-QA-v0.2.18.md`](../docs/WINDOWS-VISUAL-QA-v0.2.18.md) | Historical evidence; retain original revision and claims |
| [`docs/screenshots/v1.0.9/PROVENANCE.md`](../docs/screenshots/v1.0.9/PROVENANCE.md) | Historical evidence; retain original revision and claims |
| [`legal/HISTORICAL-MIT.txt`](../legal/HISTORICAL-MIT.txt) | Preserve legal/provenance record; substantive review pending if applicable |
| [`legal/SNAPVERE-COMMERCIAL-EULA.txt`](../legal/SNAPVERE-COMMERCIAL-EULA.txt) | Preserve legal/provenance record; substantive review pending if applicable |
| [`services/sharing/README.md`](../services/sharing/README.md) | Inventoried; full content/implementation cross-check remains pending |
| [`services/sharing/robots.txt`](../services/sharing/robots.txt) | Operational data/configuration; not rewritten as prose |

## New documents

- [Current status](CURRENT-STATUS.md): source and publication identity, feature/acceptance boundaries, known security issues.
- [User guide](USER-GUIDE.md): installation, workflows, troubleshooting and privacy.
- This inventory: record coverage and remaining review explicitly.

## Mandatory cycle review

For every change, inspect affected UI, IPC, native handlers, tests, settings, localization, data schema, dependencies, OS package formats and public release identity. Update the corresponding documentation, release notes, screenshots only when authentic, privacy/deployment/help instructions and feature status. Preserve historical evidence and distinguish implemented, tested, incomplete and unsupported functionality. Record exact SHA, CI run, actual device evidence and blockers before a stable release. Do not equate an inventory with content verification.


## 2026-12-11 — PR #92 targeted reconciliation

Updated active release identity in README, CHANGELOG, ROADMAP, CURRENT-STATUS, PRODUCTION-ACCEPTANCE, RELEASE-VERIFICATION, FUNCTIONAL-OPTION-MATRIX and USER-GUIDE. Reviewed AGENTS.md and the GIF encoder against the existing feature scope; branding references, historical evidence, dependency and licensing records were not modified. The new GIF cadence regression is pending native execution. Complete active documentation/website/help and screenshot parity, source-wide audit and native acceptance remain outstanding; this is not a full inventory revalidation.

## 2026-12-11 — CI #1920 remediation

Updated CHANGELOG, CURRENT-STATUS, PRODUCTION-ACCEPTANCE and this inventory for the unpublished v1.0.17 candidate and actual failed CI evidence. README, ROADMAP, FUNCTIONAL-OPTION-MATRIX, RELEASE-VERIFICATION and USER-GUIDE retain the accurate latest published v1.0.16 identity. Reviewed the existing release version gate and GIF encoder; no changes to branding, localization, user data, dependencies or published releases. Exact-head native CI and broader documentation/physical-device acceptance remain outstanding.


## 2026-12-11 — NSIS mutual exclusion

Updated CHANGELOG and CURRENT-STATUS for the existing native updater concurrency correction, actual previous-head CI evidence and current limitations. Reviewed the existing process inventory test/build integration; no public-facing option, translation, package identity, dependency or reference image changed. Full documentation and native acceptance remain open.


## 2026-12-11 — continuous installer staging ownership

Updated CHANGELOG and CURRENT-STATUS to record the existing updater staging lifecycle correction and previous-head native MSVC evidence. No new public option, package type, translation, dependency or design reference changed. Complete production acceptance remains open.


## 2026-12-11 — native startup acknowledgement

Updated CHANGELOG and CURRENT-STATUS with the existing NSIS transaction evidence correction, native Ready boundary and previous-head verification. No public option, package type, translation, dependency or design reference changed. Complete production acceptance remains open.


## 2026-12-11 — transaction-bound installer receipt

Updated CHANGELOG and CURRENT-STATUS with the existing NSIS receipt correction, compatibility policy, native/Rust regressions and previous-head evidence. Windows system bcrypt is used without a third-party dependency. No new public option, package type, translation or design reference changed. Full production acceptance remains open.
