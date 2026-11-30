SNAPVERE PRIVATE SHARING — English deployment

INSTALL / UPGRADE
Extract the contents directly into the snpv.re document root, including the hidden .htaccess file. Use 64-bit PHP 8.1+ with fsync, Apache 2.4 with mod_rewrite and AllowOverride for the supplied rules, HTTPS, and Authorization header forwarding. Set PHP post_max_size above 16 MiB for legacy uploads; resumable requests use 256 KiB chunks. Set request timeouts, worker limits, temporary storage and proxy body limits for both uploads and verified downloads. No setup page, account, database or Node process is required for this PHP package.

Before replacing public files, back up the existing document root and the private data directory (including its original key) using your hosting backup facilities. Preserve SNAPVERE_SHARE_STORAGE and its original contents and permissions. Never put the key, media, upload checkpoints or transaction receipts in any web document root. Do not mix the PHP and Node storage formats. Deploy the frontend and backend files together during a maintenance window; do not delete, reset or re-key existing private storage.

The first authorized desktop grant or short-link creation initializes a private directory and random secret under the PHP account's home. If the host has no suitable private writable home, configure SNAPVERE_SHARE_STORAGE to a private absolute path outside every public root, with directory permissions 0700. Existing private storage must retain its original key. A missing key in a nonempty store fails closed. No credentials are included.

FEATURES
- Open private PNG, JPEG, GIF, WebP and MP4 links. View the original, copy the share URL or download verified media as an attachment.
- Desktop resumable uploads: 64 MiB total per file, 256 KiB ordered blocks, SHA-256 binding, one-use upload grant and explicit native consent. The legacy direct upload API remains limited to 16 MiB. Select media expiry of one hour, one day or seven days.
- Recovery with the same still-valid grant and identical content; fully written uncommitted chunks can be retried. Authenticated prepared publication can recover the final rename. Incomplete/unknown staging is preserved, not silently deleted.
- Standalone public HTTP/HTTPS URL shortening: 22-character random identifiers for new links, legacy 43-character short identifiers accepted. Short links expire after one hour, one day or seven days (default: one day). An explicit destination preview precedes external navigation.
- Independent 43-character private revoke codes for media and short URLs. Save the private code separately in a secure place. The Manage a link form accepts the URL and code even after closing the page. Recipients need only the view URL. Revocation does not recall copies already downloaded.
- No automatic browser uploads, no account, no automatic browser persistence of revoke codes. Link capabilities are secrets; this is not end-to-end encryption.

OPERATING LIMITS
The service shares an anonymous issuance budget of four per direct connection IP and sixty globally per hour. This is not user authentication. The PHP private store uses a conservative 2 GiB quota and 64 MiB free-space headroom; finish requires additional assembly space. Verified downloads use an OS temporary file, so keep temporary storage private and provision appropriate worker and filesystem quotas. The actual upload cap is 64 MiB; Multi-GiB, full media decoding, OS credential vault integration, E2EE and physical crash acceptance remain outstanding.

Recognized expired records are cleaned in bounded request-driven batches. Unrecognized or damaged records, incomplete prepared transactions and some consumed-grant journals may require operator review; do not delete them indiscriminately. Run the CLI-only maintenance script periodically under the same PHP service account, using the identical private storage environment: php /absolute/document/root/maintenance.php. It takes the existing exclusive store lock, does not initialize or re-key storage, and reports counts without credentials. Configure cron externally; no scheduler is silently installed. Schedule independent retention monitoring and backup, configure host-side abuse reporting, rate limits and capacity monitoring, and avoid logging credentials or private link paths. An active transfer may finish after revocation or expiry.

ACCEPTANCE AFTER DEPLOYMENT
Using a disposable test capture, create a private link from the desktop, open it in a separate browser, compare its download against the original SHA-256, test range playback, then revoke with its private code. Create a standalone short link, verify its destination preview and revoke it using the management form. Confirm existing links and private storage are still available before ending the maintenance window. Do not treat local HTTP tests as proof of production hosting or physical crash durability.

New media publications use HMAC-authenticated metadata. Preserve the existing key. Legacy unsigned records remain readable and are not silently migrated. The signed metadata format does not protect against complete storage rollback or stripping version and MAC to imitate a legacy record.
