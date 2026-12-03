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
