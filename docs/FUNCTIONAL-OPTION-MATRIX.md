# Snapvere — functional option matrix (initial source review)

Baseline: v1.0.5 (`6c4f34583cb3753517d8ec93746e0454ce439121`), released 2026-12-03 04:28 UTC. All seven post-merge workflows passed; PR #76 native suites passed 224 Windows and 211 Linux tests, with 2 and 1 ignored respectively. Status denotes source presence, not native acceptance. Existing post-merge workflow success is not proof of every option. This is a partial matrix, not the complete application audit.

| Option | Current evidence / handler | Status | Required acceptance |
|---|---|---|---|
| Capture / clipboard / editor registration | commands.rs: save_to_gallery, notify_gallery_registration | Present | Actual Windows/Linux files, live gallery |
| MP4/GIF registration | journal_finalized_recording, register_media | Present | Real device long recording, crash recovery |
| Persistent identity and names | db.rs: reserve_media_name; UUID; media_journal.rs | Present | Restart, collision, mixed formats |
| Configurable naming templates | schema v6, Settings-only persistent validated template with required sequence and optional UTC date | Changed; native CI pending | restart, collision, migration, native Settings acceptance |
| Registered SHA-256 | schema v4 media_integrity, finish_media_intent, check_media_digest | Changed, CI pending | migration, same-size modification, reopen, duplicate/move/rename |
| Grid/list | galleryPaging.ts, Home.tsx | Present | Native view and persistence |
| Details view | persistent third layout with actual format, exact byte size, registered path and existing metadata/actions | Changed; frontend/native visual CI pending | layout persistence, small and large displays, visual acceptance |
| Favorites / tags | db.rs set_favorite, add_tag, gallery_page_sorted | Present | Cross-page, restart |
| Smart/user collections | schema v8 durable smart filters and UUID-backed manual collections with atomic membership and full-library SQL paging | Changed; native CI pending | native creation, membership, restoration, migration/reopen and visual acceptance |
| Search | schema v5 FTS5 trigram indexes for names/tags, literal LIKE fallback | Changed; native CI pending | migration, rename/tag/delete, short and wildcard queries, full-library pagination |
| Sort/filter | gallery_page_sorted | Present | stable cursor, 10k actual files |
| Multiselect / batch | pro_selection, pro_export_batch, atomic batch tag/favorite changes and per-file journaled batch duplication, journaled same- and cross-volume move (source recovery copy retained) and native-confirmed group removal, with operation-specific stop between files (1–100 IDs) | Changed; current native CI pending | cancellation during long individual I/O, retained-copy purge/restore lifecycle and physical cross-volume acceptance |
| Rename/move/duplicate | commands.rs, media_journal.rs | Present; fingerprint check added | source tamper, collisions, interruption |
| Copy/export/properties | gallery_helpers.rs, pro_batch.rs, MediaActionsDialog | Partial review | all operations and real metadata |
| Filesystem import | native home-only picker, bounded validated PNG/JPEG/WebP/GIF and Windows MP4 up to 64 MiB, original-byte journal registration | Partial; native CI pending | Linux MP4, large video streaming, native picker and OS drop acceptance |
| Exact/visual duplicates | home-only SHA-256 comparison and decoded first-frame RGB similarity for PNG/JPEG/WebP, schema v10 full-library keyset indexing with observed SHA-256 distinct from registration attestation and candidate-group counts, visual cache generation, bounded paginated candidate comparisons and explicit incomplete counts | Changed; current native CI pending | physical mixed-media scan, threshold calibration, indexed candidate optimization, external mutation tests |
| Quarantine and restore | db.rs, gallery_delete; Linux restore; Windows parity not established | Partial | OS parity, restore collision, old snapshots |
| Native drag-in / drag-out | native home WebView Enter/Leave/Drop events and visual hover, bounded file import; registered-ID copy-only Windows Shell / GTK URI drag, multi-selection | Changed; current CI pending | real Explorer, GTK X11/Wayland drop targets, cancellation, external source safety |
| Thumbnail cache / MP4 | recovered_previews, recover_preview, platform capabilities | Partial | >64 MiB video, corruption, Linux parity |
| Image viewer and video controls | Viewer.tsx, VideoStage.tsx, viewerKeyboard.ts; native token-bound MP4 range protocol (2 MiB response cap) | Changed; native CI pending | 800% zoom, real multi-GiB playback/seeking and WebKit/WebView2 compatibility |
| Storage recovery | media_journal, pending_deletions, pending_renames | Retained-source catalog and verified recovery export passed v1.0.5 native regressions; complete-stage recovery added, new CI pending | power loss, disk full, large files, cleanup lifecycle |
| Free local / Cloud | edition.ts always enables local studio; separate optional PHP Cloud API/dashboard with invitation activation, token rotation, managed entitlement, quota, upload/list/download/delete; disabled without private storage | Changed; current CI pending | production hosting, billing, self-registration, account recovery, automatic reconciliation, gallery restore and scheduling; explicit resumable upload and verified desktop download added |
| Cloud operator administration | Named HTTPS operators, viewer/support/billing/admin roles, invite-only unpaid enrollment, atomic recent account history, manual quota/expiry, suspend/resume without deletion | Prior admin panel HTTP CI passed; amended role/enrollment tests pending | MFA, email/password identity/recovery, immutable audit, billing operations and production deployment remain open |
| Localization | quality.yml checks 12 locales; target 24 | Partial | complete translations and native screenshots |
| Full source and clone audit | quality.yml audit scripts | Open for revision | actual CI artifacts and manual findings |
| Release | v1.0.5 published with eight assets; v1.0.6 candidate | Pending | exact-commit acceptance and verified downloads |

An executed local SQLite 3.46.1 SQL prototype generated 10,000 physical PNG files, checked all IDs and actual file sizes through keyset pages, passed search/rename/tag update/delete/VACUUM, SHA-256 candidate priority and persistent naming checks (3.114 seconds). The new native Rust test creates 10,000 physical PNG files and validates real database pagination and file sizes; it passed on Windows and Linux in run 47016832982 (revision f5b8691). This is not a full native gallery UI, mixed media or hardware acceptance. Full source review and new package verification remain open.
