# Snapvere by Brendigo — Phase 3/6 execution ledger

Scope: professional image editor, native video editor, offline OCR, secure sharing and batch processing. Same sole PR #86. Phases 1 and 2 remain OPEN, all 129 Phase 2 groups, 30 original phases, 24 languages and nine assets remain mandatory. No merge or release until applicable gates. English default, original brand, offline free local tools, no registration for local tools, preserve user data; no Dependabot/Renovate.

## Verified baseline

2026-12-05: main 5b2d2666c0d0808c42898e558729bb7e0fa1ab62; latest release v1.0.10 published 07:34:55 UTC with nine assets listed (not newly verified digests). Sole open PR #86, start HEAD 32edc49aa56d9f5d8a9f6a53f9556ddb08fdcd41, 31 commits, 61 files. Prior unified 47522692312 all six jobs passed. Linux job 145683377036 explicitly passed native_large_mp4_ranges_preserve_real_container_bytes; fixture logical_bytes 4295001047, media_offset 4294971420. Not a real multi-hour recording. Recovery-only run 47523115009 had no jobs at inspection. HEAD 32edc49 Windows formatting failure in scroll_stitch.rs and commands.rs module order; exact diff applied. Frontend/Wayland/PipeWire/web/HTTPS passed; Linux/RustSec/preview pending at initial inspection.

Status P = existing/partial implementation, O = open implementation, U = unverified implementation/evidence, B = blocker. No group declared fully accepted. Each row requires exact implementation commit, passing tests and physical evidence where applicable. Source names are navigation leads, not proof. Prior evidence: [editor audit](AUDIT-2026-12-04-editor-phase4.md), [native OCR audit](AUDIT-2026-12-04-ocr-native-increment.md), [OCR/share audit](AUDIT-2026-12-04-ocr-sharing-phase5.md), [phase 1](PHASE-1-EXECUTION-LEDGER.md), [phase 2](PHASE-2-EXECUTION-LEDGER.md).

## Permanent checklist (127 requirement groups)

### 01 Professional Image Editor

| Requirement | Status | Implementation/evidence lead | Remaining acceptance |
|---|---|---|---|
| Crop | P | editorTransform.ts; Editor output controls | Numeric export crop; renderer and native acceptance pending |
| Resize | P | editorTransform.ts | Actual export dimensions; renderer/native acceptance pending |
| Rotate | P | editorTransform.ts | Right-angle flattened export; editable layer transforms pending |
| Flip | P | editorTransform.ts | Horizontal/vertical flattened export; native acceptance pending |
| Draw | P | canvas.ts; Editor.tsx | Native output |
| Pencil | P | pen tool | Dedicated pencil semantics not established |
| Brush | P | pen tool | Distinct brush behavior and pressure |
| Arrow | P | canvas.ts | Export acceptance |
| Rectangle | P | canvas.ts | Export acceptance |
| Ellipse | P | canvas.ts | Export acceptance |
| Text | P | AnnotationTextDialog; canvas.ts | Font and export parity |
| Highlight | P | marker tool | Export acceptance |
| Pixelation | P | canvas.ts | Not secure redaction |
| Blur | P | editorBlur.ts; distinct softBlur layer and bounded CPU raster filter | Native WebView and independent rendered/export pixel acceptance pending |
| Secure Redaction | P | editorLayers.ts opaque last-pass mask; native flatten | Native exported pixels/metadata; no claims about project secrecy |
| Color Picker | P | sampleEditorColor; Editor eyedropper | New UI regression; actual native WebView |
| Custom Colors | P | Editor color input | Native UI |
| Layers | P | editorLayers.ts | Complex editable projects |
| Layer ordering | P | reorderLayer | Native UI |
| Grouping | O | multi-select only | Persistent groups |
| Object transformations | P | moveLayers | Resize/rotate handles |
| Undo/Redo | P | layer history | Durable history pending |
| Zoom/Pan | P | Editor zoom/scroll | Pan gesture and native acceptance |
| Grid | O | Editor | Grid rendering |
| Alignment | P | editorLayers.ts; Editor geometric alignment | Six control-point alignment modes; native/UI acceptance pending; text and masks excluded |
| Image effects | O | Editor | Real effect pipeline |
| Transparent export | P | PNG/WebP encoders | Alpha and JPEG behavior |
| Export quality control | P | capture preferences; native encode | Per-export control and actual codec output |
| Keyboard shortcuts | P | Editor key handler | Native focus and shortcuts |
| Persistent editor preferences | P | editorProject.ts; Editor local preferences | New bounded color/size/zoom tests; full preferences pending |

