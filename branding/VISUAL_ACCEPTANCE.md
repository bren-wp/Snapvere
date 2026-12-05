# Visual acceptance

Status: reference ingestion is not visual acceptance. No RGB parity or native capture claim follows from merely importing the references.

For every approved reference, record the reference ID, original dimensions, state, locale, platform, DPI, fixture content, implementation, actual screenshot, differing pixel count and RGB metrics. Produce reference/actual/diff/overlay/report artifacts. Compare like-for-like under deterministic platform-specific rendering. Target zero unapproved differences; dynamic masks must be narrowly documented and cannot conceal app deviations.

Test the original 1586 × 992 reference dimensions and 1280 × 720, 1366 × 768, 1920 × 1080, 2560 × 1440 at supported 100%, 125%, 150% and 200% DPI. For dimensions or platforms without owner reference images, use responsive acceptance tests and explicitly approved platform-specific baselines, not fabricated owner references.

Check layout, sizes, typography, colors, gradients, icon geometry, state-specific controls, empty states, hover/focus/disabled states, clipping, overlap and long translations. Reference images remain immutable unless the owner explicitly approves an update. Actual installed-application English screenshots are required for marketing.

Do not mark an unimplemented, untested or non-comparable screen accepted. Existing CI must preserve reference integrity and eventually require actual native visual regression evidence before stable release.

## Classified reference variants

All eleven original images have been visually inspected and classified in the manifest. Reference 03 (Capture with Quick options) and reference 11 (combined Capture and Library) are distinct approved source layouts, not interchangeable screenshots of a single state. Reference 05 includes a separately decorated Settings window and a visible background Home window; reference 10 contains a modal over the combined layout. Native composition, DPI and deterministic fixture state must be recorded before pixel comparison. Reference 06 and other example values are illustrative fixtures, never live statistics.

No approved screenshot for the standalone Image Studio, Video Studio, or instant annotation toolbar is included in this set. Those layouts are proposals until separately approved. The legacy light-host browser checks now assert dark rendering, rather than treating light application screenshots as approved baselines.
