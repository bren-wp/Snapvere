# Snapvere — Performance audit (in progress)

Baseline: `84e9970530cdcc79c579e93b58726070106896c4`, 2026-12-04. [Frontend CI job 145314005668](https://github.com/bren-wp/Snapvere/actions/runs/47410871248/job/145314005668), completed successfully: 521 tracked files / 411 source-config files; 119 production TS/TSX modules plus one shared JS reachable; 69/69 Rust modules reported reachable; 349 structural clone files scanned, 3 cross-file candidates, 0 Python parse failures; 108/108 frontend/native IPC commands and 108 origin checks; npm audit reported 0 vulnerabilities. This evidence covers automated checks only. Native Windows/Linux jobs had reached package build, not completed at inspection. Physical hardware unavailable (both connected devices offline). No proof of semantic equivalence, complete absence of dead code, comprehensive security, or physical acceptance.

Phase 25: BLOCKED for physical measurements; no comparative GPU/CPU/RAM/startup/throughput benchmark captured in this increment. Native accepted-frame counters and adaptive scheduler exist; independent physical 240/480 FPS, GPU zero-copy and endurance are not verified. Do not claim a speedup from source changes alone.


## Phase 1/6 diagnostics and measurement status

[Commit c04850e](https://github.com/bren-wp/Snapvere/commit/c04850e6527f45eabbd5e15f812821ad4a744f50) bounds diagnostic appends under the application lock when rotation fails and includes boundary/failure regression tests. This is a bounded-resource correction, not a measured acceleration. Exact-head Windows/Linux tests remain pending. Both registered physical test devices were confirmed offline in the continuation; no CPU/GPU/RAM/startup/throughput benchmark captured. See [execution ledger](PHASE-1-EXECUTION-LEDGER.md).

## Phase 1/6 measured frontend formatting optimization

Baseline source blob `c37163f8bea9d5a10cf70fe1ffb020b883a1d111` (verified locally by git hash-object); optimized source blob `b769c2fb017f2a8b1f4ad512b30abfe732c2e67d`. Reuse Intl.NumberFormat instances for gallery size formatting, with a maximum of 48 retained locale/precision keys. Date formatting is unchanged to avoid retaining a stale implicit system timezone. No change to displayed units, rounding or invalid metadata handling.

Local Linux container microbenchmark, Node v22.16.0 / ICU 77.1, 24,000 calls per sample, two warmups per implementation, five timed samples with alternating order. All 168 boundary/locale comparisons matched; timing batches also matched aggregate output lengths. Median baseline **374.490 ms**, optimized **13.291 ms**, approximately **28.18×** for this isolated routine. Baseline samples (ms): 354.839, 424.659, 369.634, 378.771, 374.490. Optimized: 16.779, 12.239, 12.499, 14.994, 13.291. Reproduction: `node --experimental-strip-types tools/benchmark_media_formatting.mjs` (frozen baseline formula). Unit regression tests compare original output across active languages and exercise more runtime locale keys than cache capacity. No machine-wide speedup, native GPU/CPU/RAM or end-to-end rendering claim. CI and physical native benchmarking still required.

## Native benchmark availability — PR #86 continuation

Both registered physical test devices were confirmed offline again. The frontend unit suite on `e134c69` passed its cached formatter output-parity regression, but native jobs failed their formatting gate before the remaining native suite. No physical CPU/GPU/RAM, frame pacing, energy or end-to-end rendering measurements were collected in this increment. Existing isolated Node formatter timing remains the only comparative measurement from the previous increment.

## Reproducible CI microbenchmark evidence

The existing `tools/benchmark_media_formatting.mjs` now runs in the frontend quality job and writes `audit-evidence/media-formatting-benchmark.json`, included in the existing audit artifact. Output parity is mandatory; timing has no unstable speed threshold. The report records the Node and ICU versions, sample times and median ratio. This does not substitute for physical Windows/Linux performance acceptance. New CI result pending.


## Phase 6 — bounded date formatter reuse

The date formatter now retains at most 24 locale instances for a 30-second window, invalidated on backwards clock movement. This preserves current formatting at a stable timezone and bounds stale implicit timezone handling to the cache interval (host WebView timezone propagation still requires native testing). Regression checks cover 24 locale codes, invalid dates, runtime locale overflow, expiry and backwards clock changes. The 12 new locale codes in this test are not enabled translations.

A local isolated Node 22.16.0 / ICU 77.1 UTC microbenchmark of the proposed equivalent algorithm (not an installed binary) matched 168 date/locale cases. 4,000 calls per sample, one warmup, five alternating samples: baseline median 466.015 ms, optimized median 7.150 ms (65.18x). Baseline samples 471.341, 458.782, 466.015, 446.669, 495.697 ms; optimized 9.845, 7.086, 7.327, 6.858, 7.150 ms. Reproduce against committed module with tools/benchmark_media_dates.mjs. Exact-head test and benchmark execution, native CPU/GPU/RAM/startup/recording and long-duration measurements remain open. No app-wide speedup claimed.


## Current candidate reconciliation — 2026-12-09

PR #91 documentation reconciliation: no new representative native benchmark was obtained. Measure actual Windows/Linux startup, CPU/GPU, RAM, disk throughput, long-duration recording, mixed-DPI capture, 10k+ media navigation and backup/update resource lifecycle on matching workloads. Source dependency changes are not measured speedups.

## PR #93 — recording thumbnail retained-buffer bound

The worker previously retained a full-size RGBA first frame until finalization. It now retains only the existing gallery resize of the first accepted frame. At 7680 x 4320, the logical retained RGBA payload falls from 132710400 bytes to 518400 bytes (480 x 270); the global derivative ceiling is 921600 bytes (480 x 480). These are calculated pixel-buffer sizes, not measured RSS, allocator capacity, peak memory or GPU savings. Full-size conversion and resize still occur transiently. The exact-pixel regression compares landscape, portrait and small frames with the existing gallery algorithm. Native CI and physical memory benchmarks remain pending.