### 02 Non-Destructive Project Architecture

| Requirement | Status | Implementation/evidence lead | Remaining acceptance |
|---|---|---|---|
| Original media preservation | P | save_image_as exclusive publication | Original digest/native acceptance |
| Editable layer storage | P | editorProject.ts | Source-bound storage |
| Versioned project schema | P | v1 validation | Migration/forward compatibility |
| Autosave | P | opt-in separate recovery slot | New renderer test; native durability |
| Project recovery | P | Recover draft; explicit open | Browser storage only; crash tests |
| Transactional Save | P | db/editor_projects.rs; SQLite WAL/FULL | Native transaction and reopen tests pending |
| Save As | P | native image Save As | Project Save As separately missing |
| Project import/export | P | commands/project_file.rs; editor-only native pickers | Sidecar import/export and matching original; exact-head CI and physical acceptance pending |
| Crash-safe recovery journal | P | db/editor_projects.rs current/previous snapshots; SQLite WAL | Native rollback/reopen tests and physical interruption acceptance pending |
| Undo/Redo history | P | in-memory layer history | Persist history |
| Portable project format | P | content-bound v2 .snapvere-project sidecar | Matching original required separately; native and cross-device acceptance pending |
| Redaction removes hidden pixels, metadata and layers from distributed output | P | flatten canvas; native reencode | Independent native output inspection; project intentionally retains layers |

### 03 Native Video Editing Engine

| Requirement | Status | Implementation/evidence lead | Remaining acceptance |
|---|---|---|---|
| Timeline | P | VideoStage/review controls; historical audit | Real editable timeline not just review |
| Frame-accurate seeking | U | bounded streaming/review | Independent decoded frame test |
| Trim | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Split | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Merge | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Crop | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Rotate | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Video speed | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Audio tracks | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Volume | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Mute | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Fade In/Fade Out | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Text overlays | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Annotations | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Subtitles | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Project save/load | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Project recovery | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| MP4 export | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| GIF export | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Export profiles | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Hardware encoding | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Software fallback | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Background rendering | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Progress | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Cancellation | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Transactional export | O | Recording/playback infrastructure is not video editing | Actual rendering, decoder/timebase and applicable audio/export tests |
| Video thumbnails | P | gallery thumbnail pipeline | Native platform decoder acceptance |
| Independent decoded video, frames, PTS, duration, A/V sync and segment selection | O | recording verifier only | Actual edited output |
| Streaming/memory-bounded video rendering | O | streaming/video.rs is playback only | Render pipeline |
| Multimedia library licenses | U | Cargo.lock; SBOM; license files | Full codec redistribution and dependency review |

### 04 Advanced Native Offline OCR

