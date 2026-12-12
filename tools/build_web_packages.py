#!/usr/bin/env python3
# Snapvere by Brendigo
"""Create English, root-level shared-host deployment ZIPs.

Input: GitHub's published latest-release API response (never a draft).
No deployment credentials, keys, user recordings or unpublished manifests are included.
"""
import argparse
import hashlib
import json
import os
import re
import tempfile
import zipfile
from pathlib import Path
from generate_update_manifest import (PACKAGE_NAMES, SEMVER, MSI_RETIREMENT,
                                      PROVENANCE_NAME, package_names_for_version)
from prepare_update_site import prepare, prepare_installer
from build_owner_web import design_ready, stage_marketing, overlay_share, overlay_update, verified_copy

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
    if tuple(map(int, tag[1:].split("."))) >= MSI_RETIREMENT:
        expected.add(PROVENANCE_NAME)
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
            "notes": "Latest published release. Automatic installation requires a compatible verified update.",
            "channel": "stable", "packages": []}

def verify_build_provenance(release, assets_dir):
    """Check unsigned build evidence against the independently retrieved release."""
    catalog = release_catalog(release)
    if tuple(map(int, catalog["version"].split("."))) < MSI_RETIREMENT:
        return
    if assets_dir is None:
        raise ValueError("Build provenance asset required")
    metadata = {asset["name"]: asset for asset in release["assets"]}
    entry = metadata[PROVENANCE_NAME]
    source = assets_dir / PROVENANCE_NAME
    if (source.is_symlink() or not source.is_file()
            or not 1 <= entry["size"] <= 16384
            or source.stat().st_size != entry["size"]):
        raise ValueError("Missing or invalid build provenance asset")
    with source.open("rb") as stream:
        raw = stream.read(16385)
    if len(raw) != entry["size"] or "sha256:" + hashlib.sha256(raw).hexdigest() != entry["digest"]:
        raise ValueError("Build provenance digest mismatch")

    def unique_object(pairs):
        obj = {}
        for key, value in pairs:
            if key in obj:
                raise ValueError("Duplicate build provenance field")
            obj[key] = value
        return obj

    record = json.loads(raw, object_pairs_hook=unique_object)
    fields = {"schema", "repository", "source_sha", "version", "workflow_run_id",
              "workflow_run_attempt", "artifacts"}
    if (not isinstance(record, dict) or set(record) != fields
            or type(record["schema"]) is not int or record["schema"] != 1
            or record["repository"] != "bren-wp/Snapvere"
            or not isinstance(record["source_sha"], str)
            or not re.fullmatch(r"[a-f0-9]{40}", record["source_sha"])
            or record["source_sha"] != release.get("target_commitish")
            or record["version"] != catalog["version"]):
        raise ValueError("Build provenance identity mismatch")
    for field in ("workflow_run_id", "workflow_run_attempt"):
        if not isinstance(record[field], str) or not re.fullmatch(r"[1-9][0-9]{0,19}", record[field]):
            raise ValueError("Invalid build provenance workflow identity")
    expected = set(metadata) - {PROVENANCE_NAME, "SHA256SUMS.txt"}
    seen = set()
    if not isinstance(record["artifacts"], list):
        raise ValueError("Invalid build provenance inventory")
    for artifact in record["artifacts"]:
        if (not isinstance(artifact, dict) or set(artifact) != {"name", "size", "sha256"}
                or not isinstance(artifact["name"], str)
                or artifact["name"] not in expected or artifact["name"] in seen):
            raise ValueError("Unexpected build provenance artifact")
        name = artifact["name"]
        if (type(artifact["size"]) is not int or artifact["size"] != metadata[name]["size"]
                or artifact["sha256"] != metadata[name]["digest"][7:]):
            raise ValueError("Build provenance artifact metadata mismatch")
        seen.add(name)
    if seen != expected:
        raise ValueError("Incomplete build provenance inventory")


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


