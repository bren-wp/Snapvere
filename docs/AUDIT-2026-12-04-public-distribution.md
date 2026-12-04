# Snapvere — public distribution corrective acceptance

## 2026-12-04 — PR #81 public distribution remediation

- Exact prior failure: [frontend job 145212329960](https://github.com/bren-wp/Snapvere/actions/runs/47382000291/job/145212329960), `check_public_distribution.py` rejected the absolute license href in download/index.html.
- Canonical root-relative license navigation restored in all three download templates; existing assertion retained and extended to the Tauri and legacy routes. Sitemap includes canonical download and legacy routes (the Tauri alias has the current download canonical).
- Existing CSP headers and hashes unchanged; no inline script changed. Earlier MIT grants and third-party rights preserved. Release candidate 1.0.9 requires successful exact-HEAD and post-merge CI; latest published release remains 1.0.8 at inspection. No physical QA or package publication claimed.

### Follow-up: hosted billing authorization guard

Exact HEAD 0634720, quality run [47385050881](https://github.com/bren-wp/Snapvere/actions/runs/47385050881), frontend job [145225213784](https://github.com/bren-wp/Snapvere/actions/runs/47385050881/job/145225213784) failed at the single-opener assertion after license navigation verification advanced. Source review confirms distinct existing device and primary billing flows; the PHP device endpoint requires fresh password and MFA proof under the account lock before contacting Stripe. Both paths now converge on one cancellation-checked opener; the guard explicitly requires the scoped device proof route and fresh primary status verification. Added regression cases for invalid proof and pre/during-request cancellation. No broader window capability or third-party URL allowance, no server deployment, no change to capture or recording behavior. Exact new CI remains pending.

### Follow-up: native IPC authorization matrix parity

Quality run [47386269669](https://github.com/bren-wp/Snapvere/actions/runs/47386269669), frontend job [145231347132](https://github.com/bren-wp/Snapvere/actions/runs/47386269669/job/145231347132), reached the Tauri capability gate after the distribution and CSP checks. Registry drift named three existing commands: cloud_session_vault_available, forget_cloud_vault_record and revoke_cloud_copy_authority. All three already enforce the exact home window label before native work. Added their explicit home-only matrix entries, preserving the complete-registry equality assertion and caller checks. Static registry/guard parity verified for 101 registered commands; full Python/CI execution still required. No runtime permission, source entitlement, storage schema, or media behavior change.

### Follow-up: download and edition regression contracts

Quality run [47388703510](https://github.com/bren-wp/Snapvere/actions/runs/47388703510), frontend job [145237660635](https://github.com/bren-wp/Snapvere/actions/runs/47388703510/job/145237660635), passed the IPC gate and failed three outdated distribution tests (missing supportedOS and old WinUI/Tauri page layout). Updated tests to exercise actual landing-page routing for Windows/Linux and reject unknown/prototype targets, assert script-free explicit download pages, and verify current/legacy channel separation plus the existing empty incremental catalog. Added streaming SHA-256 verification of the generated official deployment ZIP and actual package links on both current aliases. No download automation restored, no production CSP, updater, editor or media code changed. New CI acceptance required.
