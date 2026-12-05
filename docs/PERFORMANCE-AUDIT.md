# Snapvere — Performance audit (in progress)

Baseline: `84e9970530cdcc79c579e93b58726070106896c4`, 2026-12-04. [Frontend CI job 145314005668](https://github.com/bren-wp/Snapvere/actions/runs/47410871248/job/145314005668), completed successfully: 521 tracked files / 411 source-config files; 119 production TS/TSX modules plus one shared JS reachable; 69/69 Rust modules reported reachable; 349 structural clone files scanned, 3 cross-file candidates, 0 Python parse failures; 108/108 frontend/native IPC commands and 108 origin checks; npm audit reported 0 vulnerabilities. This evidence covers automated checks only. Native Windows/Linux jobs had reached package build, not completed at inspection. Physical hardware unavailable (both connected devices offline). No proof of semantic equivalence, complete absence of dead code, comprehensive security, or physical acceptance.

Phase 25: BLOCKED for physical measurements; no comparative GPU/CPU/RAM/startup/throughput benchmark captured in this increment. Native accepted-frame counters and adaptive scheduler exist; independent physical 240/480 FPS, GPU zero-copy and endurance are not verified. Do not claim a speedup from source changes alone.


## Phase 1/6 diagnostics and measurement status

[Commit c04850e](https://github.com/bren-wp/Snapvere/commit/c04850e6527f45eabbd5e15f812821ad4a744f50) bounds diagnostic appends under the application lock when rotation fails and includes boundary/failure regression tests. This is a bounded-resource correction, not a measured acceleration. Exact-head Windows/Linux tests remain pending. Both registered physical test devices were confirmed offline in the continuation; no CPU/GPU/RAM/startup/throughput benchmark captured. See [execution ledger](PHASE-1-EXECUTION-LEDGER.md).
