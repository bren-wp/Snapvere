# Snapvere distribution, offline safety and optional transfer specification

Latest published desktop release: **v1.0.8** (2026-12-03 23:13 UTC, eight assets). Current development candidate: **v1.0.9** (PR #81); not published at this documentation baseline. Exact-revision CI, package verification and physical acceptance remain separate gates.

Published assets: Snapvere-Portable.exe, Snapvere-Setup.exe, Snapvere-Setup.msi, Snapvere-Linux-amd64.deb, Snapvere-Linux-x86_64.AppImage, Snapvere-SBOM.cdx.json, SHA256SUMS.txt and Snapvere-update-stable.json. The table below distinguishes published packages from unverified runtime acceptance.

## Native releases and architectures

| Target | Release artifact | Actual status |
|---|---|---|
| Windows x86_64 (64-bit) | Portable EXE, NSIS Setup EXE, WiX MSI | Published in v1.0.8; real-device QA/signing not established by publication |
| Linux x86_64 Debian/Ubuntu | DEB | Published in v1.0.8; runtime QA remains separately tracked |
| Linux x86_64 multiple distributions | AppImage | Published in v1.0.8; glibc/WebKitGTK/Wayland constraints |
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

A future optional transfer module should require:

1. A separate disabled-by-default per-service connection with explicit consent
   and an individual file/batch Send action; never auto-upload screenshots.
2. **SFTP** (SSH host-key verification), HTTPS with certificate validation,
   or WebDAV over HTTPS. Plain FTP must not carry passwords or private media.
3. OS-protected credential storage, no plaintext tokens in SQLite/settings,
   secure account removal, credential rotation and no logging of secrets.
4. Private destination validation, path traversal/symlink protection and
   no untrusted file overwrite; durable resumable uploads and checked integrity.
5. Local-only operation when offline, visible transfer queue, cancel/retry,
   bandwidth/rate limits, explicit deletion controls and privacy-policy updates.
6. No vendor-specific cloud registration until a real, audited hosted backend
   exists with account recovery, access control, retention and deletion policies.
7. Threat-model review and cross-platform integration QA before enabling
   network privileges in Tauri capabilities or Content Security Policy.

Direct upload and the proposed self-hosted Snapvere cloud are **not shipped**
in v0.2.26 and are not claimed available by this document.

## Distribution statistics and native experience

Do not add covert install/uninstall telemetry, hardware fingerprints, hidden identifiers or mandatory tracking. Existing release asset download counts can be used as aggregate download metrics; they are not verified installs or uninstalls. Any future installation lifecycle statistics must be transparently described, optional, disabled by default, minimized, and independent of local functionality; no persistent device identifier or media metadata. Offline uninstall and portable deletion cannot reliably be counted. In-app account and update workflows should avoid unnecessary browser navigation without hiding security, payment or privacy information.
