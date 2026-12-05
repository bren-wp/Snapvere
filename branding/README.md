# Official Snapvere Branding Standard

The 11 images in [manifest.json](manifest.json) are owner-supplied authoritative design references, not screenshots of a verified installed application. Their exact original bytes are preserved under [references/originals/](references/originals/). The manifest records original filenames, dimensions, CRC-32, SHA-256 and Git blob SHA.

- [Brand guidelines](BRAND_GUIDELINES.md)
- [UI/UX standard](UI_UX_STANDARD.md)
- [Visual acceptance](VISUAL_ACCEPTANCE.md)
- [Mandatory repository rules](../AGENTS.md)

The original ZIP is retained until the committed extracted images have been independently checked against the archive. Screen labels are intentionally not invented; complete the classification by inspecting each reference. Do not derive production logo assets from mockup pixels when existing canonical source artwork is available.

The existing shared brand token check and asset generator remain in [tools/check_brand_tokens.py](../tools/check_brand_tokens.py) and [tools/build_brand_assets.py](../tools/build_brand_assets.py). Existing source SVG is [site/favicon.svg](../site/favicon.svg); reconcile its visual identity with approved references before changing it. No fabricated editor or overlay references are permitted.
