# Snapvere by Brendigo — Phase 2/6 execution ledger

Scope: native screenshot, recording and professional media manager. Single PR #86, branch audit/phase-1-repository-remediation. Phase 1 remains OPEN; all 30 original phases, 24 locales, 9 distribution assets, English default, offline free local functionality, original brand and existing data remain mandatory. No merge or publication until exact-head and post-merge gates and required physical acceptance.

## Verified baseline

2026-12-05: main 5b2d2666c0d0808c42898e558729bb7e0fa1ab62; latest public release v1.0.10 published 07:34:55 UTC with nine named assets present (inventory only, not new digest verification). Sole open PR #86, start HEAD 81ce289432b970b57e4f2a6d361dd673bb674c64, 23 commits, 39 changed files. New main workflow query returned no runs; historical main run 47490852001 succeeded. [PR CI 47517841675](https://github.com/bren-wp/Snapvere/actions/runs/47517841675): frontend, Wayland and PipeWire passed; Windows and Linux failed rustfmt at commands.rs:3391 (extra blank line); RustSec running at inspection. Web package and HTTPS passed; preview in progress at initial inspection. Both registered hardware devices confirmed offline. Phase 1 ledger remains authoritative for unresolved gates.

Status legend: P = existing/partial implementation or prior automated evidence, acceptance OPEN; O = open implementation; U = unverified implementation, inspect before claiming support; B = physical/resource blocker. No row is declared completely accepted. Existing source references are navigation/evidence leads, not proof of completed requirements. Historical audits are linked below. Each row must eventually link exact implementation commit, passing test result and applicable physical evidence before accepted. Grouped related requirements retain separate acceptance obligations.

## Permanent checklist (129 requirement groups)

### 01 — Native Screenshot Engine

| Requirement | Status | Implementation / prior evidence | Remaining acceptance |
|---|---|---|---|
| Fullscreen Capture | P | capture.rs; commands.rs capture_fullscreen | Native capture and pixel/dimension verification |
| Region Capture | P | capture.rs; commands.rs finish_region_capture; frozen frame tokens | Physical exact pixels/mixed DPI |
| Active Window Capture | P | capture/window_capture.rs; Home explicit delayed active capture | Windows/X11 implementation; physical and CI pending; Wayland unsupported |
| Selected Window Capture | P | capture/window_capture.rs; Home window picker | Revalidate snapshot, native CI and physical acceptance pending |
| All Displays Capture | P | capture/desktop_layout.rs; commands.rs | Physical mixed DPI/rotation; sequential not synchronized |
| Cross-monitor Region Capture | P | capture/desktop_layout.rs; capture_desktop_region; Home physical rectangle input | Native row composition implemented; CI and physical acceptance; interactive drag overlay pending |
| Scrolling Screenshot | P | commands/scroll_stitch.rs; Home batch selection | Manual two-PNG exact vertical stitching; automatic native scroll acquisition and physical acceptance remain open |
| Timed Capture | P | Home captureSchedule; native fullscreen IPC | 3s delay implemented; CI and physical acceptance pending |
| Burst Capture | P | Home captureSchedule; native fullscreen IPC | Three serial captures implemented; no cancel during hidden execution; CI and physical acceptance pending |
| Clipboard Capture | P | commands/image_transport.rs; import_clipboard_image | Native clipboard acceptance |
| Cursor Capture | P | capture.rs; recorder cursor paths | Confirm still screenshot cursor behavior separately |
| Magnifier | P | Region overlay; historical region precision audit | Actual pixel comparisons |
| Pixel-accurate Color Picker | P | Region overlay; historical region precision audit | Actual source pixel comparisons |
| PNG / JPEG / WebP export | P | capture.rs; image_export.rs | Actual output pixels/dimensions per format |
| Native global hotkeys | P | shortcuts.rs | OS conflict/rebind and real hotkey test |
| PrintScreen integration | U | shortcuts.rs | Confirm actual binding and OS interception |
| Native clipboard integration | P | commands.rs; clipboard transport | Native input/output |
| Mixed DPI / negative coordinates / rotation / resolutions | P | capture/desktop_layout.rs; region geometry regressions | Physical configurations; no fixture equivalence |