| Requirement | Status | Implementation/evidence lead | Remaining acceptance |
|---|---|---|---|
| Full image OCR | P | commands/ocr.rs; linux_ocr.c | Native Linux; Windows provider missing |
| Region OCR | P | OcrRegion; panel | Actual region corpus |
| Multilingual OCR | P | six local model choices | Representative multilingual accuracy; simultaneous language support |
| Offline model management | P | system model discovery | Model provenance/version/hash and Windows |
| Text extraction | P | native Tesseract adapter | Accuracy corpus |
| Copy Text | P | native clipboard | Native acceptance |
| Searchable OCR text | P | db/ocr.rs; FTS | External change invalidation |
| Text export | P | native no-clobber txt | Native output |
| Persistent OCR cache | P | SQLite source digest/language | Precise model version and change detection |
| Background OCR | P | blocking worker; cancellable single job | Persistent queue and progress |
| Confidence scores | P | Tesseract mean word confidence via native C ABI, Rust IPC and SQLite | Real engine mean; per-word confidence and broader accuracy corpus pending |
| Cancellation | P | batch ticket/monitor deadline | Cancellation during all stages |
| Resource limits | P | 32 MiB/12M pixels; new header limits/dimension check | Malformed corpus and native memory profiling |
| Representative multilingual corpus accuracy | U | historical three clean fixtures | Measured CER/WER and real corpus |
| No unconsented third-party upload | P | local C ABI no network | Privacy and dependency audit |

### 05 Complete Native Secure Sharing

| Requirement | Status | Implementation/evidence lead | Remaining acceptance |
|---|---|---|---|
| Native P2P file transfer | P | directShare.ts + native approved chunks + browser receiver | Actual separate machines; not native-only transport |
| Authenticated sessions | P | direct.mjs encrypted signaling | Peer identity and threat model |
| Explicit consent | P | begin_share_media native dialog | Physical confirmation |
| Encrypted transport | P | WebRTC DTLS; encrypted signaling | Do not claim independent E2E proof |
| Chunk integrity | P | gallery_helpers native chunk checks | Independent receiver full SHA-256 missing |
| Transfer progress | P | acknowledged chunks | Physical sender/receiver |
| Resume transfer | O | legacy hosted checkpoints not direct resume | Persistent authenticated P2P resume |
| Retry | P | existing signaling/legacy flows | Direct transfer retry lifecycle |
| Cancel | P | AbortSignal | Both endpoints and staging |
| Expiration | P | session TTL | Actual expiry/restart |
| Revocation | P | legacy/cloud revoke; native session close | Direct session remote revoke semantics |
| Share permissions | P | native consent and scope | Recipient authorization review |
| Secure staging | P | native source handle; receiver file picker | Interrupted receiver cleanup/recovery |
| QR sharing | U | existing share surfaces | Actual QR decode and secure link |
| Clipboard sharing | P | share UI | Physical clipboard link |
| Local network sharing | P | WebRTC | Two machines same network |
| External network sharing | P | signaling/STUN optional | NAT/firewall; TURN not established |
| Separated computers and networks | B | physical devices availability not rechecked this cycle | Actual independent checksums |

### 06 Professional Batch Processing

| Requirement | Status | Implementation/evidence lead | Remaining acceptance |
|---|---|---|---|
| Batch image conversion | P | pro_batch.rs | Real output/format |
| Batch resize | P | pro_batch.rs presets | Custom dimensions and output |
| Batch export | P | pro_batch.rs | Native no-clobber |
| Batch rename | O | single rename exists | Batch rename with collision journal |
| Batch OCR | O | single OCR ticket | Native queue/model and consent |
| Batch metadata | P | db/batch_metadata.rs | Persistent transaction tests |
| Batch watermark | O | no established implementation | User-selected text/image watermark |
| Background job queue | P | batch_control.rs | Persistent multi-job queue |
| Job progress | P | batch report/ticket | Real per-job progress |
| Cancellation | P | batch_control.rs | Failure/restart tests |
| Error recovery | P | media journal + batch reports | Persistent retry |
| Persistent job history | O | no established durable batch history | SQLite history with privacy bounds |
| Original preservation | P | exclusive publication and journal | All operation fault injection |

### 07 Security & Performance Acceptance

