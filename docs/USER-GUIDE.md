# Snapvere by Brendigo — user guide

This guide covers the Windows/Linux Tauri/Rust repository edition. The latest published release observed on 16 December 2026 is [v1.0.20](https://github.com/bren-wp/Snapvere/releases/tag/v1.0.20). Use the explicit release page for downloads; v1.0.21 is an unreleased development candidate. See [current status](CURRENT-STATUS.md) for development and platform limitations.

## Install and start

1. Download the matching repository edition from [GitHub Releases](https://github.com/bren-wp/Snapvere/releases) or the [Tauri download page](https://snapvere.com/download/tauri/). Do not use a WinUI/.NET installer to update this edition.
2. On Windows 10/11 x64, choose the portable EXE or NSIS Setup according to your intended installation. Historical MSI installations are not eligible for automatic NSIS migration. WebView2 is required. The dedicated Update EXE is for compatible current-user NSIS installations only. Linux x86_64 users choose DEB or AppImage according to their distribution and system libraries.
3. Compare the package SHA-256 with SHA256SUMS.txt from the same immutable official release. Unsigned Windows packages may show a security warning; hashes alone do not establish publisher identity. Do not run unexpected or mismatched files.
4. Open Snapvere. No account, payment or internet connection is necessary for local work. Keep sufficient disk space for recordings and preserve your existing data before upgrades.

## Capture and edit

Use the capture controls or configured keyboard shortcuts to select a region or screen. Select the intended monitor when offered; cancel an incorrect selection rather than accepting a mismatched frame. Use the image editor to annotate, draw arrows, shapes, highlights and text. Save or copy the output explicitly. Preserve the source when experimenting with edits. If sensitive material is present, inspect the exported pixels and metadata before sharing; do not assume an editable overlay permanently removes information.

## Recording and playback

Choose the available recording format, region/monitor, frame rate, cursor, microphone and system-audio options in recording preferences. Set a local output folder with adequate space. Start, pause/resume and stop using the recording controls; allow finalization to finish before quitting. Verify playback and sound from the saved file. The requested frame rate is not a guarantee of actual delivery. Platform audio, MP4, cursor zoom and experimental Linux capabilities require compatible devices and acceptance; unsupported options must not be presented as working. Keep the original file when exporting or trimming. Complete multi-clip editing is not certified.

## Media library and OCR

Use the local gallery to import supported PNG, JPEG, WebP and GIF files without re-encoding their originals. Preview generation does not replace the source file. Format and size limits apply; video support varies by platform. Use the local gallery to browse captures and recordings, filter/search names and tags, organize collections, preview and export. Verify the destination before copying or moving; confirm destructive actions only when intended. Local OCR depends on available native implementation and installed models. Do not interpret indexing as Cloud upload. Preserve the local media folder together with the gallery data. If a file or thumbnail is missing, do not delete recovery evidence or force reimport until the original is located.

## Preferences and accessibility

Settings provides capture, recording, hotkeys, save, general, privacy and about controls within the original interface. Choose the supported language (English default), verify shortcut conflicts and save destination. The desktop is dark-only. Native window/overlay behavior depends on OS permissions, monitor scaling and compositor. The 24-language target is not yet fully activated; see [localization](LOCALIZATION.md).

## Sharing and updates

Clipboard and local export work offline. Only initiate online sharing when you intend to transmit the selected content; verify destination, expiry and any access protection actually offered. No account or Cloud library is provided. Updates are optional network operations. Check official release identity and compatible package type; close active recording/editing safely before installation. Use manual downloads where the native updater does not support your format. Never downgrade across a data schema migration or treat a staged installer as proof of successful installation. Back up captures, database and projects before upgrades. See [update policy](UPDATE-SERVER.md) and [recovery boundaries](RECOVERY-CATALOG.md).

## Troubleshooting

| Symptom | Safe next action |
|---|---|
| Black/empty capture | Cancel; check protected content, screen permission, intended display and DPI. Do not save an empty overlay as a valid capture. |
| Shortcut does not work | Check configured binding and OS/application conflicts; use the visible capture control as a fallback. |
| Missing Linux recording audio | Check available PipeWire/portal support and permission; do not assume unsupported MP4/audio paths are production-ready. |
| Recording stops or disk fills | Preserve the partial output and journal; free space independently, allow finalization/recovery and verify the result. |
| Missing media or failed restore | Preserve original files and database together; do not overwrite or delete staging/recovery data. |
| Update is unavailable or rejected | Check edition, installed package format, version, official origin and release availability; do not bypass native trust checks. |

## Support and privacy

Use the [official product site](https://snapvere.com/) and [GitHub repository](https://github.com/bren-wp/Snapvere). Include edition/version, OS, package type, steps and sanitized diagnostic details. Do not post private captures, access tokens, share secrets or sensitive file paths. See [privacy](https://snapvere.com/privacy/), [commercial EULA](../legal/SNAPVERE-COMMERCIAL-EULA.txt) and [technical documentation](README.md).
