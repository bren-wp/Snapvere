# Snapvere account architecture — initial source audit

Baseline: main 568f5eed, v1.0.8, PR #79 merged. No active development PR at baseline. Last five main workflow runs inspected were successful, not evidence for this change.

## Findings

- Home.tsx exposed Cloud as a workspace and a Free plan badge. CloudLibraryPanel mounted account, sign-in, registration, recovery and legacy token controls in nested disclosures. Sign-in requested media immediately after account verification.
- identity.php requires account ID, verified email and password; existing identities are account scoped with no unique global index. Removing account ID without a locked index migration and duplicate resolution would break existing users. Account enumeration and global abuse controls must be addressed before email-only sign-in.
- Existing device sessions are scoped to a single renderer; Windows remember/resume uses DPAPI-wrapped records. No equivalent verified Linux credential store or cross-window session authority established. Existing registration/reset preserve legacy primary access and manually saved token workflow.
- The current patch intentionally preserves PHP contract and all local data. Dialog is a WebView modal, not a second privileged Tauri window. Existing protected session handling and access scopes are unchanged. Existing account panel retains real device and billing data. Only the authenticated account surface links to Cloud Library.

## Acceptance gates

- Pending: TypeScript build, existing unit/security suite, Windows/Linux native CI, actual modal focus/keyboard, dark/light and DPI tests, offline and legacy account end-to-end testing.
- Pending: verified email identity migration, global rate limiting, MFA challenge, idempotent registration and verification, consent and reset, native credential vault and session engine, full account center, actual production HTTPS/mail testing, 24 locales and all 30 product phases.
- No production release or deployment authorized by this audit. No test disabled, no dependency change, no fabricated UI screenshots.

## Second implementation slice

- Preserve the active Cloud copy view when reopening the modal while an operation is running. Distinct guest mode keys clear previous form state when switching flows; interrupted registration restart/resume across mode changes still needs a durable safe protocol.
- Added localized password visibility control and confirmation field (12 implemented languages). Server identity contract remains unchanged.
- Updated real rendered Chromium preview acceptance to assert no guest Cloud navigation/Free plan, mutually exclusive login/registration/recovery/legacy views, password visibility, Escape/focus, small viewport and DPI fixtures, and light theme. Three additional English preview captures requested; not physical native screenshots or production account acceptance. No test disabled. New CI pending.

## Registration retry and visual regression remediation

- Visual workflow 47229547797 failed at the immediate Account ID visibility assertion while the lazy modal was loading (comparator 5 tests passed). The test now waits for the actual field, preserves the assertion, and records unexpected Cloud requests. Explicit Tab boundary handling added to the existing modal.
- PHP registration uses a private deterministic staging directory under the existing registration lock. It preserves pending proof until account publication and acknowledges an exact retry only when the current token, password, verified email and unexpired hashed proof match. Existing token lookups are never overwritten; only the exact staged reservation can resume. No new session/credential or account is created on successful replay. Isolated HTTP regression covers mismatches, unchanged completed state, interrupted staging and receipt expiry. Expired/orphan stage cleanup and physical power-loss remain open; no production migration/deployment performed. CI pending.

## Secure email index and two-stage device authentication candidate

- Previous Chromium visual workflow 47230171136 passed. Unified quality 47230171166 failed the localization source test for literal modal close glyph; replaced it with the existing icon library and localized accessibility label, not a test exception.
- Added explicit CLI migration of verified email identities into a private, HMAC-keyed per-mailbox index. The index is published by same-root directory rename; existing account files and tokens are not rewritten. Case-folded duplicate mailboxes are quarantined from email-only lookup (legacy ID-based sign-in remains). New identity verification and registration completion share a root lock and reserve a unique mailbox only after proof. A failed publication can leave a fail-closed orphan reservation; operator reconciliation and power-loss tests remain open. No automatic account merging.
- Added email-only device login endpoints with uniform failure responses, dummy password verification, bounded durable IP/mailbox rate buckets, server-issued five-minute MFA challenge bound to the exact credential state and requested token, five factor attempts, single-use completion, and scoped existing device session issuance. Legacy ID-based endpoints remain unchanged. Timing equality across historical password hashes is not claimed; host-level abuse controls remain required.
- Isolated PHP lifecycle tests cover migration, duplicate denial, correct/incorrect sign-in, existing media access, MFA token binding/replay/rotation, duplicate registration rejection and new mailbox indexing. New frontend integration, email-only reset, UI account categories, OS vault, 24 locales, native visual verification, production migration and live mail acceptance remain pending. No production deployment or user data changes.

## Desktop email authentication, challenge separation and development version

- Standard desktop login now posts email/password plus an internally generated token to the migrated email endpoint. A valid server MFA challenge switches to a separate modal surface with the factor only; password is cleared before transport, no Account ID or password is sent during factor completion. The legacy ID-based form is available exclusively via the recovery surface, retaining existing accounts and duplicate-mailbox access. Header localization is in an independent copy module so the account components are not statically imported by Home. Closing guest modal aborts current work and unmounts guest forms; restart-safe registration drafts remain open.
- Windows-only Remember me uses the existing native DPAPI wrapping and does not replace an unrelated saved sign-in. No plaintext token/password persisted, no new Tauri permission; ciphertext storage remains the previous localStorage design. Linux OS keyring and independent native session authority remain open. No broadening of scoped device privileges.
- Added client response contract tests and rendered guest/MFA/legacy route acceptance with isolated network fixtures. No production mock or new dependency. Previous web package 47231463056 passed including PHP lifecycle; previous quality 47231463074 passed typecheck/unit (150 tests) but duplicate tag gate rejected v1.0.8. Development npm, lock, Tauri and Cargo manifests now aligned to v1.0.9; no tag or release published. Exact new CI and real production migration pending.

## Versioned registration policy and recoverable modern signup

- Visual workflow 47232116880 failed to observe the new MFA transition. Source inspection found static index.html connect-src excluded both HTTPS origins already approved by Tauri configuration. Matched only those two exact origins; no wildcard or unsafe CSP relaxation. Added an explicit source regression; new rendered challenge acceptance pending.
- Added modern registration API: private operator-approved versioned terms/privacy document, digest-bound explicit acceptance, minimum 15 Unicode code points within the existing bcrypt byte bound, repeated-password rejection, server-generated registration ID, bounded persistent password hash/proof/consent draft, same-password restart recovery without duplicate mail, no account until proof. Legacy new signup is blocked when approved policy is active; old pending requests retain their protocol. Modern verified staging can rebind a lost volatile token only after exact mailbox/code/password/policy proof, before account publication. Old reserved token cannot authorize the published account. Completion retains consent version/digest/time; no plaintext credential stored by the server.
- Existing public site privacy text still incorrectly describes a no-account product. No unapproved legal terms or live consent document fabricated; operator must provide the actual approved terms/privacy text and archive its exact version. Modern registration fails closed without it. Isolated HTTP test provisions an explicit test-only document and verifies the interrupted registration boundary, mismatched acceptance, legacy bypass denial and existing account access. New desktop registration UI and real legal review/deployment pending.