### 02 — Native Recording Engine

| Requirement | Status | Implementation / prior evidence | Remaining acceptance |
|---|---|---|---|
| Windows DXGI | P | record/dxgi.rs; worker.rs | Physical selected screen recording |
| Windows Media Foundation | P | record/mp4.rs | Real encoder round-trip; physical output pending |
| WASAPI | P | record/audio.rs | Physical mic and loopback |
| Linux X11 | P | capture.rs; record/worker.rs | Physical X11 |
| Wayland | P | record/wayland.rs; wayland_outputs.rs | Virtual compositor evidence only; real portal |
| PipeWire | P | record/linux_audio.rs; native probe | Virtual devices; real sources |
| GStreamer | P | record/linux_mp4.rs | Experimental feature only; production backend parity |
| MP4 | P | record/mp4.rs; linux_mp4.rs | Linux production capability not enabled by default; full decode |
| GIF | P | record/gifenc.rs | Saved GIF decode and timing |
| Hardware-accelerated encoding | P | record/mp4.rs | Prove actual encoder/adapter, never infer from requested rate |
| Software fallback | P | record/mp4.rs | Force fallback and verify output |
| Microphone recording | P | record/audio.rs; linux_audio.rs | Physical devices; Linux conditional |
| System audio recording | P | record/audio.rs; linux_audio.rs | Physical loopback; Linux conditional |
| Multiple audio devices | P | commands.rs Linux audio device selection | Physical selection and multi-device semantics |
| Audio/video synchronization | P | record/audio_clock.rs; worker.rs | Independent A/V drift on long captures |
| Pause / Resume / Stop / Cancel | P | record/mod.rs; worker.rs | Full lifecycle and cancellation |
| Countdown | U | Recording controls | Confirm real countdown implementation |
| Timer | P | Record status/HUD | Timing and pause correctness |
| Recording profiles | P | ProRecordingProfiles.tsx | Persistence and native application |
| HUD | P | commands/record_windows.rs | Physical toolbar on both screens; Wayland currently restricted |
| Preview | P | record/preview.rs | Native preview and saved output |
| Real-time annotations | P | record/worker.rs; preview.rs | Physical encoded output; Wayland restricted |
| Privacy masks | P | record/pixels.rs; session_privacy.rs | Physical pixel coverage; Wayland restricted |
| Cursor-follow zoom | P | record/cursor_zoom.rs | Actual saved video on both monitors |
| Webcam overlay with consent | O | No implementation established | Permission, compositing, revoke and privacy tests |
| Frame pacing | P | record/worker.rs | Observed rate and drops, physical |
| Dynamic quality control | U | record/worker.rs; adaptive rate exists | Distinguish rate adaptation from encoder quality changes |
| GPU adapter selection | U | record/dxgi.rs; mp4.rs | Verify actual adapter selection and appropriateness |
| Disk-space monitoring | P | record/disk.rs | Disk pressure finalization; heuristic reserve |
| Crash-safe finalization | P | record/worker.rs; media_journal.rs | Crash injection and durable publication |
| 24/30/60/120/144/240/480 FPS | P | effective_record_fps; native high-rate probe | Measure requested/scheduled/accepted/decoded and drops per backend; 480 experimental |
| CPU / GPU / RAM / A/V drift | B | Physical devices offline | Physical measurements per scenario |

### 03 — Critical recording bugs

