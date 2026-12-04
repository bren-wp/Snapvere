# Snapvere phase 9 — initial remediation (not acceptance)

Inventory baseline 714f5c3d025c55c3b24f0448f60ba27deaa02be3: 535 tracked blobs, 417 source/config entries using existing inventory script suffix rules; 78 Rust, 70 TS, 51 TSX, 60 Python, 46 MJS, 34 PHP, 13 C and 9 YAML. Git tree untruncated. This is Git object inventory, not the checkout SHA-256 report or manual review. Existing quality workflow runs inventory, duplicate-source and structural-clone tools; exact-head results pending.

## SEC-CLOUD-RECORD-001
- File: deploy/snpv.re/cloud/core.php, cloud_json_file / cloud_write_json; caller cloud_write_access in accounts.php.
- Severity: provisional medium (availability), conditional on a generated record exceeding the existing 16 KiB reader ceiling or excessive JSON nesting. No remotely reproduced exploit claimed.
- Before: writes could publish state that the reader rejected. Read only checked stat before unbounded read.
- Fix: a012e885efacc403a495233cbda235e24b660e24, encode and enforce size before exclusive creation, cap reads, preserve prior record on rejected update. Test in tools/test_cloud_billing.php (exact boundary, oversized read/write, nesting); CI pending.

## Translation and dependencies
- Same commit introduces static translation key index and strict raw-entry test. No measured application startup improvement claimed.
- Candidate core translations for all twelve requested additional languages are staged in tools/localization-core-candidates.json, outside production picker and bundle; only core strings, not complete auth, dialogs, tray or installer translations. AI-assisted; native-speaker review not performed. Candidate test ensures coverage and no activation.
- SBOM now includes desktop npm/Cargo plus independent updater Cargo lock; records lockfile provenance and npm declared licenses (not verified compliance), native build/runtime classification not complete.
- Existing picomatch override npm:@ryotsu/picomatch@4.0.7-a is build-only per lock; official advisory GHSA-fc5q-39xc-vjpf withdrawn 2026-11-18 (https://github.com/advisories/GHSA-fc5q-39xc-vjpf). Official upstream 4.0.7 candidate must pass registry integrity, npm ci, existing bounded ReDoS tests, compatibility and npm audit before replacing the fork. No new fork added; existing override remains an open supply-chain finding.

## Not accepted
No full manual review, full security/dead-code/clone elimination, physical profiling, new native screenshots, mixed-DPI acceptance, completed 24 locales, administrator MFA or release approval. Preserve one PR #83; no weakening of checks. All 30 development phases remain required.
