# Snapvere documentation

## v1.0.23 — active development candidate

Published [v1.0.22](https://github.com/bren-wp/Snapvere/releases/tag/v1.0.22) was confirmed on 27 December 2026 with nine listed assets; exact predecessor `ad182f4a097ca827ffdcbe21cd75483218e640c7` passed [Unified CI #2025](https://github.com/bren-wp/Snapvere/actions/runs/50568920191). Presence and CI do not establish independently verified bytes, physical or visual acceptance. v1.0.23 is an unpublished development candidate.

See [current status](CURRENT-STATUS.md) for active acceptance gaps; the entries below are historical snapshots.

## v1.0.22 — historical candidate snapshot

The five desktop version manifests and lockfiles now identify v1.0.22 without dependency changes. Minimum-length video review and timeline clips tolerate only floating-point rounding at the 100 ms boundary, retaining original range and duration checks. The focused Node regression passed locally for short and long timecodes, append, preview and rejection of shorter ranges. Full frontend, native, visual and package acceptance remain pending.

Published [v1.0.21](https://github.com/bren-wp/Snapvere/releases/tag/v1.0.21) remains the observed release baseline. See [current status](CURRENT-STATUS.md) for acceptance gaps and historical evidence.

## v1.0.21 — historical candidate snapshot (16 December 2026)

Published [v1.0.20](https://github.com/bren-wp/Snapvere/releases/tag/v1.0.20) is the observed latest GitHub release (non-draft, non-prerelease), with all nine expected nonempty release asset names and SHA-256 metadata. Independent asset byte verification, installed execution, full physical and visual acceptance remain open. The predecessor `dca7958070bd0aa395bb56c0f7e9131a7f8f1cca` passed [Unified CI #2016](https://github.com/bren-wp/Snapvere/actions/runs/49685589831) (8/8 jobs), and the last PR #96 head passed #2015 (8/8). These are not new-candidate results. Twelve languages are active; all 24 target locales, 11 visual references, 30 phases and 30 production criteria remain mandatory. No stable publication or automatic merge is authorised.

The five desktop version manifests and lockfiles now identify v1.0.21 without changing dependencies. Candidate exact-head CI remains pending. Documentation paths have been inventoried; historical audits and screenshot provenance remain unchanged. Review of affected functional guides continues with implementation changes.

## v1.0.19 — registered deletion integrity and saved batch workspace preservation

At predecessor `82a7cc88d59bccf442abd198d904623cb81e4aa9`, [Unified CI #1986](https://github.com/bren-wp/Snapvere/actions/runs/49439099789) had six successful jobs at inspection: frontend, locked RustSec, isolated Wayland and PipeWire, and the Linux upload/Windows download probe. The latter verified identical archive SHA-256 `7bf67ea538b1131cd2f8ab096fc23a1f12c5d84a5fa01ba562bdbd4d844d53d3` and all 4096 deterministic payload bytes. No DEP0169 occurred in the three retrieved completed frontend and artifact transport logs. Native build jobs were not yet complete at that inspection.

Commit `4be681bbb82a9e30b7f96739e38337b5c2fd525f` binds new deletion intents to registered SHA-256 before any staging, for single and batch deletion. Legacy unattested records retain their existing policy. Added a native same-length altered-content regression checking gallery, source, thumbnail and journal preservation. Saved export profiles and smart collection mutations now fail closed on unreadable, malformed, oversized or ambiguous storage; retain unrecognized entries and extra fields as parsed JSON data; avoid rewriting missing removals; and count valid rather than raw rows against the 12-item limit. Four additional frontend regressions; eight of eight isolated tests passed using Node v22.16.0 with exact Git blob copies of the workspace module and test file and an extracted existing preset validator. Full repository and native execution remain pending; no claim of cross-process atomic workspace writes or complete persistent batch queue. No new dependencies, permissions, branding or database schema changes.

Added 108 draft translations (nine existing batch metadata/cancellation strings across twelve target locales) in `tools/localization-batch-actions-candidates.json` with an exact English source-bound structural regression. All 108 entries checked for nonempty values, ordering and nonidentity with English. No candidate activation, native linguistic verification or independent proofreading; 12 active locales remain.

## v1.0.19 — artifact runtime migration

At `b357341aad9fbb4897ec9e4de6ba1626fc3f3529`, all seven workflows and all six jobs of [Unified CI #1983](https://github.com/bren-wp/Snapvere/actions/runs/49436136671) passed. Windows library suite: 351 passed, zero failed, three ignored; Linux: 333 passed, zero failed, two ignored; frontend: 223 passed, zero failed, on Linux, Windows and the frontend runner. The new user-tag cross-consumer regression passed on all three runners. npm audit reported zero vulnerabilities. The prior isolated Node v22.16.0 claim could not be independently substantiated; rely on the actual CI evidence.

Commit `09231dbed6c07695e6837ac01cf67ffb4b137442` migrated all 17 existing artifact upload references to official upload-artifact v7.0.2 and the existing release download reference to download-artifact v8.0.2, both pinned to full upstream commit SHAs using Node 24. Added explicit fail-on-digest-mismatch for release downloads and a two-job Linux-to-Windows deterministic binary transport probe to Unified CI; only the synthetic probe uses overwrite for safe reruns. Preserved existing artifact names, paths, retention, checksum checks, release authorization and permissions. Added a static regression that enforces the pinned pair and strict digest handling. DEP0169 was observed in v4 upload logs; actual warning removal and exact-head transport, package and release acceptance remain pending.

## v1.0.19 latest verified predecessor and gallery correction

At `47093554b91e233f5ab3edff8a9d6328b0a103e2`, all seven workflows and all six jobs of [Unified CI #1982](https://github.com/bren-wp/Snapvere/actions/runs/49433269112) passed. Windows library suite: 351 passed, zero failed, three ignored; Linux: 333 passed, zero failed, two ignored. Frontend: 222 passed, zero failed, npm audit reported zero vulnerabilities. The native batch journal ownership/contention regression passed on both platforms; both batch stop regressions passed in frontend CI. Node DEP0169 remains. This evidence applies only to the predecessor revision, not physical acceptance.

Gallery insights and smart selection now share one allocation-free user-tag predicate. Favorite-only media is not counted as user-tagged; whitespace-only and malformed tag values do not qualify. Added a cross-consumer regression for favorite-only, mixed, missing and malformed tags. The exact gallery regression was subsequently verified by Unified CI #1983 on all three runners; the previously stated isolated local result could not be independently substantiated. No data migration, media mutation, dependency, localization, capability or branding change.

Latest published desktop release: **[v1.0.18](https://github.com/bren-wp/Snapvere/releases/tag/v1.0.18)** (2026-12-12 UTC, nine listed assets). Next stabilization target: **v1.0.19**, source manifests and lockfiles synchronized to v1.0.19; not certified for publication. See [current status](CURRENT-STATUS.md). Historical CI is not current-head certification.

The published release and development candidate are different. See [official Releases](https://github.com/bren-wp/Snapvere/releases) and [Changelog](../CHANGELOG.md). Historical audit results are evidence for their own revisions, not current certification.

## Product, deployment and acceptance

| Document | Purpose |
|---|---|
| [Current release and capability status](CURRENT-STATUS.md) | Published vs candidate, module status and blockers |
| [User guide](USER-GUIDE.md) | Installation, workflows, offline use and troubleshooting |
| [Documentation inventory](DOCUMENTATION-INVENTORY.md) | Tracked documentation review register |
| [Production acceptance](PRODUCTION-ACCEPTANCE.md) | Release gates |
| [Release verification](RELEASE-VERIFICATION.md) | Package and CI evidence |
| [Security audit](FULL-SECURITY-AUDIT.md) | Security findings |
| [Dead-code audit](FULL-DEAD-CODE-AUDIT.md) | Reachability and removal evidence |
| [Semantic clone audit](FULL-SEMANTIC-CLONE-AUDIT.md) | Duplication evidence |
| [Performance audit](PERFORMANCE-AUDIT.md) | Measured results and open benchmarks |
| [Product specification](SPECIFICATION.md) | Architecture and platform boundaries |
| [Roadmap](../ROADMAP.md) | 30 mandatory development phases and acceptance gates |
| [Functional option matrix](FUNCTIONAL-OPTION-MATRIX.md) | Implementation and verification evidence |
| [Verification matrix](TASK-BREAKDOWN.md) | CI and physical acceptance |
| [Release QA](RELEASE-QA-2026-11-23-FREE-PRO.md) | Distribution acceptance and historical checklist |
| [Distribution and privacy](DISTRIBUTION-PRIVACY-AND-TRANSFERS.md) | Native packages and data boundaries |
| [Localization](LOCALIZATION.md) | Language inventory and QA |
| [Startup and tray](STARTUP-AND-TRAY.md) | Windows behavior |
| [Clipboard import](BROWSER-CLIPBOARD-HANDOFF.md) | Local clipboard handoff |
| [Update server](UPDATE-SERVER.md) | Installed-update channel and trust boundaries |
| [Recovery catalog](RECOVERY-CATALOG.md) | Backup and recovery implementation evidence |
| [Wayland QA](QA-WAYLAND-COMPOSITORS.md) | Compositor and portal acceptance |
| [PHP sharing deployment](../deploy/snpv.re/README.txt) | Shared-hosting operator instructions |
| [Node sharing service](../services/sharing/README.md) | Alternative service and historical protocol evidence |
| [Update deployment](../deploy/update.snapvere.com/README.txt) | PHP update service instructions |

## Licensing

- [Proprietary source license](../LICENSE) — prospective first-party terms, all rights reserved.
- [Commercial EULA](../legal/SNAPVERE-COMMERCIAL-EULA.txt) — official application use.
- [Source provenance](../SOURCE-PROVENANCE.md) and [historical MIT notice](../legal/HISTORICAL-MIT.txt) — preserved earlier grants and independent third-party obligations.

## Recent audit evidence

- [Account architecture](AUDIT-2026-12-04-account-architecture.md)
- [Native media phase 2](AUDIT-2026-12-04-native-media-phase2.md)
- [Media manager phase 3](AUDIT-2026-12-04-media-manager-phase3.md)
- [Editor phase 4](AUDIT-2026-12-04-editor-phase4.md)
- [Media integrity](AUDIT-2026-12-03-media-integrity.md)
- [v1.0.8 candidate audit](AUDIT-2026-12-03-v1.0.8-candidate.md)

Older dated AUDIT, SECURITY, VISUAL, CROP, RECORDING and platform QA reports remain historical evidence. Do not treat unresolved findings as closed merely because a newer release exists. The screenshots directory contains English frontend component previews with a test IPC bridge, not installed native screenshots.

## Historical archive

- [Superseded Free/Pro competitor planning](https://github.com/bren-wp/Snapvere/blob/df5806914d8df0ea548aa9a3d0c27b5f02babefb/docs/COMPETITIVE-PARITY-LIGHTSHOT-PRO.md) — archived; current requirements are in the roadmap and functional option matrix.

The following superseded version-specific reports were removed from the current tree to keep the documentation focused. Their full contents remain available at the pinned historical revision. Current audit and acceptance documents retain outstanding gates; archiving does not mark findings resolved.

- [AUDIT-v0.2.14-P1-integrity-ipc.md](https://github.com/bren-wp/Snapvere/blob/11a88c8278f60dea53edba53b3a21283998ff9ad/docs/AUDIT-v0.2.14-P1-integrity-ipc.md)
- [AUDIT-v0.2.15-P1-WASAPI.md](https://github.com/bren-wp/Snapvere/blob/11a88c8278f60dea53edba53b3a21283998ff9ad/docs/AUDIT-v0.2.15-P1-WASAPI.md)
- [AUDIT-v0.2.16-P1-audio-runtime.md](https://github.com/bren-wp/Snapvere/blob/11a88c8278f60dea53edba53b3a21283998ff9ad/docs/AUDIT-v0.2.16-P1-audio-runtime.md)
- [AUDIT-v0.2.17-P1-audio-memory.md](https://github.com/bren-wp/Snapvere/blob/11a88c8278f60dea53edba53b3a21283998ff9ad/docs/AUDIT-v0.2.17-P1-audio-memory.md)
- [AUDIT-v0.2.18-P1-com-release.md](https://github.com/bren-wp/Snapvere/blob/11a88c8278f60dea53edba53b3a21283998ff9ad/docs/AUDIT-v0.2.18-P1-com-release.md)
- [AUDIT-v0.2.22-startup.md](https://github.com/bren-wp/Snapvere/blob/11a88c8278f60dea53edba53b3a21283998ff9ad/docs/AUDIT-v0.2.22-startup.md)
- [AUDIT-v0.2.8-security-dead-code.md](https://github.com/bren-wp/Snapvere/blob/11a88c8278f60dea53edba53b3a21283998ff9ad/docs/AUDIT-v0.2.8-security-dead-code.md)
- [AUDIT-v0.2.9-security-dead-code.md](https://github.com/bren-wp/Snapvere/blob/11a88c8278f60dea53edba53b3a21283998ff9ad/docs/AUDIT-v0.2.9-security-dead-code.md)
- [VISUAL-CORRECTIONS-v0.2.18.md](https://github.com/bren-wp/Snapvere/blob/11a88c8278f60dea53edba53b3a21283998ff9ad/docs/VISUAL-CORRECTIONS-v0.2.18.md)
- [VISUAL-DELTA-v0.2.18.md](https://github.com/bren-wp/Snapvere/blob/11a88c8278f60dea53edba53b3a21283998ff9ad/docs/VISUAL-DELTA-v0.2.18.md)
