# Visual acceptance

Status: reference ingestion is not visual acceptance. No RGB parity or native capture claim follows from merely importing the references.

For every approved reference, record the reference ID, original dimensions, state, locale, platform, DPI, fixture content, implementation, actual screenshot, differing pixel count and RGB metrics. Produce reference/actual/diff/overlay/report artifacts. Compare like-for-like under deterministic platform-specific rendering. Target zero unapproved differences; dynamic masks must be narrowly documented and cannot conceal app deviations.

Test the original 1586 × 992 reference dimensions and 1280 × 720, 1366 × 768, 1920 × 1080, 2560 × 1440 at supported 100%, 125%, 150% and 200% DPI. For dimensions or platforms without owner reference images, use responsive acceptance tests and explicitly approved platform-specific baselines, not fabricated owner references.

Check layout, sizes, typography, colors, gradients, icon geometry, state-specific controls, empty states, hover/focus/disabled states, clipping, overlap and long translations. Reference images remain immutable unless the owner explicitly approves an update. Actual installed-application English screenshots are required for marketing.

Do not mark an unimplemented, untested or non-comparable screen accepted. Existing CI must preserve reference integrity and eventually require actual native visual regression evidence before stable release.

## Classified reference variants

All eleven original images have been visually inspected and classified in the manifest. Reference 03 (Capture with Quick options) and reference 11 (combined Capture and Library) are distinct approved source layouts, not interchangeable screenshots of a single state. Reference 05 includes a separately decorated Settings window and a visible background Home window; reference 10 contains a modal over the combined layout. Native composition, DPI and deterministic fixture state must be recorded before pixel comparison. Reference 06 and other example values are illustrative fixtures, never live statistics.

No approved screenshot for the standalone Image Studio, Video Studio, or instant annotation toolbar is included in this set. Those layouts are proposals until separately approved. The legacy light-host browser checks now assert dark rendering, rather than treating light application screenshots as approved baselines.

## Official reference comparison

Place genuine captures of the comparable native UI states in a separate directory, named `reference-01.png` through `reference-11.png`. Record capture environment and commit independently. Run:

```sh
python tools/compare_ui_references.py --official --actual-dir /path/to/native-captures --report-dir /path/to/visual-audit
```

This mode verifies the preserved original files before comparing, reports missing captures explicitly, rejects dimensions that differ, produces RGB difference images, and requires exact equality for every one of the eleven images. It does not certify native capture provenance, functional acceptance or unreferenced screens. Do not copy the baseline into the actual directory or treat a green browser-preview inventory as this acceptance.

## Measured reference colors and fresh preview evidence

`python tools/measure_brand_references.py --out artifacts/reference-measurements.json` verifies all 11 original images and measures exact RGB distributions, medians, means and extrema. It also samples explicitly selected unscaled surface rectangles in references 03 and 11. These are composited raster measurements, not inferred CSS design tokens or a native acceptance certificate. The visual CI publishes these measurements separately and captures into a new runner-local directory so tracked historical PNGs cannot count as new screenshots.

## Reference 01 profile geometry

The reference shows vertically stacked profile cards in a wider left panel and a narrower details panel. Integrated Home profile preview now follows that ordering and exposes actual preset format, frame rate and input states. All eight real presets and six existing private slots are retained rather than manufacturing the three named example profiles. Browser regression verifies the stack, panel ordering, card height, metadata and overflow. Home navigation and named slot renaming are implemented; duplicate/default/destination workflow and native exact RGB comparison remain open.

## Reference 02 dedicated batch layout

The dedicated Batch workspace now precedes the Library toolbar, uses a single active navigation entry, moves the existing import and open-folder commands into the first panel above the empty state, and uses three measured-proportion panels at wide viewports. Search, filters and other Library actions remain reachable below. The duplicate capture empty state is suppressed only after an empty successful load with no more pages or hidden recent item. The compact Library selection state is unaffected. Browser checks cover panel geometry, navigation state and command placement. The reference's ordered action queue, rename/convert controls and exact native raster match remain unimplemented; no fake queue or batch execution controls are displayed.

## Reference 03 expanded Capture composition

Expanded Quick options now reveals the capture introduction and places a bordered Recent captures area before the full Library controls, with a working View library command. Its four-column layout preserves the existing session-only full-screen format/schedule controls and settings links. The closed composition remains reference 11. No fictitious save path or screenshot cursor switch was introduced; actual screenshot cursor support and native reference geometry/RGB acceptance remain open. The browser test checks panel order, navigation and four-column overflow, not exact pixel equality.

Reference 03 destination follow-up: Home reads the effective native gallery path through an origin-checked, read-only command using the same directory resolver as capture persistence. Settings remains the only editor of the saved destination. Focus and Quick options opening refresh the displayed path; failed reads clear the previous path rather than inventing a default. Browser fixtures cover refresh and error presentation, not physical filesystem acceptance. Screenshot cursor inclusion still requires native implementation; the existing recording cursor settings link remains accurately labeled.

Reference 03 screenshot cursor: Windows monitor screenshots now optionally composite the real OS cursor using the existing recording cursor decoder with RGBA-aware blending. The persisted screenshotCursor preference defaults off, is isolated from recording and is writable only by Home through a typed boolean command. Region captures composite before opening the frozen overlay; fullscreen, selected monitors, combined desktop region and tray capture use the same setting. Linux and individual window screenshots do not yet support this integration; the UI labels the supported scope. Hidden or undecodable cursors are not fabricated; physical Windows cursor shape, DPI, backend exclusion, and multi-monitor timing require native acceptance. Added native blend tests and mocked UI preference checks; exact reference acceptance remains open.

## Embedded Settings candidate

