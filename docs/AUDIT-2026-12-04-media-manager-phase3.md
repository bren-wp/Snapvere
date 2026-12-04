# Snapvere by Brendigo — Phase 3/10 Media Manager acceptance

Baseline 3823283 in PR #80. Visual, PHP/web deployment and HTTPS checks passed; unified build pending without jobs at inspection. No new confirmed failure on that exact head. Earlier gates remain mandatory.

Existing implementation retained: SQLite schema 11, FTS5, keyset gallery queries, persistent media registration SHA-256, observed digests and visual fingerprints, native import/drop/drag, streaming duplicate and move, media/create/delete journals, bounded MP4 byte-range protocol. Existing media audit is docs/AUDIT-2026-12-03-media-integrity.md.

## Current implementation
PNG/JPEG native picker and trusted native drop share import_path. Content probe is independent of extension; original handle is bounded and hashed, copied to an anonymous private temporary file with 64 KiB verification blocks, then seekable image decode and exact original-byte journal publication. PNG input ceiling 1 GiB, JPEG remains 200 MiB; 50 million decoded pixels, codec allocation limit 256 MiB, axis limit 32768. Free-space preflight reserves twice encoded size plus 64 MiB because both snapshot and pending publication may coexist; concurrent writes can still exhaust disk. The decoder may allocate internal buffers; this is not a measured total memory ceiling. No original file changes. GIF/WebP and Windows MP4 fallback unchanged. Test actual PNG/JPEG originals, truncated input, content/metadata and digest. Rust integration pending; no physical >64 MiB PNG or 10k mixed-library acceptance yet.

## Option and evidence matrix
| Option | Current handler | Status / acceptance |
|---|---|---|
| Grid/List/Details | Home gallery renderers | Existing; full UI/large gallery acceptance pending |
| Favorites/Tags | SQLite metadata handlers | Existing; full acceptance pending |
| Smart/Manual collections, saved searches | db/collections.rs, db/manual_collections.rs | Existing; acceptance pending |
| Search/filter/sort/group | db/search.sql, gallery_page_sorted | Existing; grouping completeness and scale pending |
| Multi-selection/context/properties/open/edit | Home, gallery_helpers::media_path | Existing/partial; acceptance pending |
| Rename/copy/move/duplicate/export | gallery_delete, media_copy, media_journal | Existing journal paths; disk-full/crash/physical cross-volume acceptance pending |
| Delete/restore | gallery_delete, media_recovery | Existing recovery; complete recycle-bin UI pending |
| Native drag and drop | media_drag | Existing; native physical acceptance pending |
| PNG/JPEG import | media_import::prepare_still, register_still | Updated; seekable_import_preserves_png_and_jpeg_original_bytes, seekable_import_rejects_truncated_png added; CI not verified |
| GIF/WebP/MP4 import | media_import::decode_media | Bounded existing; large video import and Linux MP4 pending |
| UUID and SHA-256 | begin_media_intent, finish_media_intent | Existing; legacy baseline not silently replaced |
| Exact/visual duplicates | media_index, media_duplicates, visual_index | Existing paged indexing; full-group UI/background indexing pending |
| Thumbnail/preview | gallery_helpers::recover_preview, streaming/video | Existing bounded cache and MP4 ranges; large preview rebuild pending |
| 10k actual mixed media, 100k+ scale | native performance acceptance | Not executed in this cycle |

Do not merge or publish until all applicable gates pass. No dependency change, branding change or production data mutation.

Isolated local benchmark (Python/Pillow/FFmpeg and SQLite 3.46.1, temporary test directory; no application database or user files touched): 10,000 separately encoded and decoded physical fixtures, 2,499 each PNG/JPEG/WebP/GIF plus four H.264 MP4 clips. Every SHA-256 distinct. Total encoded bytes 7,118,501; generation and decoding 14.144 s; SQLite inserts + commit 0.347 s; first 120 rows median 0.283 ms; trigram FTS query returning 100 matches median 0.739 ms; all 10k keyset rows visited exactly once in 0.029 s. Test re-created a subset of schema and equivalent SQL from db.rs/search.rs; not executed through Rusqlite or native app. Separate simplified 100,000 metadata-only rows: insert+commit 3.163 s, keyset traversal 0.193 s, FTS 100 matches median 0.778 ms. Tiny synthetic fixtures are valid distinct media, not a representative production/user library or endurance/physical decoder proof. No renderer scroll, RAM, batch export, crash/power-loss or native encoder/decoder performance measured. All earlier phase gates remain.

- Full-library indexing progress: count the gallery once per explicit scan, retain total and completed count in the native continuation, and read subsequent pages via the existing indexed UUID keyset query. Every new scan has a unique generation ID, so a replay from a previous scan at the same revision and ID cannot advance the current one. Gallery revision, exact cursor, one-use continuation and final progress checks retained; persistent observations remain separate from registration-time attestations. No automatic deletion. Updated Rust regression and renderer IPC fixture. Isolated Python SQLite in-memory metadata-only benchmark with 100,000 distinct IDs and 32-row pages: old repeated total/prefix count + keyset 5.5976 s, single count + keyset 0.0475 s; both visited all 100,000 IDs. This is query-overhead evidence, not native end-to-end file hashing/indexing performance. New native tests not yet run. No schema migration.

- Duplicate pagination repair: native cursors now bind the exact reference UUID and comparison mode in addition to digest and gallery revision, rejecting accidental cross-reference (even equal content) and cross-mode continuation. Native completion rejects out-of-range or no-progress pages. Renderer retains cumulative checked/unavailable/match counts with a bounded current-page list, rejecting skipped/replayed/inconsistent pages and preserving the incomplete warning after an unavailable earlier page. Rust continuation regression and three Node unit tests added to CI. Native/full renderer CI pending; no claim of authenticated or one-use duplicate cursors, full group browsing, automatic background scans, deletion or complete phase acceptance.
