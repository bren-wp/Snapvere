# Snapvere — Production acceptance (in progress)

**Current gate (PR #92, unpublished v1.0.17 candidate): BLOCKED pending exact-head CI and independent native acceptance.** See [current status](CURRENT-STATUS.md) and the [documentation inventory](DOCUMENTATION-INVENTORY.md). No historical result certifies the current candidate. Documentation parity is mandatory for each release.

Baseline: `84e9970530cdcc79c579e93b58726070106896c4`, 2026-12-04. [Frontend CI job 145314005668](https://github.com/bren-wp/Snapvere/actions/runs/47410871248/job/145314005668), completed successfully: 521 tracked files / 411 source-config files; 119 production TS/TSX modules plus one shared JS reachable; 69/69 Rust modules reported reachable; 349 structural clone files scanned, 3 cross-file candidates, 0 Python parse failures; 108/108 frontend/native IPC commands and 108 origin checks; npm audit reported 0 vulnerabilities. This evidence covers automated checks only. Native Windows/Linux jobs had reached package build, not completed at inspection. Physical hardware unavailable (both connected devices offline). No proof of semantic equivalence, complete absence of dead code, comprehensive security, or physical acceptance.

Release gate: BLOCKED. Physical Windows dual-monitor recording, installed package startup and playback, cursor-follow zoom, 24-language parity, full feature completion and native acceptance remain outstanding. See QA-WINDOWS-DUAL-MONITOR-RECORDING.md and FUNCTIONAL-OPTION-MATRIX.md. Do not equate browser/virtual-device results with physical acceptance.


## Phase 6 reconciliation at b5082f4 (PR #86)

[Unified 47533155573](https://github.com/bren-wp/Snapvere/actions/runs/47533155573): frontend job 145714978703 succeeded (226 application unit tests, 116 IPC/origin checks, 600 tracked files, 478 source/config, 80/80 Rust files reachable, 142 TS/TSX + one shared JS reachable, 403 clone files scanned with one cross-file candidate, 129 npm and 629 registry crates checked, npm audit 0 vulnerabilities). Windows job 145714978709 and Linux 145714978811 failed formatting before new native execution. Applied the exact rustfmt diff without changing the gate. Wayland/PipeWire isolated jobs and web packages/HTTPS succeeded at that revision. RustSec and visual preview completion not confirmed at inspection. No passing exact-head unified CI or post-merge v1.0.11 evidence.

The 30-phase and 24-language disposition is in PHASE-6-ACCEPTANCE.md. Both registered hardware devices remain offline. The README's v1.0.9 images are frontend fixture previews, not current installed-binary screenshots. The marketing copy now identifies that provenance before the first image; native screenshot, pixel-diff, accessibility, actual packages, signing verification and release gates remain BLOCKED. No feature acceptance or new release inferred from file presence.


RustSec job 145714978550 subsequently completed successfully under its configured policy, with six existing allowed advisory warnings. See PHASE-6-ACCEPTANCE.md for the exact advisory IDs and remaining gates.
