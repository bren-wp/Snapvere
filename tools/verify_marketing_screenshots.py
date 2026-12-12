#!/usr/bin/env python3
# Snapvere by Brendigo
"""Fail-closed marketing admission. Metadata is evidence, not proof of capture origin."""
import hashlib
import io
import json
from pathlib import Path
import re
import struct
import subprocess
import zlib

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
FOLDER = "docs/screenshots/current"
# Owner-required Windows marketing inventory; Linux captures remain QA evidence.
STATES = (
    "home", "capture", "capture-quick-options", "recording",
    "recording-controls", "recording-profiles", "editor", "video-editor",
    "timeline", "media-library", "grid-view", "list-view", "batch",
    "settings", "keyboard-shortcuts", "privacy-settings", "update-center",
)
WINDOWS_SOURCE = "native_Windows_screen_region_of_Snapvere_HWND"
HEX = re.compile(r"[0-9a-f]{40}")
MAX_PNG = 32 * 1024 * 1024
MAX_PIXELS = 40_000_000


def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args], text=True).strip()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def png_dimensions(data):
    # Validate PNG container integrity and a complete nonempty image stream.
    require(data.startswith(b"\x89PNG\r\n\x1a\n"), "Not a PNG")
    pos = 8
    dimensions = None
    image_data = False
    while pos + 12 <= len(data):
        size = struct.unpack_from(">I", data, pos)[0]
        end = pos + 12 + size
        require(end <= len(data), "Truncated PNG chunk")
        kind = data[pos + 4:pos + 8]
        payload = data[pos + 8:end - 4]
        crc = struct.unpack_from(">I", data, end - 4)[0]
        require(zlib.crc32(kind + payload) == crc, "Invalid PNG CRC")
        if dimensions is None:
            require(kind == b"IHDR" and size == 13, "Missing PNG header")
            dimensions = struct.unpack_from(">II", payload)
            require(all(40 <= n <= 12000 for n in dimensions) and
                    dimensions[0] * dimensions[1] <= MAX_PIXELS, "Invalid PNG dimensions")
        elif kind == b"IDAT" and size:
            image_data = True
        elif kind == b"IEND":
            require(size == 0 and end == len(data) and image_data, "Incomplete PNG")
            # CRC and chunk boundaries alone do not prove the compressed
            # raster is decodable. Load the complete bounded native image.
            with Image.open(io.BytesIO(data), formats=["PNG"]) as image:
                require(image.size == dimensions, "Decoded PNG dimensions differ")
                image.load()
            return list(dimensions)
        pos = end
    raise ValueError("Missing PNG end")


def verify_capture_revision(root, source_commit, revision, desktop_tree, branding_tree):
    # A syntactically valid SHA is not evidence that the source exists.
    try:
        require(git(root, "rev-parse", "--verify", f"{source_commit}^{{commit}}") == source_commit,
                "Capture source must be a Git commit")
        git(root, "merge-base", "--is-ancestor", source_commit, revision)
        require(git(root, "rev-parse", f"{source_commit}:apps/desktop") == desktop_tree and
                git(root, "rev-parse", f"{source_commit}:branding") == branding_tree,
                "Capture commit source trees differ")
    except subprocess.CalledProcessError as error:
        raise ValueError("Capture source commit is missing or not an ancestor of the release") from error


def verify(root, *, revision, desktop_tree, branding_tree, version, tracked):
    manifest_path = f"{FOLDER}/manifest.json"
    require(manifest_path in tracked, "Missing tracked current native screenshot manifest")
    manifest = json.loads((root / manifest_path).read_text(encoding="utf-8"))
    require(manifest.get("schema") == 1 and manifest.get("version") == version,
            "Marketing screenshot version mismatch")
    require(manifest.get("desktop_tree") == desktop_tree and
            manifest.get("branding_tree") == branding_tree, "Marketing screenshot source tree mismatch")
    readme = (root / "README.md").read_text(encoding="utf-8")
    captures = manifest.get("captures")
    require(isinstance(captures, dict) and set(captures) == set(STATES), "Require all 17 Windows marketing screen states")
    seen = set()
    verified_commits = set()
    for state in STATES:
        record = captures[state]
        relative = f"{FOLDER}/{state}.png"
        require(relative in tracked and record.get("path") == relative,
                f"Missing tracked native {state} image")
        require(record.get("source") == WINDOWS_SOURCE and record.get("is_browser_preview") is False,
                f"Non-Windows-native {state} provenance")
        source_commit = record.get("source_commit")
        require(isinstance(source_commit, str) and HEX.fullmatch(source_commit),
                f"Missing {state} source commit")
        require(record.get("desktop_tree") == desktop_tree and record.get("branding_tree") == branding_tree,
                f"Stale {state} source trees")
        if source_commit not in verified_commits:
            verify_capture_revision(root, source_commit, revision, desktop_tree, branding_tree)
            verified_commits.add(source_commit)
        require(record.get("locale") == "en" and record.get("theme") == "dark" and
                record.get("human_reviewed") is True and record.get("privacy_reviewed") is True,
                f"Unreviewed {state} screenshot")
        path = root / relative
        require(path.is_file() and not path.is_symlink() and 0 < path.stat().st_size <= MAX_PNG,
                f"Invalid {state} file")
        data = path.read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        require(digest == record.get("sha256") and digest not in seen,
                f"Changed or duplicated {state} image")
        seen.add(digest)
        require(png_dimensions(data) == record.get("dimensions"), f"Wrong {state} dimensions")
        # Only actual Markdown image syntax or HTML img src; links alone do not count.
        pattern = r"!\[[^\]\n]*\]\(" + re.escape(relative) + r"\s*\)|<img\b[^>]*\bsrc=[\"']" + re.escape(relative) + r"[\"'][^>]*>"
        require(re.search(pattern, readme, re.IGNORECASE), f"README must embed {state}")
    print(f"Reviewed native marketing screenshot inventory passed for {revision}; human provenance remains independently required")


def main():
    verify(
        ROOT,
        revision=git(ROOT, "rev-parse", "HEAD"),
        desktop_tree=git(ROOT, "rev-parse", "HEAD:apps/desktop"),
        branding_tree=git(ROOT, "rev-parse", "HEAD:branding"),
        version=json.loads((ROOT / "apps/desktop/package.json").read_text())["version"],
        tracked=set(git(ROOT, "ls-files").splitlines()),
    )


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, OSError, AttributeError) as error:
        raise SystemExit(f"Native marketing screenshot gate: {error}") from error
