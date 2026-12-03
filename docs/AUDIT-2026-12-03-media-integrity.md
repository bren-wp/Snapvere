# Snapvere — media integrity audit, 2026-12-03

## Observed baseline
- main: 589662de714352a8dcb9f5d18c668e42cbb66e8f; merged PR #75; no open PR at inspection.
- v1.0.4: eight published assets; 2026-12-02 23:44:53 UTC.
- Seven successful push workflows: quality 46988771919, native differential 46988771878, screenshots 46988771908, update authentication 46988771990, release channel 46988772009, web packages 46988771896, release 46988771901. These are baseline results only.
- Inventory: 51 Rust files and 82 TypeScript/TSX files. Reviewed primary DB, journal, command, gallery paging, edition policy, selected CI and competitor README. Full line-by-line audit remains open.
- The competitive reference README (see root SOURCE-PROVENANCE.md and FEATURE-MATRIX.md) describes Windows recording, gallery/tag search, 800% zoom, and planned private hosted sharing; license is TBD. No competitor code copied.

## Change and rationale
The pending-media digest was previously retired with the journal. Schema v4 stores the original verified SHA-256 in a separate indexed table in the same SQLite transaction as registration. Existing records are not overwritten or assigned an unverified baseline. Verify, duplicate and relocate compare current bytes against registered digest when present. Linux quarantine metadata preserves the digest; legacy snapshots without it restore without a fabricated digest. New regression tests cover v3 migration, registration retry and recovered media. Existing capture name and edition behavior remain unchanged.

## Limits and required evidence
- Native Rust compilation, formatting, Clippy, Windows/Linux device tests, physical crash tests and package acceptance have not run in this execution environment. CI for the new revision is required.
- Existing legacy records can still return their current digest but are not historically attested. Do not equate this with tamper verification. Existing local DB is not an independent authenticated trust anchor.
- Existing file size and preview limits remain; no arbitrary cap was removed without an audited streaming alternative.
- Full functional matrix, 10,000 actual files, complete 24-language review, full security/dead code/semantic clone audit, genuine English screenshots and hosted Cloud remain incomplete.
- Keep one active PR. Do not merge or publish until acceptance. Do not claim that existing baseline workflow results validate schema v4.

## Follow-up CI remediation and search

PR #76 run [47012673625](https://github.com/bren-wp/Snapvere/actions/runs/47012673625) reported frontend release-version gate failure and Windows/Linux rustfmt failures; native PipeWire and Wayland jobs passed. The two rustfmt differences from the Windows log were applied. All six application version declarations are synchronized to 1.0.5 (no dependency checksum edits). Schema v5 introduces transactional FTS5 trigram name and tag indexes, with literal LIKE fallback for short, wildcard and non-ASCII input. Indexes track insert, rename and deletion; stable media IDs survive VACUUM. The new Rust test creates 10,000 genuine generated PNG files and exercises paginated DB queries. An independent SQL prototype is verified by the later run below; it is not Rust or UI acceptance. Native CI for the new revision remains pending.

## Native local image import and brand-gate remediation

