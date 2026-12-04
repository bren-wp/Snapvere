# Snapvere by Brendigo
"""Verify the official archive contains the exact published binaries and no external release links."""
import hashlib
import json
import sys
import zipfile
from pathlib import Path
from generate_update_manifest import package_names_for_version
release = json.loads(Path(sys.argv[2]).read_text())
assets = {a["name"]:a for a in release["assets"]}
PACKAGE_NAMES = package_names_for_version(release["tag_name"][1:])
with zipfile.ZipFile(sys.argv[1]) as z:
    assert z.testzip() is None
    names = set(z.namelist())
    assert {"index.html", "download/index.html", "download/legacy/index.html", "download/tauri/index.html"} <= names
    for name in PACKAGE_NAMES:
        path = "files/current/" + name
        assert z.getinfo(path).file_size == assets[name]["size"]
        with z.open(path) as f:
            assert "sha256:" + hashlib.file_digest(f, "sha256").hexdigest() == assets[name]["digest"]
    for path in ("download/index.html", "download/tauri/index.html"):
        page = z.read(path).decode()
        assert release["tag_name"] in page
        assert all("/files/current/" + name in page for name in PACKAGE_NAMES)
        assert "/files/Snapvere-" not in page
        assert "CURRENT_RELEASE_START" not in page
    for name in names:
        if name.endswith((".html", ".js", ".css")):
            assert b"github.com" not in z.read(name).lower(), name
print("Official website archive: all version-specific published packages and first-party links verified")
