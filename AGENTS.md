# Snapvere by Brendigo — mandatory repository instructions

## Mandatory Branding Compliance
- [branding/](branding/README.md) is the authoritative source of Snapvere's visual identity. Follow [brand guidelines](branding/BRAND_GUIDELINES.md), [UI/UX standard](branding/UI_UX_STANDARD.md), [visual acceptance](branding/VISUAL_ACCEPTANCE.md), and the [reference manifest](branding/manifest.json).
- All existing and future user-facing screens must comply with the official Snapvere Branding Standard. Implement the references pixel-perfect at approved dimensions and comparable UI states.
- Do not redesign, rebrand, recolor or replace the original Snapvere design without explicit owner approval. Do not modify reference bytes or automatically refresh baselines to pass tests.
- All new features must adapt to the existing design system. Where no approved reference exists, document new screens as proposals requiring approval.
- Dark theme is the only supported application theme. Never reintroduce Light theme, Free plan, account registration, sign-in or Cloud features into the desktop interface. Preserve existing local media, projects and saved data; do not erase existing hosted user records.
- Do not duplicate UI controls, workflows, preferences stores, export engines or backend implementations. Use one shared native dispatcher for tray, hotkey and region capture.
- Preserve all existing user data and functional compatibility. Use versioned, transactional, verified migrations; never reset a user database to ease development.
- Every visible feature must be fully functional on the supported platform. Do not fake capture, authentication, media output, statistics, security or benchmark results.
- Generated mockups and owner reference images must never be presented as real application screenshots. Marketing screenshots must be real, current, English and dark.
- Visual acceptance tests must pass before merging UI changes. Document any necessary functional exception and require owner approval for changes to official references. No unapproved visual deviations.
- A release must never be marked stable without verified functional, security and visual acceptance.

## Official three-domain web distribution
- Do not restore the retired root `site/` and `snpv.re/` directories, old static marketing-site build, or bundled legacy installer binaries. The owner-supplied snapvere.com, update.snapvere.com and snpv.re archives are the required visual/content baselines. Replace obsolete public pages only after auditing the supplied sources, removing retired account/Cloud functionality and excluding stale installer binaries. Keep the three domains synchronized with every verified stable release: regenerate the complete update.snapvere.com and snpv.re deployment packages; preserve snapvere.com marketing design and copy, updating only verified version, sizes, checksums and installer bytes. The snapvere.com Cloud marketing section, three planned storage cards and optional non-account early-access waitlist remain; all account login, registration and actual Cloud services stay retired. No source ZIP may contain obsolete binaries or private user data. The public marketing website is snapvere.com, update.snapvere.com is the signed native update channel, and snpv.re is independent link sharing. Update checks and installation must remain inside the app; do not send users to a browser to update. Unsupported installations must report incompatibility, not offer an unverified installer. Keep image sharing operational through `services/sharing/` and `deploy/snpv.re/`, the authenticated update service through `deploy/update.snapvere.com/`, and original shared brand assets in `branding/web/`. Preserve active independent sharing and local recovery data; do not erase hosted user records during Cloud code retirement.
- Audit dead code by production reachability, static symbol usage, IPC registry/capability parity, native tests and semantic-clone review. Remove confirmed dead entrypoints rather than allowing unused APIs or weakening gates.

## Development and release
- Work in a single active development PR. Keep all 30 development phases, 24 localizations, original Snapvere by Brendigo identity, and a minimum of nine verified release assets.
- English is the primary language. All local features must work offline without registration or sign-in. Account and Cloud functionality is retired by owner direction; retain independent local sharing and signed updates.
- Preserve the original media and projects; prefer shared non-destructive models, transactional export, crash recovery and hardware-aware native capture/encoding.
- Do not add Dependabot, Renovate or automated dependency PRs.
- Never weaken CI or skip failed checks to claim success. Record actual test commands, head SHA, failures, visual diffs, and limitations; complete exact-head CI and post-merge verification before publishing stable.