Capture, Recording and Save now reuse the existing Settings controls inside Home. The original reference 05 is unchanged and intentionally retains its original separate-window composition; exact RGB equality cannot be claimed for the integrated composition. Reference 10 is retired by explicit owner direction; no account window remains. General/Hotkeys/Privacy/About and tray Settings are now integrated (see follow-up below); the native editor remains separate pending privilege-scoped migration. Preserve capture overlays, recording controls and native filesystem consent.

### Settings integration follow-up
All seven ordinary Settings tabs now use the Home brandbar and workspace. The Settings tray action no longer creates a native window. Existing standalone route remains only for compatibility/fixtures. Reference 05 composition deviation remains explicit; no reference raster was edited or marked accepted.

### Retired reference 10 — owner-directed product change
The original sign-in raster remains immutable for historical reference integrity. Account registration, authentication, and hosted storage are no longer part of the application. Do not reproduce that screen or claim pixel parity for it. Verify the retained Home composition without account controls, and report reference 10 as not applicable to the current product. The official eleven-image comparison remains an archival exact-raster check, not a substitute for native acceptance of the revised product. The other ten references and all eleven original files remain unchanged.

Settings interaction acceptance: screenshot quality now has the same accessible label as recording quality. The existing branded range controls retain their original presentation while pending native writes are serialized; the visual preview test exercises rapid consecutive quality changes and the final stored value. This does not constitute a native reference 05 raster match.

## Home image workspace integration

The region-capture Edit action now requests an integrated Image Editor in the existing Home window. Native source tokens remain required for project access, export, clipboard and gallery writes. The pending native session is read on Home mount as well as on the navigation event, and another capture cannot replace an active session. Home's existing workspace remains mounted but hidden/inert; video playback pauses when the editor is active. The shared brandbar is rendered once. The explicit editor Close action writes a recovery snapshot of edited history before revoking the source session, and failure keeps the workspace open. Settings requests remain pending until the image editor closes. Native update installation is blocked while any image session is active. The standalone editor hash remains a frontend fixture route only; it is no longer a production native window. Existing PNG originals and archived reference compositions remain untouched. This change does not constitute a native RGB match or complete cross-monitor acceptance.

### Registered image reopening and exit protection

The PNG viewer now offers an Image Editor action using a registered media ID. The native command resolves that ID from SQLite and uses the existing verified source/session admission, not a renderer-provided path. This makes the saved project and recovery controls reachable after a normal app restart. Non-PNG sources are not advertised. Explicit app exit is deferred while an editor session is active, bringing Home back rather than adding a confirmation popup. A failed editor close remains visible at the top of the editor. Hard process termination and power loss are not covered by this exit protection; continuous autosave is still opt-in. The original source path remains part of the legacy project fingerprint; rename migration and independently derived native project-key verification remain open.

## Single-window lifecycle acceptance follow-up

Reference 05's separate window and background Home composition are retained only in the immutable original. The current Settings workspace uses one shared Home brandbar and the original dark visual language; exact whole-image RGB equality is not claimed. Reference 10 remains not applicable (owner decision). Recheck the native Home work area on focus and DPI changes, without resizing minimized, maximized or fullscreen windows. An integrated editor must not inherit the hidden Viewer's fullscreen ownership. Native mixed-DPI, monitor disconnect, sleep/resume, focus and compact-window interaction tests remain required; source changes and browser preview artifacts do not certify them.

## Current-product visual evidence

Use the existing Windows native capture helper for states reference-01 through reference-09 and reference-11. For example, on a real Windows 10/11 desktop running the intended build:

```powershell
.\tools\windows-native-capture.ps1 -State reference-05 -Theme dark -Commit <full-commit-sha> -Locale en -Fixture 'Recording settings, empty gallery, deterministic settings'
```

Collect the PNG and matching metadata sidecar for each applicable state at one DPI and commit. Run:

```sh
python tools/compare_ui_references.py --current-product --commit <full-commit-sha> --actual-dir /path/to/captures --report-dir /path/to/new-audit
```

This diagnostic requires image hash, declared commit, English/dark state, fixture, native-source declaration and supported DPI metadata. It produces separate reference, actual, difference and overlay images for equal-sized captures. Reference 05 receives diagnostic metrics but requires independent review of integrated Settings, not whole-raster equality. Reference 10 remains archived and is not captured. The nine other references still require zero RGB differences. A successful diagnostic does not authenticate hardware provenance, certify mixed-DPI coverage, certify functional acceptance or approve a release. Use a fresh output directory for each audit. The original eleven-raster archival mode remains unchanged.


## Current candidate reconciliation — 2026-12-09

Current v1.0.16 candidate: the 11 original images remain immutable; reference 10 (retired sign-in) is archival and reference 05 requires integrated Settings review. The README v1.0.9 assets are English frontend fixture previews, not native installed screenshots. Do not claim 1:1 visual acceptance or relabel historical PNGs until actual exact-revision device captures and review exist. See [current status](../docs/CURRENT-STATUS.md).

## Native Linux marketing candidate collection

Unified Linux QA now runs the executable extracted from the newly built DEB in an isolated X11 virtual display, with a clean local profile and no browser IPC fixtures. The capture is scoped to the visible application window owned by the launched PID. The artifact includes a Home PNG and machine-readable provenance. This is a real native-runtime candidate, not an installed physical-device screenshot, reference comparison or approved marketing image. Review English text, dark theme, correctness, privacy and rendering manually before committing the unmodified PNG and provenance under docs/screenshots. Do not copy fixture or reference images into the current marketing set. Windows and other native screen states remain required.

The first packaged capture attempt timed out after successful package staging (run 49024913788). Release mode writes native readiness into the isolated app-data diagnostic log, while stdout logging is debug-only. The capture helper now checks that file as well as native window identity, with bounded diagnostic output on failure. Capture execution and manual review remain pending.