| Requirement | Status | Implementation/evidence lead | Remaining acceptance |
|---|---|---|---|
| Decoder/encoder/parser and library audit | P | FULL-SECURITY-AUDIT; existing bounds | Complete manual review and RustSec remediation |
| Malformed/corrupt/large input | P | existing media tests; new OCR header check | Fuzz and native codec corpus |
| Resource exhaustion | P | existing bounds | Measured CPU/RAM/GPU and concurrent pressure |
| Interrupted operations | P | media journal | Project/render/share/batch fault injection |
| OCR model security | P | fixed C ABI/system model choices | Provenance and model trust |
| Video rendering security | O | render pipeline not implemented | Actual decoder/encoder trust boundaries |
| Sharing security | P | native consent + bounded streaming | Threat model, receiver verification |
| Temporary file security | P | pinned directory and exclusive publication | Full project/render/batch staging audit |
| Measured benchmarks | U | prior formatter microbenchmark only | Native image/video/OCR/share/batch CPU/RAM/time |

## Actual increment

- PH3-CI-001: exact observed rustfmt diff in scroll_stitch.rs and alphabetical module order; no gate removed.
- PH3-EDITOR-001: activate Eyedropper using the existing translated key and actual rendered canvas pixel, floor/validate coordinates; fully transparent pixels rejected. Opaque redaction sampled as black, never original behind it. Persist validated color, integer thickness and allowed zoom in one versioned preference slot. Three new unit tests across editorProject.test.mjs; actual renderer test checks masked pixel, color persistence and draft recovery. New CI pending.
- PH3-PROJECT-001: explicit opt-in per source for autosave of committed editable layers into separate source-bound recovery slot, asynchronous fingerprint cached per loaded image/path, stale effect cancelled, explicit Recover draft adds an undoable history entry. Existing explicit save slot and source file untouched. Recovery status and failure visible, all twelve active locale labels provided. This is WebView localStorage, not native crash-safe journal, portable format, encrypted store or persistent undo history. Draft may replace previous draft after user opts in; no promise of recovery before async fingerprint finishes.
- PH3-OCR-001: bound OCR header allocation/dimensions and reject decoded/header mismatch before pixel loop; existing 32 MiB, 12M pixel, cancellation, local-only and source digest safeguards retained. Native execution pending. No new OCR provider or accuracy claim.
- No video editing render engine, new codec, RustSec remediation, full locale activation, physical P2P test or release in this increment. Existing physical devices previously offline; not rechecked this cycle. Do not equate browser previews or short sparse fixture with physical acceptance.

## Continuation — actual image output transformations

- HEAD 66682be frontend job 145687555055 passed 217 tests including all three editor recovery/preference/eyedropper regressions. Visual workflow 47524405131, web and HTTPS completed successfully. Unified 47524405108 native Windows/Linux still running at initial inspection; RustSec and isolated Wayland/PipeWire passed, six advisory warnings remain.
- PH3-EDITOR-002: add numeric source crop, independent output width/height, 0/90/180/270-degree rotation and both-axis flip. A single bounded canvas draw processes the flattened and already redacted canvas; preview, Save, Save As and Copy use the same output PNG path. 50M pixel / 32768 dimension caps, invalid geometry fails closed, identity path avoids extra canvas, temporary output canvas released. Nearest-neighbor scaling (not high-quality resampling). No source file or layer coordinates changed. Actual preview can be reset and invalidated on committed edits/geometry changes. Twelve active-language control sets. Two unit tests for geometry and render calls, real Chromium fixture for masked crop/rotation/flip/resize to 40x80 opaque-black PNG. Native exported file and physical WebView acceptance pending. Output settings are session-only, not stored in v1 project or layer undo history; not a full transformation editor.
- No new dependencies/permissions, no native video rendering, persistent batch scheduler, additional OCR provider or P2P protocol changes. Phase 1–3 requirements and all release gates remain open.

## Continuation — unified project history and native flattened export regression

