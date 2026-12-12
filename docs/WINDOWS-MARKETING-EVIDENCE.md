# Snapvere Windows marketing evidence (optional)

This procedure is voluntary. Missing README screenshots or a marketing manifest must not block merging or release publication. The verifier is a manual tool for a complete reviewed set.

Use an actual Windows 10/11 desktop session and the native executable built from the intended release source. Capture all 17 states listed in `tools/verify_marketing_screenshots.py`. Use English, dark theme and non-private fixture media. For each state, open the real application state and capture it with the existing PowerShell tool:

```powershell
.\tools\windows-native-capture.ps1 -State home -Theme dark -Locale en -Commit (git rev-parse HEAD) -Fixture "Reviewed non-private demo media"
```

For the recording HUD use the capture tool's `-Hud` option when appropriate. Inspect every image for its actual state, occlusion, English text and confidential information. Create a local JSON review file keyed by state, with each record containing the exact captured PNG's SHA-256 and explicit boolean `human_reviewed` and `privacy_reviewed` approvals. Do not approve images that have not actually been inspected. Keep raw metadata and review records for the operator's audit.

```powershell
python -m pip install "Pillow>=10,<13"
python tools/prepare_marketing_screenshots.py native-evidence reviewed-captures.json
```

The importer verifies capture metadata, source ancestry, matching desktop and branding trees, PNG decoding and dimensions, distinct SHA-256 hashes and digest-bound approvals. It refuses to overwrite an existing current evidence directory. It does not claim independent proof of native capture. Insert the printed Markdown image references into the marketing README, then stage the files and run:

```powershell
git add README.md docs/screenshots/current
python tools/verify_marketing_screenshots.py
```

Commit the optional evidence on the chosen documentation branch without changing desktop or branding source trees. Preserve capture ancestry during merging. Run the manual evidence verifier only when preparing this optional complete marketing set; no CI or release gate requires it. Browser screenshots, synthetic fixtures and Linux screenshots cannot substitute for the required Windows captures.
