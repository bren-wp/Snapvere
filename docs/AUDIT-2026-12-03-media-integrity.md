# Snapvere — media integrity audit, 2026-12-03

## Observed baseline
- main: 589662de714352a8dcb9f5d18c668e42cbb66e8f; merged PR #75; no open PR at inspection.
- v1.0.4: eight published assets; 2026-12-02 23:44:53 UTC.
- Seven successful push workflows: quality 46988771919, native differential 46988771878, screenshots 46988771908, update authentication 46988771990, release channel 46988772009, web packages 46988771896, release 46988771901. These are baseline results only.
- Inventory: 51 Rust files and 82 TypeScript/TSX files. Reviewed primary DB, journal, command, gallery paging, edition policy, selected CI and competitor README. Full line-by-line audit remains open.
- RvgeShot README describes Windows recording, gallery/tag search, 800% zoom, and planned private hosted sharing; license is TBD. No competitor code copied.

## Change and rationale
The pending-media digest was previously retired with the journal. Schema v4 stores the original verified SHA-256 in a separate indexed table in the same SQLite transaction as registration. Existing records are not overwritten or assigned an unverified baseline. Verify, duplicate and relocate compare current bytes against registered digest when present. Linux quarantine metadata preserves the digest; legacy snapshots without it restore without a fabricated digest. New regression tests cover v3 migration, registration retry and recovered media. Existing capture name and edition behavior remain unchanged.

## Limits and required evidence
- Native Rust compilation, formatting, Clippy, Windows/Linux device tests, physical crash tests and package acceptance have not run in this execution environment. CI for the new revision is required.
- Existing legacy records can still return their current digest but are not historically attested. Do not equate this with tamper verification. Existing local DB is not an independent authenticated trust anchor.
- Existing file size and preview limits remain; no arbitrary cap was removed without an audited streaming alternative.
- Full functional matrix, 10,000 actual files, complete 24-language review, full security/dead code/semantic clone audit, genuine English screenshots and hosted Cloud remain incomplete.
- Keep one active PR. Do not merge or publish until acceptance. Do not claim that existing baseline workflow results validate schema v4.
