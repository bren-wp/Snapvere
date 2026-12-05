# Snapvere — Full dead-code audit (in progress)

Baseline: `84e9970530cdcc79c579e93b58726070106896c4`, 2026-12-04. [Frontend CI job 145314005668](https://github.com/bren-wp/Snapvere/actions/runs/47410871248/job/145314005668), completed successfully: 521 tracked files / 411 source-config files; 119 production TS/TSX modules plus one shared JS reachable; 69/69 Rust modules reported reachable; 349 structural clone files scanned, 3 cross-file candidates, 0 Python parse failures; 108/108 frontend/native IPC commands and 108 origin checks; npm audit reported 0 vulnerabilities. This evidence covers automated checks only. Native Windows/Linux jobs had reached package build, not completed at inspection. Physical hardware unavailable (both connected devices offline). No proof of semantic equivalence, complete absence of dead code, comprehensive security, or physical acceptance.

Phase 02: PARTIAL. The import/module graph passed; no removal is justified by reachability alone. Compiler checks, dynamic imports, feature-specific paths, FFI callbacks, PHP routing, CSS/assets and runtime coverage require separate classification. No production code removed in this increment.

## v1.0.10 post-merge audit increment (2026-12-05)

Evidence baseline: merge `47d3b2d9d1bddd75d99fbd5a9e45d38cfe4f18e8`, [quality run 47442231828](https://github.com/bren-wp/Snapvere/actions/runs/47442231828), frontend job 145422637765 and successful native Windows/Linux jobs. Inventory: 559 tracked files, 440 source/config; 128 desktop TS/TSX modules and one shared JS reachable, 71/71 desktop Rust modules reachable, strict TypeScript unused-symbol checks and native Clippy passed. Structural clone scanner: 367 files, one cross-file candidate, zero parse failures. Candidate content not reviewed; do not infer semantic equivalence or delete it solely on this evidence.

DEAD-WEB-001: previous desktop-only reachability checks omitted PHP Cloud entrypoints and attached browser scripts. New `tools/check_cloud_modules.py` separates seven HTTP and two CLI entrypoints, verifies private PHP HTTP denial and literal same-directory includes, and rejects unclassified PHP modules or unattached browser scripts. Static file graph only, not PHP symbol-level analysis; CI on this revision pending. No production files or functions removed. Remaining: dynamic PHP/JS calls, feature-specific native paths/FFI, CSS/assets, public site routes, independent native tools, exported symbols, runtime coverage and manual candidate review. Full dead-code acceptance remains OPEN.


## Phase 1/6 baseline revalidation

[Main frontend job 145582998127](https://github.com/bren-wp/Snapvere/actions/runs/47490852001/job/145582998127), revision `5b2d2666c0d0808c42898e558729bb7e0fa1ab62`: 71/71 Rust files reachable and 128 TS/TSX modules plus one shared JS reachable; 563 tracked files and 444 source/config. PR #86 extracts platform capability and installed-update classification in [2cd8351](https://github.com/bren-wp/Snapvere/commit/2cd8351c1ad0285cceab54f77794b1c378dfb941), with no production code deletion. New Rust module graph and native tests pending; dynamic/FFI/asset/symbol and runtime coverage remains open.
