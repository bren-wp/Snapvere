# Snapvere — Full semantic clone audit (in progress)

Baseline: `84e9970530cdcc79c579e93b58726070106896c4`, 2026-12-04. [Frontend CI job 145314005668](https://github.com/bren-wp/Snapvere/actions/runs/47410871248/job/145314005668), completed successfully: 521 tracked files / 411 source-config files; 119 production TS/TSX modules plus one shared JS reachable; 69/69 Rust modules reported reachable; 349 structural clone files scanned, 3 cross-file candidates, 0 Python parse failures; 108/108 frontend/native IPC commands and 108 origin checks; npm audit reported 0 vulnerabilities. This evidence covers automated checks only. Native Windows/Linux jobs had reached package build, not completed at inspection. Physical hardware unavailable (both connected devices offline). No proof of semantic equivalence, complete absence of dead code, comprehensive security, or physical acceptance.

Phase 03: PARTIAL. The scanner uses normalized AST/token windows; its three candidates require manual classification. Type-4 equivalence is not proven. Preserve platform and privilege separation. No automatic deletion or consolidation performed.

## v1.0.10 candidate review (2026-12-05)

[Exact PR CI 47446404865](https://github.com/bren-wp/Snapvere/actions/runs/47446404865), artifact 15900276153, structural-clones.json: 368 scanned files, zero Python parse failures, one cross-file normalized-token-window candidate. Reviewed both files at `cc3f31d6b3ee052b8345aded2697dd4aff71dd05`: `apps/desktop/src/lib/editorLayerCopy.ts:2` and `apps/desktop/src/lib/editorProjectCopy.ts:2`. Both are typed 12-locale data catalogs with six different feature-specific labels per locale, not duplicate executable logic. Disposition: intentional structural similarity, retain both; no semantic duplication established and no production deletion justified. Zero unreviewed candidates in this particular report, not proof of exhaustive semantic equivalence detection. No scanner suppression added. New revision requires fresh artifact and review of any changed candidate set.


## Phase 1/6 scanner coverage increment

PR #86 commit [f279315](https://github.com/bren-wp/Snapvere/commit/f2793159add0dbc188eae11e76e5f698d9598251) adds C++ source extensions and separate same-file Python function AST candidates, preserving existing cross-file reporting. Regression cases cover same-file functions and C++ source inventory. Exact-head test and report review pending. Same-file token-window overlap is deliberately not treated as independent semantic clones; Type 3/4 equivalence and exhaustive coverage remain open. No production code removed.

## Phase 1/6 scanner scope correction

The broad i18n filename-prefix exclusion also skipped executable lookup/validation in `apps/desktop/src/lib/i18n.ts`. Restrict it to the five reviewed data-only editor/feedback/general/help/misc catalogs. Regression covers the main module and a future i18n-prefixed module. Candidate counts may increase as coverage improves; each match still requires manual review. Exact-head scanner and CI evidence pending.
