# Snapvere — Phase 1/6 execution ledger

Status: IN PROGRESS; PR #86 only. Baseline: `5b2d2666c0d0808c42898e558729bb7e0fa1ab62` (tag v1.0.10). The next candidate is v1.0.11, subject to all acceptance gates. No version bump or release authorization is implied. Preserve the existing 30 development phases and 24 localizations, user data, offline free local functionality, original Snapvere by Brendigo branding and English-first product. No Dependabot/Renovate, simulated functionality, or developer-only user-facing text.

## Baseline evidence

- [Main unified quality](https://github.com/bren-wp/Snapvere/actions/runs/47490852001): success at baseline, not evidence for the new PR HEAD.
- [Frontend job](https://github.com/bren-wp/Snapvere/actions/runs/47490852001/job/145582998127): 563 tracked files; 444 source/config; 71/71 Rust files reachable; 128 TS/TSX modules and one shared JS reachable; 110 IPC contracts; 371 clone files, one cross-file candidate, zero Python parse failures; 129 npm and 617 registry Rust entries checked; npm reported zero vulnerabilities.
- [RustSec job](https://github.com/bren-wp/Snapvere/actions/runs/47490852001/job/145582997965): six allowed advisory warnings remain; desktop pin-project-lite is 0.2.19 (the scanner install also logged a yanked 0.2.17 warning; do not conflate that with the desktop lock).
- [Published v1.0.10](https://github.com/bren-wp/Snapvere/releases/tag/v1.0.10): nine release assets present; individual artifact verification not performed in this increment.

## Implemented changes (exact-head acceptance pending)

| Finding | File and commit | Regression evidence |
|---|---|---|
| PH1-SEC-001: authenticated installer catalog counts scalar packages before type validation; malformed signed input can throw TypeError. Also reject non-list collections. | `deploy/update.snapvere.com/catalog.php` [98613e8](https://github.com/bren-wp/Snapvere/commit/98613e8b6dc85940c948dd142d5089f062bbfdc9) | `tools/test_update_site.py` [e9d7b7b](https://github.com/bren-wp/Snapvere/commit/e9d7b7b6340d5c93d0046dddeb9db62bb11decc9), eight signed malformed-collection fixtures, existing quality/web workflow test; pending. No bypass of signature checks. |
| PH1-AUD-001: inventory could report HEAD while auditing a different staged tree. | `tools/audit_repository_inventory.py` [114a8b2](https://github.com/bren-wp/Snapvere/commit/114a8b2b80149e025032b0f8408ca88b217ac01a) | `tools/test_repository_inventory.py` [b4a52d1](https://github.com/bren-wp/Snapvere/commit/b4a52d15435be9b1e492b218e353b948cdf270ec); unified workflow [ecb4da2](https://github.com/bren-wp/Snapvere/commit/ecb4da20ac2e857ed07094784cff1894c800bc81); pending. |
| PH1-PERF-001: failed log rotation could allow indefinite append; rotation did not account for next entry. | `apps/desktop/src-tauri/src/logging.rs` [c04850e](https://github.com/bren-wp/Snapvere/commit/c04850e6527f45eabbd5e15f812821ad4a744f50) | Two native tests for boundary and rotation failure in same file; Windows/Linux Rust CI pending. Bounded under application lock, not cross-process or hostile filesystem proof. Dropping diagnostics when rotation fails is intentional; user data unchanged. No benchmark or speedup claimed. |

## Persistent acceptance checklist

- [ ] 01 Repository-wide inventory and individual semantic review: desktop, Rust, React/TypeScript, C/C++, PHP, websites, SQLite/cloud storage, packaging/deploy, workflows; enumerate each feature handler, data flow, trust boundary and test; resolve verified defects and technical debt. Baseline automated inventory verified; individual review incomplete.
- [ ] 02 Architecture: modularize justified large modules (commands.rs, db.rs, gallery_delete.rs, record/mod.rs, record/preview.rs, cloud/email_identity.php first candidates); circular dependencies, Rust/React/PHP boundaries, IPC registry/capabilities/caller validation, domain models, complexity, error handling, cancellation, race/thread safety, migration and compatibility. No architecture completion claimed.
- [ ] 03 Security: SAST/SCA/authorized isolated DAST; RustSec/npm, secret and history scans, provenance, unsafe/FFI and memory safety, IPC/capabilities, path traversal/symlink/TOCTOU, SQLi/XSS/CSRF/SSRF/IDOR, authentication/session/MFA, uploads/network, backup crypto, installer/update trust, tenant isolation, log privacy. One PHP validation finding corrected; remaining boundaries not fully reviewed.
  - [ ] chrono 0.4.45 / RUSTSEC-2026-0543; proc-macro-error 1.0.4 / RUSTSEC-2024-0370; zbus_names 4.3.5 / RUSTSEC-2026-0371; zvariant 5.15.1 / RUSTSEC-2026-0370; zvariant_derive 5.15.1 / RUSTSEC-2026-0372; glib 0.18.5 / RUSTSEC-2024-0429. All confirmed at baseline; no new suppressions. Prior glib compatibility notes in FULL-SECURITY-AUDIT.md; replacement and cross-platform verification still required.
- [ ] 04 Dead code: functions/modules/components/APIs/dependencies/CSS/assets/scripts/legacy/config; platform-specific code, dynamic callers, FFI and runtime registrations before removal. Baseline reachability evidence is not proof of no dead code.
- [ ] 05 Clones: Type 1/2/3/4, manual disposition of reported candidate and cross-language/business equivalence; preserve intentional isolation. Baseline heuristic only.
- [ ] 06 Performance: reproducible CPU/GPU/RAM/disk/startup/React/SQLite/FTS/IPC/workers/thread pools/background/PHP/network/package size profiles; bounded queues, backpressure, streaming/cache/virtualization/lazy loading as justified; before/after benchmarks. Log rotation improvement implemented; no physical benchmark obtained.
- [ ] 07 CI/CD: review all nine workflows, fix real failures, verify CRLF/LF, rustfmt, CSP, localization and release configuration; no gate bypass. Inventory regression wired into quality CI; exact-head runs pending.
- [ ] 08 Documentation: reconcile README, ROADMAP, CHANGELOG, FUNCTIONAL-OPTION-MATRIX, FULL-SECURITY-AUDIT, FULL-DEAD-CODE-AUDIT, FULL-SEMANTIC-CLONE-AUDIT and PERFORMANCE-AUDIT; preserve historical evidence; update this ledger after each increment.
- [ ] Exact PR HEAD unified Windows/Linux/frontend/security and relevant web/native acceptance; post-merge verification; signed release gates and publish all nine existing assets (or more if justified). No merge, tag, or v1.0.11 publication authorized by incomplete evidence.

## Execution limits

GitHub API read/write access works. The current local container cannot resolve github.com and has no Rust toolchain, so full clone, native builds, profiling, and full local exact-tree testing are not established. CI is the available native verification path; no claim that CI is successful until the exact HEAD completes. Hardware/deployment/authorized DAST prerequisites must be verified before classifying individual checks as externally blocked. Unreviewed work remains OPEN, not automatically blocked or passed.

## Local targeted verification — 2026-12-05

Git blob hashes were matched against fetched PR files before executing these isolated tests:

- PHP 8.4.24 with sodium: `catalog.php` blob `eced773c0027b70aa633818cf7d8c507ba015418`; PHP lint passed; independent locally generated Ed25519 fixtures: 10/10 passed (two valid signed catalogs accepted, eight malformed signed collections rejected). This is not a full execution of the repository integration suite.
- Python: `audit_repository_inventory.py` blob `abb0b001dfe9fa3fb6e2a24887fe35ff986be350`; `test_repository_inventory.py` blob `524c643117995ed4e0defdef8e5fadc696c24ce1`; `python test_repository_inventory.py -v` passed (one regression, covering clean HEAD and staged divergence).
- Native rotation regression assertion formatting simplified in commit [bc2f325](https://github.com/bren-wp/Snapvere/commit/bc2f325f77031fe77bc3f6e8af6040065cfd82ef). Rust tests are still pending; no local Rust compiler is available.

These targeted results do not replace exact-head unified CI or post-merge acceptance.
