#!/usr/bin/env python3
# Snapvere by Brendigo
"""Prevent retired account and hosted-storage code from returning."""
from pathlib import Path
import re
import json

root = Path(__file__).resolve().parents[1]
src = root / "apps/desktop/src"
native = root / "apps/desktop/src-tauri"
assert not (root / "deploy/snpv.re/cloud").exists()
assert not (native / "src/commands/cloud_copy.rs").exists()
assert not (native / "native/linux_cloud_keyring.c").exists()
assert not list(src.rglob("Cloud*.tsx"))
assert not list(src.rglob("cloud*.ts"))
assert json.loads((native / "capabilities/home-privileged.json").read_text())["permissions"] == []
for path in (src / "lib/ipc.ts", native / "src/commands.rs", native / "src/lib.rs"):
    code = path.read_text(encoding="utf-8")
    assert not re.search(r"cloud_(?:copy|session|download|vault)|stripe\.com", code, re.I), path
for path in (src / "windows/Home.tsx", src / "components/ShareCaptureDialog.tsx"):
    assert not re.search(r"CloudUploadPanel|CloudLibraryPanel|cloudAuthCopy|openCloud\(", path.read_text(encoding="utf-8")), path
assert "RewriteRule ^cloud(?:/|$) - [G,L,NC]" in (root / "deploy/snpv.re/.htaccess").read_text()
print("Retired account, Cloud and billing entrypoints absent; independent sharing retained")
