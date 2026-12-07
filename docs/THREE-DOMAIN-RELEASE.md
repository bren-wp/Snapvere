# Owner-approved three-domain release contract

- `deploy/web-design/snapvere.com/`: owner-supplied marketing baseline, without the account service. Keep the Cloud promotional section and planned capacities; early-access consent is independent of account registration.
- `deploy/web-design/update.snapvere.com/`: owner-supplied presentation. The maintained, independently authenticated native catalog and download backend must be used at package time.
- `deploy/web-design/snpv.re/`: owner-supplied short-link presentation, using current link/direct-transfer backend and browser protocol.
- Import the sanitized source-only baseline before the stable release gate. Never commit the original archives' legacy binaries or secrets.
- Each published release builds three domain-root ZIPs. Marketing version, installer sizes and SHA-256 values come from the same immutable release asset inventory. The other domains are regenerated and the sharing release marker records that version. Web artifacts must be uploaded to their respective hosts using a separately authorized deployment process.
- Publish the update artifact and backend before atomically switching stable.json. Preserve external private storage, download-gate state, short links and keys. Remove retired account code from public roots without deleting private records.
- Windows current-user NSIS is the first native installer path. MSI, portable Windows, Linux DEB and AppImage need real installation and rollback acceptance. Never bypass signature or compatibility checks. Older unsigned application builds may need one trusted bootstrap installation.
