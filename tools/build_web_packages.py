#!/usr/bin/env python3
# Snapvere by Brendigo
"""Create English, root-level shared-host deployment ZIPs.

Input: GitHub's published latest-release API response (never a draft).
No deployment credentials, keys, user recordings or unpublished manifests are included.
"""
import argparse
import hashlib
import shutil
import json
import os
import re
import tempfile
import zipfile
from pathlib import Path
from generate_update_manifest import PACKAGE_NAMES, SEMVER, package_names_for_version
from prepare_update_site import prepare, prepare_installer

ROOT = Path(__file__).resolve().parents[1]
EXTRA = {"SHA256SUMS.txt", "Snapvere-SBOM.cdx.json", "Snapvere-update-stable.json"}

def release_catalog(release):
    tag = release.get("tag_name", "")
    if (release.get("draft") is not False or release.get("prerelease") is not False
            or not isinstance(tag, str) or not tag.startswith("v")
            or not SEMVER.fullmatch(tag[1:]) or any(int(p)>999999 for p in tag[1:].split("."))):
        raise ValueError("Expected published stable release")
    assets = release.get("assets", [])
    # Old published releases have a separate package inventory. Never
    # require those historical packages for the unified 1.0.2+ release.
    package_names = set(package_names_for_version(tag[1:]))
    if tuple(map(int, tag[1:].split("."))) < (1, 0, 2):
        package_names |= {name.replace("Snapvere-", "Snapvere-Pro-", 1) for name in PACKAGE_NAMES}
    expected = package_names | EXTRA
    if len(assets) != len(expected) or {a["name"] for a in assets} != expected:
        raise ValueError("Release asset inventory incomplete")
    for a in assets:
        if (a.get("state") != "uploaded" or type(a.get("size")) is not int or a["size"] < 1
                or not re.fullmatch(r"sha256:[0-9a-f]{64}", a.get("digest") or "")
                or a.get("browser_download_url") != f"https://github.com/bren-wp/Snapvere/releases/download/{tag}/{a['name']}"):
            raise ValueError("Missing or unexpected asset metadata")
    packages = [{"name": a["name"], "size": a["size"], "sha256": a["digest"][7:]}
                for a in assets if a["name"] in package_names]
    if any(p["size"] < 1000000 for p in packages):
        raise ValueError("Unexpectedly small binary")
    # Full-release inventory is verified above, but none of those binaries
    # are incremental updates. Never advertise a full/portable package here.
    return {"product": "snapvere-installed-delta-v1", "version": tag[1:],
            "notes": "Latest published release. Use the official download center for manual installation when no authenticated update is offered.",
            "channel": "stable", "packages": []}