| Requirement | Status | Implementation / prior evidence | Remaining acceptance |
|---|---|---|---|
| Recording fails to start | P | AUDIT-2026-12-04-recording-customer-report.md; setup claim | Reproduce customer machine with logs; retry |
| MP4 finalization | P | record/worker.rs; mp4.rs; linux_mp4.rs | Decode real output, disk pressure/crash |
| MP4 in-app playback | P | streaming/video.rs; Home player | Actual playback, seek, long recordings |
| Wrong monitor | P | record_windows.rs; selected monitor snapshot | Dual physical monitors including negative origin |
| Cursor zoom absent from saved video | P | cursor_zoom.rs; Windows round-trip regression | Physical saved video and moving cursor |
| Toolbar unavailable | P | record_windows.rs; startup failure stop | Physical toolbar; Wayland restricted |
| Unreliable crash recovery | P | media_journal.rs; gallery recovery | Crash fault injection and restart |
| Independent saved video decode | P | tools/native/verify_media_recording.py (this change) | Local decoder fixtures pass; native CI/physical output pending |

### 04 — Long recording & large media

| Requirement | Status | Implementation / prior evidence | Remaining acceptance |
|---|---|---|---|
| 2 seconds | P | Local synthetic MP4 verifier fixture | Actual Snapvere recording |
| 30 seconds | P | Local synthetic MP4 verifier fixture | Actual Snapvere recording |
| 30 minutes | B | Physical device unavailable | Actual native capture |
| 2 hours | B | Physical device unavailable | Actual native capture |
| Additional multi-hour recording | B | Physical device unavailable | Actual native capture |
| >4 GiB valid media | P | streaming/video.rs sparse offset regression | Real >4 GiB decoded file, not sparse fixture |
| No arbitrary recording duration cap | P | record_preferences.rs (this change) | New duration regression; default 0 retained; UI presets not arbitrary cap |
| Untrusted input/decode bounds | P | image_transport.rs; media_import.rs; streaming/video.rs | Fault cases and physical pressure |
| Streaming without whole-file RAM load | P | streaming/video.rs; media_journal.rs; media_import.rs | Large end-to-end memory measurement |

### 05 — Unified Media Asset Engine

| Requirement | Status | Implementation / prior evidence | Remaining acceptance |
|---|---|---|---|
| SQLite | P | db.rs | Migration/native data acceptance |
| UUID | P | commands.rs; media_journal.rs | Registration and collision tests |
| File integrity | P | media_journal.rs; media_index.rs | Actual observed hashes and legacy handling |
| Real metadata | P | commands/media_import.rs; db.rs | Independent media metadata |
| FTS | P | db.rs; db/search.rs | Large library search |
| Persistent migrations | P | db.rs | Old-version real data migration |
| Automatic registration | P | commands.rs; media_journal.rs | Capture/record/import recovery |
| External change detection | P | media_source.rs; media_index.rs; gallery reconciliation | External modify/remove/replace |
| Missing file recovery | P | commands/media_recovery.rs | Recover without destructive cleanup |
| Persistent media journal | P | media_journal.rs; gallery_delete.rs | Crash boundary tests |
| Transactional operations | P | db.rs; media_journal.rs; gallery_delete.rs | Full failure injection |

### 06 — Professional Media Manager

| Requirement | Status | Implementation / prior evidence | Remaining acceptance |
|---|---|---|---|
| Grid / List / Details | P | Home renderers; historical media manager audit | Native UI 10k/100k |
| Favorites | P | db.rs; commands.rs | Persistence and sorting |
| Tags | P | db.rs | Persistence and FTS |
| Smart Collections | P | db/collections.rs | Persistence and filters |
| Manual Collections | P | db/manual_collections.rs | Membership and recovery |
| Search | P | db/search.rs | Large library |
| Sort | P | gallery_cursor.rs; db.rs | Stable keyset pagination |
| Filters | P | db.rs | Mixed media filters |
| Batch Operations | P | commands/pro_batch.rs; media_copy.rs | Cancellation, conflicts, large input |
| Duplicate Detection | P | media_duplicates.rs; media_index.rs | Full group browsing and actual content |
| File Properties | P | Home renderer; metadata | Actual metadata |
| Native Drag and Drop | P | commands/media_drag.rs | Physical Windows/Linux |
| Context Menus | P | Home renderer; historical media audit | Keyboard/menu interaction |
| Keyboard Navigation | P | galleryKeyboard.ts | Accessibility and physical focus |
| Import | P | media_import.rs | Actual file formats and large files |
| Export | P | image_export.rs; pro_batch.rs | Exact output and collision handling |
| Rename | P | gallery_delete.rs; commands.rs | Journal and conflicts |
| Move | P | gallery_delete.rs; media_journal/cross_volume.rs | Cross-volume crash |
| Duplicate | P | media_copy.rs; gallery_delete.rs | Exact bytes and conflicts |
| Copy | P | media_copy.rs; clipboard | Native file/clipboard copy |
| Trash | P | gallery_delete.rs | Quarantine; complete trash UI pending |
| Restore | P | commands/media_recovery.rs | Conflicts and journal |
| Quick Look | P | Gallery image/video viewer | Actual native playback/preview |
| Persistent Workspace | U | Home preferences/collections | Full persistence across restart not established |
| 10,000 actual test media | P | db.rs gallery_pages_ten_thousand_real_mixed_media_files | Five repeated valid fixture contents, not 10k distinct; native suite and UI acceptance |
| Profile up to 100,000 files | P | Historical isolated metadata-only SQLite prototype | Actual files, full native UI, CPU/RAM measurements |