Run [47013323894](https://github.com/bren-wp/Snapvere/actions/runs/47013323894) confirmed the version gate now accepts v1.0.5. Frontend failed the existing brand scan because the audit contained a competitor identifier. The reference now points to the existing approved root provenance records; no CI gate was weakened. Both web workflows and PipeWire/Wayland jobs reported success before the next change. Added an explicit home-only native picker for PNG, JPEG, WebP and GIF, bounded decoding, original-byte preservation and journal-backed registration. The picker never accepts renderer-supplied paths; cancellation makes no changes. Added 12 existing-locale labels and format regression tests. MP4 import, drag/drop, mixed-media UI acceptance and the remaining 12 locales are not complete. New-revision CI is required.

The remaining Rust formatting difference reported by Windows job 143936456901 in the 10,000-file regression test was corrected exactly as emitted by rustfmt. The same run's RustSec audit passed. Both native builds stopped before compilation because of formatting; they are not acceptance evidence.

## Exact duplicate detection and CI follow-up

Run [47013876320](https://github.com/bren-wp/Snapvere/actions/runs/47013876320) passed frontend/brand, RustSec, PipeWire and Wayland. Windows and Linux stopped at one rustfmt difference in commands.rs; applied the exact logged correction. New home-only duplicate lookup compares current SHA-256 bytes of the selected file against up to 32 indexed same-size candidates (16 GiB total candidate read budget), prioritizing matching registered digests. Missing, changed or unreadable candidates are not counted as matches. Results include candidate, checked and unavailable counts; partial scans are explicitly labeled. Original files are never modified or deleted. Preview recovery now rejects a source differing from its persisted digest. Native verification of this revision and visual duplicate detection remain open.

## Naming and bounded MP4 import

Schema v6 adds a separate durable filename template without resetting the existing sequence. Native validation allows ASCII letters, digits, hyphens and underscores, one optional `{date}` (UTC) and a required final `{seq}`. All existing media reservation callers use the same generator. The Settings-only IPC and localized control persist the template; existing filenames are not renamed. Regression coverage includes reopening, invalid path templates and returning to the default. Windows import additionally uses the existing bounded Media Foundation decoder for original MP4 files up to 64 MiB, without fabricating dimensions or transcoding. Linux MP4 and larger streaming import remain open. No native result is claimed for this revision.

## Executed independent SQL acceptance and Details view

Local Python SQLite 3.46.1 prototype executed successfully: generated 10,000 physical 4×4 RGBA PNGs, migrated populated name/tag trigram tables, paginated all 10,000 unique IDs with actual file-size checks, verified case-insensitive name and tag search, renamed and retagged, ran VACUUM and deletion, verified a copied file's SHA-256 and priority in the 32-candidate query, persisted a custom naming template and reopened the DB without resetting the sequence. Elapsed 3.114 seconds including file generation and cleanup. This reproduces the SQL design independently; it does not execute the Rust/Tauri app, native codecs, physical-device tests, or mixed-media UI. The Details layout now exposes format, exact byte size and registered path alongside existing name, dimensions, date, tag and action controls; preference is persisted and regression coverage added. Run 47015749909 passed frontend/brand, PipeWire and Wayland, but Windows stopped at two rustfmt differences in media_duplicates.rs; both applied verbatim. Native builds and release acceptance remain unverified.

## CI compilation fix

Run [47016205131](https://github.com/bren-wp/Snapvere/actions/runs/47016205131) passed both rustfmt gates, frontend/brand, RustSec, PipeWire and Wayland. Linux reported 128 passing JS tests. Native compilation failed on both OSes with E0277: rusqlite 0.43 does not implement FromSql for u64. Read SQLite COUNT(*) as i64 and use checked conversion to u64 at the domain boundary. No test or warning policy was changed. Native compilation and tests must be rerun.

## Bounded visual similarity

Added a home-only read-only still-image comparison, independent of file size or extension equality. Reads verified original bytes (32 MiB per item, 256 MiB total candidate budget, 32 newest supported candidates), checks registered SHA-256 when available and decodes the first frame with the existing allocation limits. Compares 16×16 RGBA thumbnails composited onto white, requiring aspect ratios within 5% and mean absolute RGB difference at most 12/255. Reports possible matches, checked/unavailable counts and incomplete coverage; never deletes originals. Native regression tests cover color distinction, resized same-content images and aspect ratio mismatch; threshold accuracy and native UI acceptance remain open. No new dependencies or paid local gates introduced.

## Durable smart collections

Schema v7 moves the existing 12 smart-filter slots to SQLite (name, literal query and supported category), with one-time transactional migration of the previously validated WebView catalog. Legacy localStorage is retained and a persistent migration marker prevents deleted collections from reappearing after restart. Invalid or duplicate entries fail atomically. The home-only native IPC returns the committed catalog; the existing workspace control awaits persistence and exposes failure rather than clearing the name on failure. Existing export profiles stay unchanged. Native tests cover reopen, one-time migration, failed migration rollback and duplicate/invalid input. Manual media membership collections and native CI remain open.

## Atomic batch metadata changes

Added a common native batch metadata module used by both individual favorites and batch tag/favorite changes. Validates unique bounded selection (1–100 IDs), tag length/control characters and all registered, non-pending members before mutation; commits all tag changes together or rolls them all back. Group operations alter metadata only, never original files. New localized Home batch controls await actual native completion, retain selection, show errors and refresh the gallery. Tests cover idempotence, removal, missing/duplicate ID rejection and rollback. Native acceptance remains pending; group filesystem operations are not completed by this change.

## Frontend fixture contract and previous native evidence

Run 47017617134 failed the screenshot fixture before Home rendered: the preview transport returned null for the newly added collection-load command. Updated only test transport to model the new IPC contract and added explicit smart-collection create/duplicate-error/delete and batch metadata UI assertions. Production Home rejects a malformed catalog response. These screenshot fixtures are Chromium UI tests with simulated IPC, not native database evidence. On earlier revision f5b8691, run 47016832982 confirmed Windows native tests, Clippy and package job success, Linux native tests, Clippy and real Linux H.264 MP4 encoding/decoding success. Linux package build was still running when inspected. Those results do not certify the newer collection/metadata revision.

## Manual collection membership and confirmed previous native evidence

Schema v8 adds user collections with native UUID IDs, names, up to 100 collections, counts of currently registered media, and atomic add/remove membership for up to 100 selected IDs per operation. Membership is independent of path and deliberately survives temporary loss of a registered media row (including quarantine), remaining dormant until the same ID is restored; deleting the collection explicitly cascades only its membership metadata. No file removal or rename is performed. Gallery SQL applies a bound collection ID before paging, with existing search and sort behavior. The localized Home panel creates, opens, removes, assigns and unassigns selections; smart-filter saving is disabled for a manual filter rather than misrepresenting it as a valid smart definition. Regression tests cover invalid mixed membership rollback, restore with the same ID, keyset paging, reopen and collection deletion retaining media. Native acceptance of schema v8 remains pending. Earlier exact revision f5b8691 run 47016832982 completed all six quality jobs successfully; Windows logged 208 passed/0 failed/2 ignored and Linux 195 passed/0 failed/1 ignored in default Rust suites. Both logs explicitly report gallery_pages_ten_thousand_real_png_files, FTS5 migration and exact candidate tests as ok. Windows and Linux packaging jobs completed successfully. These results do not certify new commits.

The frontend policy job 143953302059 failed an obsolete source assertion requiring the retired WebView collection save/delete calls in Home. Updated the assertion to require the replacement frontend calls, registered native handlers, SQLite transaction and migration marker, and added corresponding manual membership/batch checks. The old legacy-reader and export-profile checks remain. Chromium mock IPC now explicitly exercises manual collection creation, assignment, unassignment and deletion while retaining selected media; no native acceptance claim is made for this fixture.

Applied the five exact rustfmt corrections reported by Windows job 143953302080 for the smart-collection and batch-metadata modules. The equivalent selection-size macro in the new manual collection module was normalized as well. Formatting remains a mandatory CI gate; no new native acceptance result is claimed.

## CI follow-up for manual collection pagination

Run [47018686606](https://github.com/bren-wp/Snapvere/actions/runs/47018686606) passed frontend/brand, RustSec, PipeWire and Wayland. Both native jobs failed on a single rustfmt difference in the collection paging parameter list. Applied the exact emitted correction, reverting the unnecessary manual line wrap. Screenshot run 47018686617, web packages 47018687068 and live HTTPS 47018686666 also completed successfully. Native compilation and tests for the collection revision still require a successful rerun.

## Paginated exact and visual comparison

Removed the first-32-only coverage restriction without increasing per-request memory or byte budgets. SQL candidate selection supports offset continuation in deterministic order; each continuation binds the gallery revision and current reference SHA-256 and rejects changed state. Each request reports actual checked/unavailable counts and current-page matches, with a localized next-batch control. No global complete-match claim is made; unavailable sources remain unverified and external candidate mutations between requests remain possible. Added SQL paging regression coverage and continuation validation tests. Persistent visual indexing and real-media calibration are still required; native CI pending.

## Persistent visual fingerprint cache and group duplication

Schema v9 stores algorithm-versioned 16×16 RGB fingerprints and aspect ratio by registered media ID and verified SHA-256. The comparison still reads and hashes actual original bytes before reusing a fingerprint; it does not establish a legacy integrity attestation, skip content verification, or advance gallery revision for derived cache writes. Changed digest misses the cache; deletion cascades derived rows. Native regression tests cover reopen, changed digest and deletion. This is lazy caching during scans, not a fully precomputed library index. Extracted the existing streaming, SHA-256-verified and journal-backed single duplicate operation into a shared native module. Batch duplication validates 1–100 unique canonical IDs, holds the same operation guard, reports per-file completion and keeps failed IDs selected. Each completed copy has independent durable registration; the batch is not all-or-nothing and has no cancellation control yet. No original file is removed or overwritten. Exact-revision native acceptance pending.

## Batch move and UI failure-path fixtures

Extended the shared file-operation module with same-volume batch move (Windows/Linux), selecting one destination via native folder picker and retaining the existing per-file relocation journal, digest, collision and identity safeguards. Cancellation of the destination picker returns without changing media or selection. Individual failures are reported without claiming group atomicity; failed IDs remain selected for retry. The existing per-item report helper is shared by export, duplicate and move. Chromium fixtures exercise duplicate partial failure/retry and move cancellation/partial failure/retry. These are fixture-level assertions, not native execution results. Cross-volume relocation, group deletion and active operation cancellation remain required.

## Executed CI and SQLite fingerprint verification

Run 47020285896 at revision 33b85425 completed all six quality jobs successfully, including Windows and Linux package builds. The default Rust suites logged 213 passed/0 failed/2 ignored (Windows) and 200 passed/0 failed/1 ignored (Linux); both explicitly passed the 10,000-physical-PNG gallery regression, transactional batch metadata, smart migration rollback/reopen, and manual membership restoration. These results precede the new visual-cache and batch-file changes. Independent Python SQLite 3.46.1 regression executed against the new fingerprint DDL and UPSERT/lookup SQL: 10,000 derived rows persisted and were read after reopening, digest mismatch invalidated reuse, replacement and invalid-input constraints worked, and deleting media cascaded the derived cache. PASS in 0.293 s. This is a SQL test, not a physical-image or native Rust acceptance test. Applied both exact rustfmt corrections from Windows job 143963169002. Current native build and visual fixtures still require completion.
