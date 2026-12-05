#!/usr/bin/env python3
# Snapvere by Brendigo
"""Validate the exact owner-supplied reference bytes and archive provenance."""
import hashlib
import json
import struct
import zipfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BRANDING = ROOT / "branding"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verify(root=ROOT):
    branding = root / "branding"
    manifest = json.loads((branding / "manifest.json").read_text(encoding="utf-8"))
    archive_info = manifest["source_archive"]
    entries = manifest["references"]
    require(manifest["schema_version"] == 1, "Unsupported reference manifest schema")
    require(len(entries) == archive_info["entry_count"] == 11, "Unexpected reference count")
    ids = set()
    names = set()
    paths = set()
    screens = set()
    for entry in entries:
        name, relative = entry["source_name"], entry["path"]
        require(entry["id"] not in ids and name not in names and relative not in paths,
                "Duplicate reference identifier, name or path")
        screen = entry.get("screen")
        require(isinstance(screen, str) and screen.strip() and screen not in screens,
                f"Missing or duplicate visual screen classification: {relative}")
        require(isinstance(entry.get("purpose"), str) and entry["purpose"].strip(),
                f"Missing reference state: {relative}")
        screens.add(screen)
        ids.add(entry["id"])
        names.add(name)
        paths.add(relative)
        path = branding / relative
        require(not path.is_symlink() and path.resolve().is_relative_to(branding.resolve()),
                f"Unsafe reference path: {relative}")
        require(path.is_file() and path.suffix.lower() == ".png", f"Missing PNG: {relative}")
        data = path.read_bytes()
        require(len(data) == entry["bytes"], f"Size mismatch: {relative}")
        require(hashlib.sha256(data).hexdigest() == entry["sha256"],
                f"SHA-256 mismatch: {relative}")
        require(f"{zlib.crc32(data):08x}" == entry["crc32"], f"CRC-32 mismatch: {relative}")
        git_blob = b"blob " + str(len(data)).encode("ascii") + b"\0" + data
        require(hashlib.sha1(git_blob).hexdigest() == entry["git_blob_sha"],
                f"Git blob mismatch: {relative}")
        require(len(data) >= 33 and data[:8] == b"\x89PNG\r\n\x1a\n" and
                data[12:16] == b"IHDR", f"Invalid PNG header: {relative}")
        require(struct.unpack(">II", data[16:24]) == (entry["width"], entry["height"]),
                f"Dimensions mismatch: {relative}")
    originals = branding / "references" / "originals"
    actual = {p.relative_to(branding).as_posix() for p in originals.rglob("*.png")}
    require(actual == paths, "Reference manifest does not match preserved originals")
    archive = root / archive_info["name"]
    if archive.exists():
        require(archive.stat().st_size == archive_info["bytes"], "Archive size mismatch")
        require(hashlib.sha256(archive.read_bytes()).hexdigest() == archive_info["sha256"],
                "Archive hash mismatch")
        with zipfile.ZipFile(archive) as source:
            require(source.testzip() is None, "Archive CRC verification failed")
            require(len(source.namelist()) == len(entries) and set(source.namelist()) == names,
                    "Archive file list mismatch")
            for entry in entries:
                require(source.read(entry["source_name"]) == (branding / entry["path"]).read_bytes(),
                        f"Extracted bytes mismatch: {entry['source_name']}")
    print(f"Snapvere: {len(entries)} original reference PNGs verified (SHA-256, CRC-32, Git blob, dimensions).")


if __name__ == "__main__":
    verify()