### 07 — Thumbnail & playback

| Requirement | Status | Implementation / prior evidence | Remaining acceptance |
|---|---|---|---|
| Image thumbnails | P | commands.rs; gallery_helpers.rs | Actual cache/codec output |
| GIF preview | P | Gallery viewer; gallery_helpers.rs | Animated playback |
| Native MP4 thumbnails | P | gallery_helpers.rs; platform-specific decoder | Windows native and Linux coverage |
| Video posters | P | gallery_helpers.rs | Regenerate corrupt/missing posters |
| Streaming playback | P | streaming/video.rs | Actual native WebView playback |
| Seekable video streams | P | streaming/video.rs | Large real media and seek |
| Persistent cache | P | gallery_helpers.rs; thumbnail directory | Restart and invalidation |
| Cache regeneration | P | media_recovery.rs; gallery_helpers.rs | Failure/retry |
| Corrupt media handling | P | media_import.rs; gallery_helpers.rs | Corrupt codecs and no deletion |
| Bounded decoding | P | image_transport.rs; media_import.rs | Memory pressure |
| Lazy loading | P | Home renderer | Large gallery profiling |
| Priority-based generation | U | Preview/cache code | Verify real priority queue and fairness |

### 08 — Crash-safe media recovery

| Requirement | Status | Implementation / prior evidence | Remaining acceptance |
|---|---|---|---|
| Interrupted recording | P | record/worker.rs; media_journal.rs | Process termination at each stage |
| Interrupted save | P | commands.rs; media_journal.rs | File and DB fault injection |
| Interrupted move | P | gallery_delete.rs; media_journal/cross_volume.rs | Cross-volume failure/restart |
| Interrupted duplicate | P | media_copy.rs; media_journal.rs | Fault injection |
| Interrupted delete | P | gallery_delete.rs | Quarantine/recovery |
| Interrupted registration | P | media_journal.rs; commands.rs | File retained on DB failure |
| Never delete valid file from DB inconsistency | P | gallery_delete.rs; media_journal.rs | Independent destructive-operation review and fault tests |

### 09 — Native physical acceptance

| Requirement | Status | Implementation / prior evidence | Remaining acceptance |
|---|---|---|---|
| Windows dual monitors / each monitor | B | QA-WINDOWS-DUAL-MONITOR-RECORDING.md | Physical device offline |
| Windows mixed DPI / negative origin / rotated screens | B | Physical QA plan | Physical device offline |
| Windows cursor zoom / masks / audio / playback | B | Physical QA plan | Actual saved video and independent decoder |
| Linux X11 | B | Existing native backend | Physical device offline |
| Linux real Wayland | B | Isolated compositor checks are not physical | Physical device offline |
| CPU/GPU/RAM/frame drops/audio drift | B | No physical measurement | Sanitized metrics on actual candidate |

## Actual changes in this increment

