#!/usr/bin/env python3
# Snapvere by Brendigo
"""Measure immutable owner PNG raster colors, without certifying CSS or native parity."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

from PIL import Image, ImageStat

from check_brand_references import verify

ROOT = Path(__file__).resolve().parents[1]
# Pixel rectangles [left, top, right, bottom) in the ORIGINAL 1586 x 992
# image space. Manually selected quiet regions of the two Capture layouts.
# These measure composited raster surfaces, not inferred CSS declarations.
REGIONS = {
    "03": {
        "header_background": (650, 54, 1000, 100),
        "sidebar_background": (120, 720, 260, 820),
        "workspace_background": (1100, 137, 1450, 180),
        "primary_capture_surface": (535, 327, 650, 339),
    },
    "11": {
        "header_background": (650, 54, 1000, 100),
        "sidebar_background": (120, 770, 260, 820),
        "workspace_background": (1100, 320, 1450, 360),
        "primary_capture_surface": (535, 247, 650, 259),
    },
}


def describe(image):
    if image.mode != "RGB":
        raise ValueError("RGB measurements require an RGB image")
    pixels = image.width * image.height
    if not pixels:
        raise ValueError("Empty measurement region")
    counts = image.getcolors(maxcolors=pixels)
    colors = sorted(counts, key=lambda item: (-item[0], item[1]))[:8]
    stats = ImageStat.Stat(image)
    return {
        "pixels": pixels,
        "mean_rgb": [round(value, 3) for value in stats.mean],
        "median_rgb": [int(value) for value in stats.median],
        "channel_extrema": [list(value) for value in stats.extrema],
        "dominant_colors": [
            {"rgb": list(rgb), "hex": "#" + "".join(f"{channel:02x}" for channel in rgb),
             "count": count, "percent": round(100 * count / pixels, 4)}
            for count, rgb in colors
        ],
    }


def measure(root):
    verify(root)
    branding = root / "branding"
    manifest = json.loads((branding / "manifest.json").read_text(encoding="utf-8"))
    rows = []
    for entry in manifest["references"]:
        path = branding / entry["path"]
        with Image.open(path) as source:
            if source.size != (entry["width"], entry["height"]):
                raise ValueError("Reference dimensions changed")
            rgb = source.convert("RGB")
            regions = {}
            for name, rect in REGIONS.get(entry["id"], {}).items():
                left, top, right, bottom = rect
                if not (0 <= left < right <= rgb.width and 0 <= top < bottom <= rgb.height):
                    raise ValueError(f"Invalid region: {entry['id']} {name}")
                regions[name] = {"rect": list(rect), **describe(rgb.crop(rect))}
            rows.append({"id": entry["id"], "screen": entry["screen"],
                         "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                         "dimensions": list(rgb.size), "source_mode": source.mode,
                         "global": describe(rgb), "regions": regions})
    return {"revision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root,
                                                text=True).strip(),
            "reference_count": len(rows), "reference_measurements": rows,
            "native_pixel_perfect_accepted": False,
            "note": "Original PNG RGB samples; gradients and compositing are preserved. "
                    "No inferred CSS equivalence, screenshot provenance or native acceptance."}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    output = args.out.resolve()
    if output.is_relative_to((ROOT / "branding").resolve()):
        raise ValueError("Measurement output must be outside the immutable branding tree")
    report = measure(ROOT)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"Measured RGB values from {report['reference_count']} verified original PNGs")


if __name__ == "__main__":
    main()