- HEAD d80d607: frontend job 145689947057 passed 219 tests including both output transform tests; web and HTTPS passed. Preview job 145689946710 failed exact Rotation label locator. Add explicit localized aria-label, retain real masked output pixel assertion. Native jobs running at initial inspection.
- PH3-PROJECT-002: unified layer/geometry undo and redo with 40-step session cap; v2 source-bound project envelope retains valid history and current transform, validates schema and existing v1 layer rules plus bounded output geometry. Separate v2 explicit/recovery keys; read v1 only when v2 is absent, do not overwrite v1. Opening into untouched editor restores history; opening into an edited session adds loaded current state as undoable operation (does not import the other history). Invalid temporary number-entry snapshots omitted on persistence; invalid current geometry or >512 KiB history rejects save rather than silently truncating. Still WebView storage, not native transactional project journal or portable format. New unit and renderer regressions pending.
- PH3-EDITOR-003: native codec regression decodes a flattened opaque PNG with valid synthetic tEXt metadata, reencodes PNG/JPEG/WebP, verifies dimensions, black opaque output and absence of metadata sentinel. This tests native reencoding of already masked pixels, not original-image masking or exhaustive metadata stripping. New native tests pending; no claim of independent physical redaction acceptance.
- Phase 1–3 requirements, RustSec, 24 active languages, video rendering, OCR, P2P, persistent scheduler and all release gates remain open. No merge or release.

## Continuation — native transactional editor snapshots

- HEAD e632ec6: frontend job 145692050085 passed 220 tests including v2 history. Preview 47525693768 reached successful 40x80 opaque-black pixel assertion; failed immediate DOM count after reset. Clear preview synchronously on transform change and wait for DOM detachment, keeping original pixel/undo/redo checks. Web/HTTPS and isolated Wayland/PipeWire passed; native packages and RustSec pending at inspection.
- PH3-PROJECT-003: additive editor_project_slots table created in existing schema-maintenance transaction (gallery user_version remains 12). Native Editor-only IPC writes/reads source-keyed bounded v2 JSON snapshots, SHA-256 integrity, separate explicit and recovery slots and one previous committed version per slot. Existing SQLite WAL and synchronous FULL policy; same-transaction previous/current publication, identical write is a no-op, no source path or media modification. UI explicit Save/Open/Recover and Recover previous saved project; debounced opt-in autosave and serialized IPC. Native errors do not fall back silently; only absent native slot reads existing WebView v1/v2 data. Old localStorage untouched; no automatic deletion. Native validates envelope and storage bounds, frontend still validates all layers and geometry; fingerprint is renderer-provided, not native media attestation. Not encrypted storage or portable project format. Two native regression tests for reopen, independent slots, prior snapshot, forced SQL rollback, invalid input and tamper detection. Preview mock exercises IPC routing only. Current CI pending, no power-loss physical acceptance.
- No native video rendering, complete OCR, P2P, scheduler, 24-locale activation, RustSec remediation or release. All Phase 1–3 requirements remain open.

## Continuation — portable editable project sidecars

- HEAD c95ddff: unified 47526209428 Windows/Linux failed only observed rustfmt check at db/editor_projects.rs:206. Exact emitted line break applied; native project regressions did not execute on that HEAD. Frontend, RustSec, isolated Wayland and PipeWire passed; visual 47526209434, web and HTTPS completed successfully. Previous e632ec6 unified 47525693730 all six jobs passed; Linux 265 native tests passed, Windows 277 passed, both 3 ignored, zero failed. Native flattened_export_reencodes_pixels_without_input_text_metadata passed on both platforms. This confirms the tested native codec/pixel/metadata sentinel only, not exhaustive redaction.
- PH3-PROJECT-004: portable .snapvere-project sidecar contains existing v2 editable history with path-independent fingerprint computed from decoded RGBA tiles and dimensions using a fixed domain label. Existing path-bound local v1/v2 identities unchanged. Matching original image must be opened separately; no embedded source bytes/path. Explicit native file pickers, Editor-only IPC, bounded pinned input and source stamp, existing envelope validator, frontend full layer/transform validator and secure exclusive output. No automatic import into saved slot; user explicitly saves if desired. Prior/current local slots unchanged. Cancellation does not modify state. Visible warning that editable projects may contain hidden layers and undo history, not safe redacted distribution. Twelve active locales translated. New native file roundtrip/no-clobber/mismatch/malformed/oversize test, frontend fingerprint roundtrip and renderer IPC fixture. Exact-head tests pending; physical transfer and native project crash acceptance still open. No source embedding, encryption or arbitrary external format support.
- All Phase 1–3 requirements, 24 active languages, RustSec, complete video rendering, OCR, secure P2P, scheduler and release gates remain open.