- PH2-CI-001: exact rustfmt blank-line correction in commands.rs. No test or permission removed.
- PH2-REC-001: record_preferences.rs removes arbitrary four-hour clamp, preserving zero/manual stop and u32 seconds representation. Explicit user-selected preset durations remain unchanged; native regression covers 2s/30s/30m/2h/8h/24h/u32 saturation. Existing disk and decode bounds remain. Native CI pending.
- PH2-QA-001: tools/native/verify_media_recording.py independent FFprobe frame count/dimension/track/duration validation, full FFmpeg A/V decode to null, streamed SHA-256, source stat check, configurable decoder timeout (not recording limit). Added to existing experimental Linux native fixture CI, retaining all original frame/PTS assertions. No network upload, no source modification. This is diagnostic QA, not product input authorization, source frame pacing, or actual A/V drift measurement. It does not certify malicious concurrent file mutation or all MP4 structures.
- Local isolated FFmpeg-generated 128x96 H.264/AAC fixtures: 2s (60 frames, 93,226 bytes, verification 0.255s), 30s (900 frames, 1,407,024 bytes, verification 0.279s). Both decoded fully at 30 decoded frames/video-second. Truncated file, wrong dimensions and too-short duration rejected (3/3). Exact tested script Git blob 4a9c0479adc31ebea7216baa532774ad0c4cd9e7. These are not Snapvere capture, actual source FPS, A/V sync or physical benchmarks. 30m/2h/multi-hour/>4GiB actual capture and native playback remain open. No user media accessed.
- Existing native 10,000 mixed-file DB regression uses five repeated valid fixtures and persistent SQLite; previous 100k metadata-only prototype is not real-file/native renderer scale acceptance. Do not equate these.

## Required follow-through

Keep exact commit/test evidence for every row. Update status only when implementation and test are established; distinguish virtual/fixture/native physical evidence. Add independent decoder reports for actual saved recordings; CPU/GPU/RAM, frame drops and A/V drift require capture telemetry and physical device instrumentation. Do not change data schemas or dependency locks merely to pass gates. No additional PR. No release yet.

Prior references: [native media audit](AUDIT-2026-12-04-native-media-phase2.md), [recording customer report](AUDIT-2026-12-04-recording-customer-report.md), [media manager audit](AUDIT-2026-12-04-media-manager-phase3.md), [physical QA](QA-WINDOWS-DUAL-MONITOR-RECORDING.md), [Phase 1 ledger](PHASE-1-EXECUTION-LEDGER.md).

## Continuation — timed and burst fullscreen capture

