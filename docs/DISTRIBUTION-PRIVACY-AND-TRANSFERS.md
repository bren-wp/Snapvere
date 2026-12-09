# Snapvere distribution, offline safety and optional transfer specification

Latest published desktop release: **v1.0.15** (2026-12-09 16:43 UTC, nine assets, source `2793685743df72c5aae4e5b3644a92cabecfe164`). Current development candidate: **v1.0.16** ([PR #91](https://github.com/bren-wp/Snapvere/pull/91)), not published. See [current release and capability status](CURRENT-STATUS.md). Historical CI is not current-head certification.

Published assets: Snapvere-Portable.exe, Snapvere-Setup.exe, Snapvere-Setup.msi, Snapvere-Update.exe, Snapvere-Linux-amd64.deb, Snapvere-Linux-x86_64.AppImage, Snapvere-SBOM.cdx.json, SHA256SUMS.txt and Snapvere-update-stable.json.

## Native releases and architectures

| Target | Release artifact | Actual status |
|---|---|---|
| Windows x86_64 (64-bit) | Portable EXE, NSIS Setup EXE, WiX MSI, dedicated current-user NSIS Update EXE | Published in v1.0.15; real-device QA/signing not established by publication |
| Linux x86_64 Debian/Ubuntu | DEB | Published in v1.0.15; runtime QA remains separately tracked |
| Linux x86_64 multiple distributions | AppImage | Published in v1.0.15; glibc/WebKitGTK/Wayland constraints |
| Linux x86_64 Fedora/RPM family | RPM | **QA-only experimental build**; no published support yet |
| Windows x86 (32-bit) | none | Not compiled; needs target-specific build/test and dependencies |
| Windows ARM64 | none | Not compiled; needs ARM64 native build/test and signing |
| Linux ARM64 | none | Not compiled; needs aarch64 build/test and native distro QA |

The term "x84" is not a recognized CPU target. Common targets are 32-bit
x86/i686, 64-bit x86_64/amd64 and 64-bit ARM/aarch64. A single executable
cannot simultaneously embed all of them. Linux "portable" does not mean no
runtime dependencies. Publish clear architecture and compatibility metadata.

## Captures remain local by default

No new FTP, SFTP, WebDAV or cloud-network code is added by these changes.
The current native Save As file picker can export to a folder the **user
explicitly chooses**, including an existing locally mounted or synchronized
folder. Snapvere itself does not authenticate to or upload to that service.
A third-party sync application may upload files placed in its folder under
that application's terms; label this clearly if exposed in UI later.

Desktop accounts, Cloud storage, synchronization and subscriptions are retired permanently. Do not revive the old transfer-service proposal. Local export and clipboard require no network; explicit online sharing is independent and consent-based, subject to the [sharing service contract](../services/sharing/README.md). Local backup must not depend on remote storage. Optional update checks use the [update trust contract](UPDATE-SERVER.md).

## Distribution statistics and native experience

Do not add covert install/uninstall telemetry, hardware fingerprints, hidden identifiers or mandatory tracking. Existing release asset download counts can be used as aggregate download metrics; they are not verified installs or uninstalls. Any future installation lifecycle statistics must be transparently described, optional, disabled by default, minimized, and independent of local functionality; no persistent device identifier or media metadata. Offline uninstall and portable deletion cannot reliably be counted. Explicit sharing and update workflows should avoid unnecessary browser navigation without hiding security, payment or privacy information.