FULL_FORMATS = {
    "Snapvere-Setup.exe": "windows-nsis",
    "Snapvere-Setup.msi": "windows-msi",
    "Snapvere-Portable.exe": "windows-portable",
    "Snapvere-Linux-amd64.deb": "linux-deb-amd64",
    "Snapvere-Linux-x86_64.AppImage": "linux-appimage-x86_64",
    "Snapvere-Update.exe": "windows-nsis-upgrade",
}


def stage_full_release_assets(release, assets_dir, update):
    """Stage public unsigned artifacts, not authorization for native execution."""
    catalog = release_catalog(release)
    tag = release["tag_name"]
    if tuple(map(int, catalog["version"].split("."))) < (1, 0, 10):
        return
    if assets_dir is None:
        raise ValueError("Full release assets required")
    sha, identity = release.get("target_commitish"), release.get("id")
    if not isinstance(sha, str) or not re.fullmatch(r"[a-f0-9]{40}", sha):
        raise ValueError("Full release inventory requires exact commit identity")
    if type(identity) is not int or identity < 1:
        raise ValueError("Full release inventory requires immutable release ID")
    metadata = {item["name"]: item for item in release["assets"]}
    packages = []
    for name, distribution in FULL_FORMATS.items():
        if name not in package_names_for_version(catalog["version"]):
            continue
        relative = f"releases/{tag}/{name}"
        entry = metadata[name]
        digest = verified_copy(assets_dir / name, update / relative, entry)
        packages.append({"name": name, "distribution": distribution,
                         "path": "/" + relative, "size": entry["size"], "sha256": digest})
    inventory = {"product": "snapvere-full-release-v1", "channel": "stable",
                 "version": catalog["version"], "release_id": identity,
                 "source_sha": sha, "packages": packages}
    with (update / "release-assets.json").open("x", encoding="utf-8") as stream:
        json.dump(inventory, stream, indent=2)
        stream.write("\n")


def build(release, out, assets_dir=None):
    catalog = release_catalog(release)
    verify_build_provenance(release, assets_dir)
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        manifest = tmp / "stable.json"
        manifest.write_text(json.dumps(catalog, indent=2)+"\n", encoding="utf-8")
        update = tmp / "update"
        prepare_published_update(release, assets_dir, manifest, update)
        overlay_update(update)
        if design_ready():
            stage_full_release_assets(release, assets_dir, update)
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
        for n in ("styles.css","favicon.svg","fonts/inter-latin.woff2","fonts/LICENSE.txt"):
            share_files[n] = ROOT/"branding/web"/n
        archive(out/"snpv.re-English.zip",overlay_share(share_files, release, tmp))
        archive(out/"update.snapvere.com-English.zip",update_files)
        if design_ready():
            archive(out/"snapvere.com-English.zip", stage_marketing(release, assets_dir, tmp / "marketing"))
        else:
            print("Owner web designs not imported; marketing archive omitted. Stable release must remain blocked.")
        # A detached deployment receipt identifies the immutable release assets
        # and the exact generated ZIP bytes; it is not proof of live deployment.
        receipt = {"version": catalog["version"], "release_id": release.get("id"),
                   "release_target": release.get("target_commitish"),
                   "archives": {}}
        for path in sorted(out.glob("*.zip")):
            with path.open("rb") as stream:
                digest = hashlib.file_digest(stream, "sha256").hexdigest()
            receipt["archives"][path.name] = {"size": path.stat().st_size, "sha256": digest}
        with (out / "deployment-manifest.json").open("x", encoding="utf-8") as stream:
            json.dump(receipt, stream, indent=2, sort_keys=True)
            stream.write("\n")
        print(f"Root-ready web packages, published catalog v{catalog['version']}")



if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--release-json", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--assets-dir", type=Path)
    args = ap.parse_args()
    build(json.loads(args.release_json.read_text(encoding="utf-8")), args.out, args.assets_dir)
