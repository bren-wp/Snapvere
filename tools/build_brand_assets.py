#!/usr/bin/env python3
# Snapvere by Brendigo
"""Rebuild SNAPVERE's real launcher assets from one versioned SVG logo.

Dependencies: pip install cairosvg pillow
Exports the same symbol to shared brand assets and native Windows/Linux icons.
"""
from io import BytesIO
from pathlib import Path

import cairosvg
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "branding/web/favicon.svg"
ICONS = ROOT / "apps/desktop/src-tauri/icons"
ICONS.mkdir(parents=True, exist_ok=True)

raw = cairosvg.svg2png(bytestring=SOURCE.read_bytes(), output_width=1024, output_height=1024)
base = Image.open(BytesIO(raw)).convert("RGBA")


def rgba_icon(size: int) -> Image.Image:
    return base.resize((size, size), Image.Resampling.LANCZOS)


rgba_icon(512).save(ROOT / "branding/web/icon.png", optimize=True)
rgba_icon(32).save(ICONS / "32x32.png", optimize=True)
rgba_icon(128).save(ICONS / "128x128.png", optimize=True)
rgba_icon(256).save(ICONS / "128x128@2x.png", optimize=True)
base.save(ICONS / "icon.ico", format="ICO",
          sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64),
                 (128, 128), (256, 256)])

assert (ROOT / "branding/web/icon.png").stat().st_size > 1000
for size, filename in ((32, "32x32.png"), (128, "128x128.png"), (256, "128x128@2x.png")):
    with Image.open(ICONS / filename) as image:
        assert image.size == (size, size), filename
print("SNAPVERE: SVG, native Windows/Linux icons and shared brand icon synchronized")
