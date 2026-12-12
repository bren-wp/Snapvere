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


def verify_latest_identity(release, latest, tag, sha, release_id=None):
    """Require independent latest discovery to agree with the publication."""
    identity = verify_identity(release, tag, sha, release_id)
    verify_identity(latest, tag, sha, identity)

    def inventory(metadata):
        return {
            asset["name"]: (asset["size"], asset["digest"], asset["browser_download_url"])
            for asset in metadata["assets"]
        }

    if inventory(release) != inventory(latest):
        raise ValueError("Latest release asset inventory differs from publication")
    return identity


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("metadata", type=Path)
    parser.add_argument("tag")
    parser.add_argument("sha")
    parser.add_argument("--release-id", type=int)
    parser.add_argument("--latest-metadata", type=Path)
    args = parser.parse_args()
    release = json.loads(args.metadata.read_text(encoding="utf-8"))
    if args.latest_metadata is None:
        identity = verify_identity(release, args.tag, args.sha, args.release_id)
    else:
        latest = json.loads(args.latest_metadata.read_text(encoding="utf-8"))
        identity = verify_latest_identity(release, latest, args.tag, args.sha, args.release_id)
    print(f"Published release {identity}: {args.tag} at {args.sha}")