## Continuation — dead code and functional correction

- DEAD-TS-001/002: remove retired layer-only history, migrate regression to production unified ProjectHistory, add exported-symbol and IPC-wrapper candidate audit and synthetic tests. See FULL-DEAD-CODE-AUDIT.md.
- PH3-EDITOR-005: six geometric control-point alignment operations, at least two selected visible geometric layers, preserve order, dimensions, original objects and all redaction/pixelation masks, hidden layers and text/step labels. Out-of-schema movement rejected atomically; existing undo/redo records successful alignments. Twelve active locales translated. This aligns control points, not stroke/glyph bounds. Unit regression covers all six positions, protected layers, no-op and undo/redo; exact-head CI pending.
- PH3-EDITOR-006: reuse same 32768 dimension and 50M pixel bounds for editor canvas before allocation, project read/fingerprint and output geometry; test invalid dimensions and valid limits. No change to source files. Browser decoder can still allocate before onload; not full decoder admission or resource acceptance.
- Baseline 2cc9d2a frontend/preview/web/HTTPS passed, native packaging still running at inspection. All prior requirements remain open. No release.

## Continuation — dead IPC retirement and actual offline OCR confidence

- Prior HEAD b8923be: unified 47528411438 all six jobs completed successfully, 223 frontend tests passed, preview 47528411455 and web/HTTPS successful. Review actual audit artifacts and remove two retired IPC paths, stale nontransactional tag implementation and test-only format helper; retain native tray startup, transactional tag mutations and actual Save As parser regression. Strict static IPC consumption gate added in 5a4cd4b. See FULL-DEAD-CODE-AUDIT.md.
- PH3-OCR-002: obtain actual Tesseract 5 mean word confidence via TessBaseAPIMeanTextConf; validate range 0–100, return null for blank results, clear output and confidence on cancellation or invalid input. Native Rust typed result, additive nullable SQLite column with idempotent legacy migration, restore cached score or null, update UI, twelve translated confidence labels; old OCR text retained, no fabricated score. Existing OCR index, source digest, local-only and cancellation safeguards preserved. Reset old result when starting recognition/read and key OCR panel to media ID. C fixture now recognizes actual generated English/Croatian/German raster text, checks exact recognized strings, blank input, cancellation and invalid capacity. Local adapter/test files git blobs ffe78ccb2d5e00332ddd09493a2082b1b990038c and c8a49255b414ba0ffadd9545b7313b3fc805d702 passed; ENG 95 (81.2ms), HRV 96 (76.2ms), DEU 95 (87.0ms). Three clean synthetic raster samples, not calibrated accuracy or broad corpus. CI adds test-only Pillow/font system packages, no shipped dependency change. Native Rust migration/IPC and full CI pending.
- Full Windows OCR provider, per-word confidence, representative multilingual CER/WER corpus, native video rendering, persistent batch queue, physical P2P, RustSec, 24 active UI locales and release remain open. No merge or release.

## Continuation — CI regression remediation and photographic blur

