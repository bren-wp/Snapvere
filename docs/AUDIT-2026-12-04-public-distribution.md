# Snapvere — public distribution corrective acceptance

## 2026-12-04 — PR #81 public distribution remediation

- Exact prior failure: [frontend job 145212329960](https://github.com/bren-wp/Snapvere/actions/runs/47382000291/job/145212329960), `check_public_distribution.py` rejected the absolute license href in download/index.html.
- Canonical root-relative license navigation restored in all three download templates; existing assertion retained and extended to the Tauri and legacy routes. Sitemap includes canonical download and legacy routes (the Tauri alias has the current download canonical).
- Existing CSP headers and hashes unchanged; no inline script changed. Earlier MIT grants and third-party rights preserved. Release candidate 1.0.9 requires successful exact-HEAD and post-merge CI; latest published release remains 1.0.8 at inspection. No physical QA or package publication claimed.
