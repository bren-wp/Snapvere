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
# Scan all shipped source, not only previously known account entrypoints.
retired = re.compile(
    r"(?i)(?:snpv\.re/cloud(?:/|\b)|stripe\.com|"
    r"cloud[_-]?(?:account|session|vault|copy|download|upload|sync|billing|library|auth|registration)|"
    r"snapvere-(?:account-dialog|signin-form|auth-input)|"
    r"SNAPVERE_(?:CLOUD|STRIPE)_[A-Z_]+)"
)
# Desktop account lifecycle identifiers are forbidden regardless of filename.
# Do not match generic authentication: signed updates and independent sharing
# use authentication without user accounts.
desktop_retired = re.compile(
    r"(?i)(?:\b(?:account|user)[_-]?(?:login|logout|sign[_-]?in|sign[_-]?up|register|registration|password)\b|"
    r"\b(?:login|logout|sign[_-]?in|sign[_-]?up|register)[_-]?(?:account|user)\b|"
    r"\b(?:Login|SignIn|SignUp|Register|Registration|Account)(?:Page|Form|Dialog|Screen|Window)\b|"
    r"\bcloud[_-]?(?:storage|sync|backup|restore|provider|drive))"
)
# Keep the matcher narrow enough to allow local profiles, backup and sharing.
for marker in ("user_login", "AccountRegistration", "SignInForm", "RegisterWindow",
               "cloud_storage", "CloudBackup", "cloud-sync", "cloud_drive"):
    assert desktop_retired.search(marker), f"Missing desktop retirement marker: {marker}"
for marker in ("user_profile", "local_backup", "authenticated_update", "recording_profile",
               "sharing_session", "local_storage"):
    assert not desktop_retired.search(marker), f"Unexpected local feature match: {marker}"
desktop_roots = (src, native / "src", native / "native")
roots = (*desktop_roots, root / "deploy", root / "services/sharing")
count = 0
for directory in roots:
    for path in directory.rglob("*"):
        if path.suffix not in {".ts", ".tsx", ".rs", ".c", ".h", ".php", ".js", ".mjs", ".css", ".html"}:
            continue
        count += 1
        if directory in desktop_roots:
            assert not desktop_retired.search(path.stem), f"Retired desktop module in {path.relative_to(root)}"
        for line in path.read_text(encoding="utf-8").splitlines():
            # This exact negative regression verifies the old scope is rejected.
            if path == native / "src/credential_vault.rs" and line.strip() == 'assert!(entropy("cloud-session").is_err());':
                continue
            assert not retired.search(line), f"Retired account marker in {path.relative_to(root)}"
            if directory in desktop_roots:
                assert not desktop_retired.search(line), f"Retired desktop lifecycle marker in {path.relative_to(root)}"
assert count >= 100, f"Account retirement scan unexpectedly small: {count}"
print(f"Account retirement source scan: {count} files")
assert "RewriteRule ^cloud(?:/|$) - [G,L,NC]" in (root / "deploy/snpv.re/.htaccess").read_text()
print("Retired account, Cloud and billing entrypoints absent; independent sharing retained")