- Prior HEAD 940e05c: unified 47530229828 failed three jobs. Frontend reached successful 222 tests and strict static IPC consumer gate, then failed exact Tesseract symbol allowlist; Windows and Linux test compilation failed on sibling gallery_delete fixtures calling private test helper. Fix both fixture calls to actual transaction, add only TessBaseAPIMeanTextConf to exact reviewed loader allowlist, and enforce Windows cargo test exit status after each command (previous PowerShell sequence masked initial failing test exit). No exemptions or restored retired IPC. Previous preview 47530229987, web/HTTPS, Wayland/PipeWire succeeded; OCR Rust cache migration not yet executed.
- PH3-EDITOR-007: introduce distinct softBlur editable layer; old blur identifier retains pixelation behavior. Bounded separable box filter on composited pixels with premultiplied alpha, clipped rectangle, width/height cap 2048 and at most 1M sampled pixels; large regions downsample, actual output replaces selected area, no external process or new dependency. Twelve localized warning labels, shared existing export/preview/history path, project validator and undo/redo. Final opaque redactions always rendered even if ordinary effects fail; failed export cannot publish partial result. Unit tests for RGB/alpha/bounds, failed-effect mask order, persisted distinct tools, real Chromium pixel-change/undo scenario. Exact-head tests pending. No claim of Gaussian blur, physical native acceptance, or performance at maximum layer count.
- Remaining native video engine, per-word OCR confidence/Windows provider, P2P, persistent scheduler, RustSec, 24 active locales and all release gates remain open.

### PH3-EDITOR-007 follow-up evidence

- Exact HEAD 801ef58: frontend job 145708185913 passed 225 tests, including all three new blur regressions, strict IPC consumer gate, source backdoor-pattern guard (235 files), and 116/116 IPC contracts and origin checks. Wayland/PipeWire, web and HTTPS passed. Preview job 145708185968 failed at the old exact count of 12 tools, before the new pixel scenario. Correct expected count to 13 and enumerate all thirteen names, preserving pixel and undo assertions. New native jobs still running at inspection.
- Local exact Git blob e89e2418b65757b3a89032cbd54c9790633967be (editorBlur.ts) compiled with strict TypeScript and passed 405 deterministic comparisons against a separate brute-force 2D premultiplied-alpha reference across dimensions 1–9 and five radius pairs; maximum difference one 8-bit channel value. Reference regression added to the existing test suite. Isolated 1024x1024 CPU filtering, radius 12, Node 22.16.0, five samples: 64.66, 69.54, 71.95, 78.41, 91.41 ms (median 71.95 ms). Excludes browser canvas readback/upload, redraw, export and native WebView performance.
- Local SQLite 3.46.1 using exact schema blob c08c70ef70e7b525000cae546cc927d01bddc356 and SQL from db/ocr.rs: legacy nullable confidence migration twice, old FTS text preserved, updated score retained after reopen, FTS replacement, -1/101 rejected, cascade deletion passed. Minimal supporting schema fixture, not complete Rust database integration or physical power-loss acceptance.

- Native Linux job 145708185993 on 801ef58 confirmed both actual OCR confidence migration and OCR index replacement tests passed, plus portable project and recovery tests. Overall result 268 passed, one failed, three ignored. Sole failure: gallery_pages_ten_thousand_real_mixed_media_files nested a tag transaction inside its bulk fixture transaction. Commit the 10,000 media fixture rows first; then tag the same 1,000 IDs in production transactions of 100. Preserve every file/digest, all pagination and exact 1,000-tagged-media assertions. No production transaction weakening. New exact-head native acceptance pending.


### Native GIF segment export increment

A real cross-platform Rust GIF trim command, reached from registered GIF media actions, exports a selected centisecond interval through a native destination picker and existing exclusive publication helper. The indexed palette and full-frame pixels are preserved; the new GIF loops independently. Only full-canvas opaque GIF frames with supported timing are admitted; partial/transparency-dependent frames, zero/1cs delays, out-of-range intervals and invalid palette indices fail closed. Input limit 512 MiB, 4,194,304 pixels, 100,000 frames, 24-hour timeline. Cooperative cancellation uses the existing operation ticket, and source size/mtime is checked before and after rendering. No source path supplied by renderer; no original overwritten. Picker cancellation is normal. Tests cover encoded frame data and delays, invalid interval and cancellation; exact-head native execution pending. Output is an explicit new external file, not automatically registered in the gallery. No MP4 trim, audio, split/merge, full video project or native renderer parity is claimed. All 24 requested locale codes have new feature copy; 12 additional app locales remain disabled pending whole-app translation and linguistic acceptance. Native picker title remains English. No new dependency or release gate bypass.