- Exact prior HEAD `945023e467555d136fcb3a4c817a80e1781a7a6c`: all four workflows passed, unified [47518388118](https://github.com/bren-wp/Snapvere/actions/runs/47518388118) six jobs passed. Windows [job 145668962042](https://github.com/bren-wp/Snapvere/actions/runs/47518388118/job/145668962042) 268 Rust tests passed, zero failed, two ignored, including 10,000 mixed-file DB regression and long-duration normalization. Linux [job 145668961943](https://github.com/bren-wp/Snapvere/actions/runs/47518388118/job/145668961943) independently decoded native 12-frame H.264 fixtures at 10/240/480 FPS, not physical capture FPS. All phase 1 gates remain.
- PH2-CAP-001: Home fullscreen mode selects single (default), delayed (3 seconds after compositor settle) or burst (three sequential captures, 350 ms minimum gap after each completed registration). Uses existing Home-only native capture command, exact selected monitor snapshot, per-shot journaled registration and existing capture lock. On first failure, stop and retain successful shots; refresh gallery and show partial-series message. No new native permission, raw filesystem access, concurrent framebuffers, fixed burst-rate promise or background capture. No user-configurable timer, cancellation while Home is hidden or active/selected window capture in this increment. Twelve active locales have actual strings; new locale drafts remain inactive. Four unit tests and real React fixture added; exact-head CI and physical QA pending. Checklist Timed/Burst moved from O to P, not accepted.

## Continuation — native selected and active window capture

- HEAD 508c65d: unified [47520083754](https://github.com/bren-wp/Snapvere/actions/runs/47520083754) all six jobs passed; frontend 212 tests including all four schedule regressions. Visual [47520083762](https://github.com/bren-wp/Snapvere/actions/runs/47520083762) failed strict unified/light card equality after delayed/burst fixture assertions. Downloaded evidence artifact 15932154542; 207x203 crops, identical geometry/text/style, exactly two RGB-differing pixels at (205,14) and (205,15), channel delta <=1. Shared card isolation is a compositor-boundary correction attempt, not proven root cause. Exact pixel assertion retained without tolerance or masking. New visual evidence required.
- PH2-CAP-002: xcap 0.9.10 real Window enumeration and capture on Windows and explicitly identified X11 sessions; no Wayland claim. Home user selection or explicit 3-second active-window action, no own-process or minimized windows, dimension bounds, re-enumerate identity/title/geometry after capture and reject mismatch, no monitor fallback. Native Home-only IPC and journaled Gallery registration. Two native regression tests; current CI and physical verification pending. Snapshot checks reduce stale-selection risk, not a cryptographic window identity or full race-proof OS authorization. Linux X11 and Windows capture backend/occlusion behavior require physical QA. No cross-monitor region completion.
- 12 active localized label sets; 24-language acceptance still open. No new dependencies, no capability plugin grants, no release.

## Continuation — cross-monitor physical region

- HEAD 69c57b9: [visual run 47521328464](https://github.com/bren-wp/Snapvere/actions/runs/47521328464) completed success with strict pixel comparison retained; web and HTTPS passed. Unified [47521328429](https://github.com/bren-wp/Snapvere/actions/runs/47521328429) Windows reached packaging and Linux native suite in progress at inspection; frontend, RustSec, virtual Wayland and PipeWire passed. No physical claim.
- PH2-CAP-003: cross-monitor numeric physical rectangle selection in Home, all-display snapshot validation and existing journaled save. Checked i64 intersection, at least two intersecting displays, exact dimensions, opaque black gaps, no DPI resampling, skip nonintersecting displays, copy only intersecting rows into bounded destination. Existing full-desktop 256 MiB geometry budget remains; sequential monitor acquisition is not synchronized. Two native regressions including mixed DPI, negative coordinates, portrait geometry and exact PNG roundtrip; frontend parser regression and renderer IPC fixture. All twelve active locales receive new copy; 24-language acceptance remains open. New exact-head CI and actual physical devices required. Numeric input only; cross-display drag overlay is not implemented. No new plugin permission or data schema change. Scrolling and webcam remain open.

## Continuation — interactive monitor map and native formatting

- HEAD 69c57b9 completed all six unified jobs successfully in run 47521328429 and passed strict renderer parity, web and HTTPS workflows. HEAD 5ee923f frontend job 145680324127 passed 213 tests including cross-monitor coordinate validation and 113/113 IPC contract/origin checks. Windows job 145680324147 failed rustfmt in commands.rs:1364; apply the exact emitted line break, no gate removed. Linux and preview still pending at inspection.
- PH2-CAP-004: interactive aspect-preserving SVG geometry map in Home's cross-monitor picker, pointer capture, reverse drag, clamping, cancellation on lost pointer capture, and live selection rectangle. Physical coordinate conversion handles letterboxing and negative origins; numeric fields remain keyboard-accessible and authoritative. Explicit Capture selected area still required; map itself never captures screen data. Add geometry regression, real renderer drag fixture and twelve translated instructions. This is a Home monitor-map selector, not a transparent full-desktop frozen-image overlay. Native acquisition remains sequential and physical acceptance open. Exact-head tests pending.
- Both registered physical devices confirmed offline. Full-screen native overlay, scrolling, webcam, long capture, dependency remediation, complete 24 languages and release remain open; no new dependencies or permissions.

## Continuation — independently decodable large MP4 and bounded stream ranges

- HEAD 2786240: frontend, virtual Wayland, PipeWire and RustSec jobs passed; web, HTTPS and strict visual preview completed successfully, including the interactive monitor-map browser fixture. Native Windows/Linux jobs still running at inspection, not declared green.
- PH2-MEDIA-001: strengthen video range parsing to ASCII decimal only and reject reversed/out-of-bounds intervals before unsigned arithmetic or allocation. Keep 2 MiB response limit, registered-file token, Home scope, source stamp and revocation. Extend malformed range regression.
- PH2-QA-002: independent sparse fragmented H.264 MP4 fixture with 64-bit free box preceding media boxes. Local exact script blob afd4688d8846245fc2d7bfd7e9b71a2fa8271941 generated 4,295,001,046 logical bytes, media offset 4,294,971,420, 36,864 allocated bytes, 128x96, 60 frames, two seconds; FFprobe counted frames and FFmpeg fully decoded without error. This validates real decodable MP4 structure beyond 4 GiB, NOT a physically allocated multi-GiB recording, long recording, actual native capture or WebView playback. Add explicit Linux CI generator and ignored native integration test invoked by CI: HEAD length, bounded exact byte ranges below/above 4 GiB, last bytes, 403, 416 and closed token. No generated large media committed or uploaded. Native new test execution pending.
- No new dependencies, permissions, localization activation or release. Full desktop overlay, scrolling, webcam, physical long capture and renderer playback remain open.

## Continuation — journal pre-publication conflict checks

- PH2-RECOVERY-001: before publishing a recovered staged file, check existing registered ID/path/size/format, its attested digest where present, and whether any other gallery row owns the destination path. Query uses bound parameters and tests all competing owners, not just the first path match. On conflict, retain the journal and staged bytes for explicit recovery. Existing final transaction and no-replace digest checks retained. Also verify the staging size using the existing bounded pinned-source open before publication. This is a preflight, not a new cross-process transaction or complete adversarial race guarantee.
- Add two persistent SQLite reopen regressions using valid PNG bytes: inconsistent journal size with matching digest, and destination registered to a different media ID but absent on disk. Both must leave the destination absent, pending intent intact and stage byte-identical; registered owner preserved. New native tests await exact-head CI. No schema migration, deletion or new dependency/permission.
- HEAD 645c240: English web and live HTTPS workflows passed; unified large-media job pending and preview in progress at initial inspection. HEAD 2786240 Windows/Linux had reached package builds; not yet confirmed complete at inspection. All phase 1/2 requirements and physical acceptance remain open. No merge or release.

## Continuation — native manual scroll capture stitching

- PH2-CAP-005: Home batch mode now joins two explicitly selected PNG captures in selection order (top then bottom). Native exact RGBA row overlap uses linear KMP comparisons, rejects ambiguous, mismatched and insufficient overlaps, and creates a new PNG via the existing durable media journal. No input file modified or deleted. Limits: 32 MiB encoded and 8 million pixels per input, at least 16 overlap rows and 16 distinct rows on each side, output height at most 32768. Registered-file handles and existing integrity checks used; legacy rows without attestation retain existing policy. Twelve localized label sets. Two native tests cover exact pixel/PNG roundtrip, reverse order, duplicate, changed and mismatched input. New CI pending.
- This is manual two-capture composition, NOT automatic scroll input, arbitrary-length stitching, sticky-header removal or physically verified scrolling capture. The scrolling requirement moves from O to P, not completed. No webcam, full-desktop frozen overlay, dependency remediation or language activation in this increment.
- Prior 645c240 native jobs reached signed-delta verification / Windows packaging, not confirmed complete at inspection; 022eeb4 visual/web/HTTPS passed, unified pending. Exact-head tests required; no release or merge.

## Phase 3/6 opened without closing Phase 2

[Phase 3 execution ledger](PHASE-3-EXECUTION-LEDGER.md) preserves all 129 Phase 2 obligations. HEAD 645c240 unified run 47522692312 all six jobs passed, including explicit large MP4 range test in Linux job 145683377036. HEAD 32edc49 exact scroll module rustfmt differences corrected. No new release or physical acceptance.
