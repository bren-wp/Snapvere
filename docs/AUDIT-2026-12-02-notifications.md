# Snapvere — scoped post-merge audit (2026-12-02)

Baseline main: a26303c9cd0d86fba5ae401a4a07fa50ac34e9da (#74 merged).
Successor PR #75 is the sole active development PR. This document supplements ROADMAP.md and the prior audit; it is not a full security certification.

| Finding | Evidence | Change / remaining evidence |
|---|---|---|
| Recording action race | RecBar pause requests used React state only; rapid pause/stop could overlap before rerender | Session-bound synchronous pause lock; stop/discard disabled while pause is outstanding; native tests and physical acceptance pending |
| Unbranded messages | Recorder, drawing layer, editor, settings, sharing, checkpoint, updater and vault used separate message markup | Shared BrandNotice and BrandMark; screenshot/accessibility acceptance pending |
| Browser confirmation | WindowsVaultPassphrase used window.confirm before removing its local protected passphrase | Explicit branded confirmation and snapshot comparison; regression test covers stale snapshot, scope and encrypted-record preservation |
| Pending media transaction | Native media_path and checksum command checked rename but not pending deletion | Both now reject pending delete; verify native regression and broader file-operation race tests |
| Deceptive filename presentation | Share stripped controls and bidi overrides; delete and restore stripped only controls | Apply equivalent bidi sanitation; prefix native consent titles with Snapvere. Native consent remains independent of renderer |
| Large media | 64 MiB preview recovery, 200 MiB clipboard source, 8 GiB sharing and 16 GiB duplicate/checksum limits | Do not remove resource guards blindly; streaming/seekable decoders, progress, disk checks and cancellation remain required |
| Recording acceptance | Source acquisition timeout and optional timer already implemented; physical dual-monitor Windows testing still outstanding | Reproduce reported failure, verify MP4/GIF, cursor zoom, pause/resume, real gallery registration and long-duration output |
| Dead code / semantic clones | Existing reachability, structural clone, module inventory and compiler checks remain mandatory | No suppression or claim of exhaustive manual review; inspect exact-revision CI, native/FFI and live option matrix |
| Marketing README | Download, CI and technical links previously mixed with user-facing text | Simplified product presentation with existing English interface previews; native screenshots still need physical verification |

Earlier run 46979236223: six quality jobs succeeded on the earlier corrective revision f533497. This is not evidence that #75 or main's current release is green. RustSec success does not prove complete application security. No new download links, runtime platform promises or package changes are implied.

All 30 phases, free single edition, Windows/Linux-only distribution, 24-language target, data retention and actual release verification remain mandatory.