def archive(path, files):
    if path.exists():
        raise ValueError("Refusing to overwrite an existing deployment archive")
    with zipfile.ZipFile(path, "x", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name, source in sorted(files.items()):
            z.write(source, name)
    with zipfile.ZipFile(path) as z:
        if z.testzip() is not None:
            raise ValueError("Archive integrity check failed")

def prepare_published_update(release, assets_dir, fallback_manifest, update):
    tag = release["tag_name"]
    if assets_dir is None or tuple(map(int, tag[1:].split("."))) < (1, 0, 10):
        prepare(fallback_manifest, update)
        return
    metadata = {a["name"]: a for a in release["assets"]}
    source = assets_dir / "Snapvere-update-stable.json"
    info = metadata["Snapvere-update-stable.json"]
    if source.is_symlink() or not source.is_file() or source.stat().st_size != info["size"] or source.stat().st_size > 8192:
        raise ValueError("Missing published update manifest")
    raw = source.read_bytes()
    if "sha256:" + hashlib.sha256(raw).hexdigest() != info["digest"]:
        raise ValueError("Published update manifest digest mismatch")
    data = json.loads(raw)
    if data.get("version") != tag[1:] or data.get("product") != "snapvere-tauri-windows":
        raise ValueError("Incorrect published update manifest")
    # Manual-only releases publish the complete download inventory but never
    # authorize a binary in the installed-update feed without publisher trust.
    expected = [{"name": name, "size": metadata[name]["size"],
                 "sha256": metadata[name]["digest"][7:]}
                for name in package_names_for_version(tag[1:])]
    if data.get("channel") != "stable" or data.get("packages") != expected:
        raise ValueError("Published manifest does not match the release inventory")
    if "installer_catalog" not in data:
        prepare(fallback_manifest, update)
        return
    envelope = data["installer_catalog"]
    if not isinstance(envelope, dict):
        raise ValueError("Malformed authenticated installer catalog")
    prepare_installer(envelope, assets_dir / "Snapvere-Update.exe", tag[1:], update,
                      os.environ.get("SNAPVERE_UPDATE_PUBLIC_KEY_HEX", ""),
                      os.environ.get("SNAPVERE_UPDATE_KEY_PIN", ""))


def build(release, out, assets_dir=None):
    catalog = release_catalog(release)
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        manifest = tmp / "stable.json"
        manifest.write_text(json.dumps(catalog, indent=2)+"\n", encoding="utf-8")
        update = tmp / "update"
        prepare_published_update(release, assets_dir, manifest, update)
        update_files = {p.relative_to(update).as_posix():p for p in update.rglob("*") if p.is_file()}
        update_files["README.txt"] = ROOT / "deploy/update.snapvere.com/README.txt"
        share = ROOT / "deploy/snpv.re"
        share_files = {n:share/n for n in ("index.php","service.php","direct-signal.php","resume.php","maintenance.php",".htaccess","README.txt")}
        share_files.update({"viewer.html":ROOT/"services/sharing/index.html",
                            "share.css":ROOT/"services/sharing/share.css",
                            "share.js":ROOT/"services/sharing/share.js",
                            "share-history.js":ROOT/"services/sharing/share-history.js",
                            "direct.html":ROOT/"services/sharing/direct.html",
                            "direct.mjs":ROOT/"services/sharing/direct.mjs",
                            "direct.css":ROOT/"services/sharing/direct.css",
                            "robots.txt":ROOT/"services/sharing/robots.txt"})
        for n in (".htaccess", "index.php", "api.php", "core.php", "accounts.php", "sync.php", "billing.php", "billing_events.php", "stripe-webhook.php", "admin.php", "manage.php", "provision.php", "operator.php", "enrollment.php", "recovery.php", "identity.php", "sessions.php", "password_reset.php", "registration.php", "trash.php", "mfa.php", "email_identity.php", "links.php", "shared.php", "shared.js", "cloud.js", "cloud.css", "register.php", "register.js", "forgot.php", "forgot.js"):
            share_files["cloud/" + n] = share / "cloud" / n
        for n in ("styles.css","favicon.svg","fonts/inter-latin.woff2"):
            share_files[n] = ROOT/"site"/n
        archive(out/"snpv.re-English.zip",share_files)
        archive(out/"update.snapvere.com-English.zip",update_files)
        if assets_dir is not None:
            build_official(release, assets_dir, tmp / "official", out)
        print(f"Root-ready web packages, published catalog v{catalog['version']}")


def build_official(release, assets_dir, staging, out):
    catalog = release_catalog(release)
    if tuple(map(int, catalog["version"].split("."))) < (1, 0, 2):
        raise ValueError("Current unified desktop release required")
    metadata = {a["name"]: a for a in release["assets"]}
    shutil.copytree(ROOT / "site", staging)
    target = staging / "files/current"
    target.mkdir(parents=True, exist_ok=False)
    cards, checksums = [], []
    labels = {
        "Snapvere-Portable.exe": ("Windows", "Portable app"),
        "Snapvere-Setup.exe": ("Windows", "Installer"),
        "Snapvere-Setup.msi": ("Windows", "MSI installer"),
        "Snapvere-Update.exe": ("Windows", "Update existing NSIS installation"),
        "Snapvere-Linux-amd64.deb": ("Linux preview", "Debian package"),
        "Snapvere-Linux-x86_64.AppImage": ("Linux preview", "AppImage"),
    }
    for name in package_names_for_version(catalog["version"]):
        source, info = assets_dir / name, metadata[name]
        if source.is_symlink() or not source.is_file() or source.stat().st_size != info["size"]:
            raise ValueError("Missing or incorrect release package: " + name)
        dest = target / name
        shutil.copyfile(source, dest)
        with dest.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if info["digest"] != "sha256:" + digest:
            raise ValueError("Release integrity check failed: " + name)
        checksums.append(f"{digest}  {name}")
        platform, label = labels[name]
        cards.append(f'<article class="ecosystem-card"><p class="kicker">{platform}</p><h3>{label}</h3><p>{info["size"]/1048576:.1f} MiB</p><a class="btn btn--primary" href="/files/current/{name}" download>Download</a><details><summary>SHA-256 checksum</summary><code>{digest}</code></details></article>')
    (target / "SHA256SUMS.txt").write_text("\n".join(checksums) + "\n", encoding="ascii")
    section = (f'<h2>Current release · v{catalog["version"]}</h2><p class="ecosystem-muted">All desktop tools are free. Packages are unsigned unless separately confirmed. Linux packages are previews with limited recording and audio support. Checksums verify file integrity, not publisher identity.</p><div class="ecosystem-release-grid">' + "".join(cards) + '</div><p><a href="/files/current/SHA256SUMS.txt">Download SHA-256 checksums</a></p>')
    for relative in ("download/index.html", "download/tauri/index.html"):
        path = staging / relative
        original = path.read_text(encoding="utf-8")
        updated, count = re.subn(r"<!-- CURRENT_RELEASE_START -->.*?<!-- CURRENT_RELEASE_END -->", lambda _: section, original, flags=re.S)
        if count != 1:
            raise ValueError("Missing or duplicate current release section")
        path.write_text(updated, encoding="utf-8")
    archive(out / "snapvere.com-English.zip", {p.relative_to(staging).as_posix():p for p in staging.rglob("*") if p.is_file()})

if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--release-json", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--assets-dir", type=Path)
    args = ap.parse_args()
    build(json.loads(args.release_json.read_text(encoding="utf-8")), args.out, args.assets_dir)
