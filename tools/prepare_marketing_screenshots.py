#!/usr/bin/env python3
# Snapvere by Brendigo
"""Stage reviewed Windows capture evidence; never infer or grant approval."""
import argparse
import hashlib
import json
from pathlib import Path
import tempfile

from verify_marketing_screenshots import (
    FOLDER, HEX, MAX_PNG, ROOT, STATES, WINDOWS_SOURCE, git,
    png_dimensions, require, verify_capture_revision,
)


def prepare(root, source, reviews):
    revision = git(root, "rev-parse", "HEAD")
    desktop = git(root, "rev-parse", "HEAD:apps/desktop")
    branding = git(root, "rev-parse", "HEAD:branding")
    version = json.loads((root / "apps/desktop/package.json").read_text(encoding="utf-8"))["version"]
    approvals = json.loads(reviews.read_text(encoding="utf-8-sig"))
    require(isinstance(approvals, dict) and set(approvals) == set(STATES),
            "Review file must contain all 17 required states")
    destination = root / FOLDER
    require(not destination.exists() and not destination.is_symlink(),
            "Current evidence already exists; preserve it and review replacements manually")
    captures = {}
    seen = set()
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".marketing-", dir=destination.parent) as temp:
        staging = Path(temp) / "current"
        staging.mkdir()
        for state in STATES:
            candidates = list(source.rglob(f"{state}.metadata.json"))
            require(len(candidates) == 1, f"Expected exactly one capture metadata file for {state}")
            metadata = candidates[0]
            png = metadata.with_name(f"{state}.png")
            require(not metadata.is_symlink() and png.is_file() and not png.is_symlink(),
                    f"Missing or linked evidence for {state}")
            require(metadata.stat().st_size <= 65536 and 0 < png.stat().st_size <= MAX_PNG,
                    f"Invalid evidence size for {state}")
            record = json.loads(metadata.read_text(encoding="utf-8-sig"))
            require(record.get("artifact") == png.name and record.get("source") == WINDOWS_SOURCE
                    and record.get("is_browser_preview") is False
                    and record.get("process") == "snapvere.exe"
                    and record.get("screen_state_operator_confirmed") == state
                    and record.get("theme_operator_confirmed") == "dark"
                    and record.get("locale_operator_confirmed") == "en",
                    f"Invalid Windows capture metadata for {state}")
            commit = record.get("capture_commit_operator_confirmed")
            require(isinstance(commit, str) and HEX.fullmatch(commit),
                    f"Missing capture revision for {state}")
            verify_capture_revision(root, commit, revision, desktop, branding)
            data = png.read_bytes()
            digest = hashlib.sha256(data).hexdigest()
            require(digest == record.get("sha256") and digest not in seen,
                    f"Changed or duplicated image for {state}")
            dimensions = png_dimensions(data)
            require(dimensions == record.get("captured_pixel_dimensions"),
                    f"Wrong capture dimensions for {state}")
            approval = approvals[state]
            require(isinstance(approval, dict) and approval.get("sha256") == digest
                    and approval.get("human_reviewed") is True
                    and approval.get("privacy_reviewed") is True,
                    f"Missing explicit digest-bound human/privacy approval for {state}")
            seen.add(digest)
            (staging / png.name).write_bytes(data)
            captures[state] = dict(path=f"{FOLDER}/{png.name}", sha256=digest,
                                   dimensions=dimensions, source=WINDOWS_SOURCE,
                                   is_browser_preview=False, source_commit=commit,
                                   desktop_tree=desktop, branding_tree=branding,
                                   locale="en", theme="dark", human_reviewed=True,
                                   privacy_reviewed=True)
        manifest = dict(schema=1, version=version, desktop_tree=desktop,
                        branding_tree=branding, captures=captures)
        (staging / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        staging.rename(destination)
    return captures


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Local windows-native-capture.ps1 output")
    parser.add_argument("reviews", type=Path, help="Explicit SHA-256-bound human/privacy approvals")
    args = parser.parse_args()
    require(args.source.is_dir(), "Capture directory does not exist")
    captures = prepare(ROOT, args.source, args.reviews)
    print("Staged reviewed evidence locally. Embed these images in README.md before committing:")
    for state, record in captures.items():
        print(f"![{state.replace('-', ' ').title()}]({record['path']})")
    print("Stage README and evidence with Git, then run tools/verify_marketing_screenshots.py.")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, OSError, AttributeError) as error:
        raise SystemExit(f"Native marketing import: {error}") from error
