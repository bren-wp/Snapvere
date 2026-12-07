#!/usr/bin/env python3
# Snapvere by Brendigo
"""Bind a production web package to the published release and exact source SHA."""
import argparse
import json
import re
from pathlib import Path
from build_web_packages import release_catalog


def verify_identity(release, tag, sha, release_id=None):
    if not re.fullmatch(r"[a-f0-9]{40}", sha):
        raise ValueError("Invalid source revision")
    if release.get("tag_name") != tag or release.get("target_commitish") != sha:
        raise ValueError("Release tag or target revision mismatch")
    if type(release.get("id")) is not int or release["id"] <= 0:
        raise ValueError("Missing immutable release identity")
    if release_id is not None and release["id"] != release_id:
        raise ValueError("Release ID mismatch")
    release_catalog(release)
    return release["id"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("metadata", type=Path)
    parser.add_argument("tag")
    parser.add_argument("sha")
    parser.add_argument("--release-id", type=int)
    args = parser.parse_args()
    identity = verify_identity(json.loads(args.metadata.read_text(encoding="utf-8")),
                               args.tag, args.sha, args.release_id)
    print(f"Published release {identity}: {args.tag} at {args.sha}")
