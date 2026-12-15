# SNAPVERE localization and internationalization QA

## Scope

The shared Tauri/Rust Windows and Linux desktop application defaults to **English (en)**. The
user can switch languages in **Settings → General → Language**. Supported codes:

| Code | Language |
| --- | --- |
| en | English |
| hr | Hrvatski |
| de | Deutsch |
| es | Español |
| fr | Français |
| it | Italiano |
| pt | Português |
| nl | Nederlands |
| pl | Polski |
| cs | Čeština |
| sk | Slovenčina |
| sl | Slovenščina |

The application uses the shared English-source localization catalog. For this
candidate, 225 UI keys cover the standard React interface: Home, Settings,
Editor, Overlay, recording HUD, gallery, video/image viewer, errors, privacy,
licenses, navigation, keyboard shortcuts and accessibility names.

Native tray labels are separately available in `src-tauri/src/tray_locale.rs`
for all 12 languages. The currently selected language is read at launch and
live-updated after the Settings command persists it. Windows system messages,
third-party media decoder descriptions and installer wizard dialogs are not
managed by this catalog; their localization must be validated separately.

## Developer workflow

Keep **English as the source string**. Add every new visible string to the
appropriate `src/lib/i18n*.ts` catalog for all 11 additional languages. Call
`t("Exact source text")` in React components and use the shared
`useLanguage()` context. Never keep hard-coded user-facing text in visible JSX,
`aria-label`, `title`, `hint` or `placeholder`. Format media timestamps and
byte sizes with `mediaFormatting.ts` rather than forcing an English locale.

After adding menu commands or language support, update the native tray
translations and the language allowlist. Do not expand the native store
capabilities; only the Settings window may persist the language preference.

## Quality gates

```bash
cd apps/desktop
npm ci --ignore-scripts
npm run lint
npm run test:unit
npm run build
```

The unit suite checks supported language codes, duplicate keys, empty
translations, dynamic control labels, UI source literals and fallback rules.
The screenshot pipeline also tests the language picker on each available
language and checks responsive Settings overflow.

The native Windows CI runs `cargo fmt --all -- --check`,
`cargo test --locked` (including the native tray label coverage test),
`cargo clippy --all-targets --locked -- -D warnings` and generates portable,
NSIS preview artifacts (MSI is retired from new releases starting with v1.0.17).

**Release acceptance remains incomplete** without physical Windows 10/11
testing of capture, audio, multi-monitor screen geometry, hardware recorder
recovery, regional font rendering, screen-reader behavior and actual
pixel-by-pixel comparison against approved reference screenshots. Windows
installation, EULA and OS-provided dialogs require separate validation.


Native gallery deletion confirmation uses the selected language, with all twelve locales copied from the existing UI catalog. Rust unit tests cover presence, button distinction and English fallback. Physical native dialog presentation and translation proofreading remain acceptance tasks.

## Expansion to 24 languages — PR #86

The twelve existing active locales remain unchanged. The twelve target candidates are Swedish (sv), Danish (da), Norwegian Bokmål (nb), Finnish (fi), Estonian (et), Latvian (lv), Lithuanian (lt), Hungarian (hu), Romanian (ro), Bulgarian (bg), Greek (el) and Ukrainian (uk). Draft catalogs under `tools/localization-*-candidates.json` are not production translations until all copy domains, native dialogs, layout and linguistic acceptance are verified. The password/capture candidate file adds nine source strings per target locale (108 draft translations). Regression tests bind it to the current source and ensure picker/native allowlist/tray parity. Croatian and Slovenian active FPS copy corrected to describe the same three reported metrics. Unreviewed languages must not be added to the picker merely to reach 24. Full localization acceptance remains OPEN.

Recording controls expansion: `tools/localization-recording-controls-candidates.json` covers microphone/system gain, segment review and monitor setup (13 source strings × 12 target locales = 156 candidates). Media recovery and recording-control drafts remain disabled until complete cross-domain and linguistic acceptance.


## Phase 6 date and narrow layout acceptance

The shared date formatter now has a bounded 24-entry, 30-second cache; new regression covers formatting output for all 24 target locale codes, expiry and backwards clock changes. Settings controls wrap narrow labels and expose existing hotkey diagnostics through a live status region. This is not completion or activation of the twelve draft languages. Native screen reader, layout and linguistic verification remain open.


GIF segment export adds eight strings in each of 24 target language codes (192 entries), with validation tests. Only the existing 12 active locales are exposed in Settings; the other 12 remain incomplete at app level. Native picker title is English. No human proofreading or native overflow acceptance claimed.

Reference recovery, indexing and recording workspace expansion: `tools/localization-reference-tools-candidates.json` stages eight live source labels for each of the twelve target locales (96 draft translations). Regression coverage binds their order to the live English source and checks all active language rows. No picker activation or linguistic/native acceptance is implied.


## Current candidate reconciliation — 2026-12-09

Current source registry (`apps/desktop/src/lib/i18n.ts`) exposes 12 languages: en, hr, de, es, fr, it, pt, nl, pl, cs, sk, sl. The other 12 remain target candidates; all 24 require complete native UI, tray/dialogs, accessibility, layout and linguistic verification. English is authoritative. Do not count draft translation files or date-format tests as production locale activation.


## v1.0.19 import and OCR localization increment

Clipboard and local media import copy now normalize runtime language identifiers through the existing allowlist before table lookup, preventing undefined or inherited object properties from replacing valid English copy. Added regression cases for unknown and inherited identifiers. Added 120 draft translations (10 live import/OCR strings x 12 target locales), with source-bound checks for ordering, nonempty translations, file formats, MP4 64 MiB limit, OCR and inactive language status. Drafts remain disabled pending linguistic and full-domain native acceptance. No native permissions, format support, branding or data changes.

Candidate file: `tools/localization-import-ocr-candidates.json`. Tests: `apps/desktop/tests/clipboardImport.test.mjs`. Twelve active languages remain; independent professional proofreading and native layout checks are outstanding.


Unified CI #1978 passed the import/OCR source-bound structural regression at `2f6b79f` (see [frontend job](https://github.com/bren-wp/Snapvere/actions/runs/49421158274/job/152121632436)). Twelve active languages remain. No independent professional proofreading or native acceptance is implied.


## v1.0.19 batch metadata and cancellation expansion

Added 108 draft translations (nine existing batch metadata/cancellation strings across twelve target locales) in `tools/localization-batch-actions-candidates.json` with an exact English source-bound structural regression. All 108 entries checked for nonempty values, ordering and nonidentity with English. No candidate activation, native linguistic verification or independent proofreading; 12 active locales remain.
