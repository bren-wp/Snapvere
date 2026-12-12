#!/usr/bin/env python3
# Snapvere by Brendigo
"""Assemble the owner-supplied designs with the maintained native service backends.

No old executables, account databases, credentials or unsigned update packages
are imported. Marketing content is frozen except verified release metadata.
"""
import base64
import hashlib
import json
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DESIGN = ROOT / "deploy/web-design"
MARKETING_PACKAGES = {
    "WINDOWS_EXE": "Snapvere-Setup.exe",
    "WINDOWS_PORTABLE": "Snapvere-Portable.exe",
    "LINUX_DEB": "Snapvere-Linux-amd64.deb",
    "LINUX_APPIMAGE": "Snapvere-Linux-x86_64.AppImage",
}
REQUIRED = (
    "snapvere.com/index.html", "snapvere.com/.htaccess",
    "snapvere.com/assets/js/config.js", "snapvere.com/core/gate-core.php",
    "snapvere.com/early-access/index.php",
    "snpv.re/short-home.html", "snpv.re/viewer.html", "snpv.re/direct.html",
    "update.snapvere.com/index.php",
)
FORBIDDEN_SUFFIXES = {".exe", ".msi", ".deb", ".appimage", ".pem", ".key", ".sql", ".zip", ".env"}


# Reviewed deployment mirrors: each domain is packaged independently, so its
# local assets must be retained. Do not edit mirrors independently. Compare
# their exact bytes with the maintained source before auditing or packaging.
WEB_ASSET_MIRRORS = {
    "deploy/web-design/snpv.re/assets/css/styles.css":
        "deploy/web-design/snapvere.com/assets/css/styles.css",
    "deploy/web-design/update.snapvere.com/assets/css/styles.css":
        "deploy/web-design/snapvere.com/assets/css/styles.css",
    "deploy/web-design/snpv.re/assets/js/motion.js":
        "deploy/web-design/snapvere.com/assets/js/motion.js",
    "deploy/web-design/update.snapvere.com/assets/js/motion.js":
        "deploy/web-design/snapvere.com/assets/js/motion.js",
    "deploy/web-design/snpv.re/assets/css/direct.css":
        "services/sharing/direct.css",
    "deploy/web-design/snpv.re/assets/css/share.css":
        "services/sharing/share.css",
    "deploy/web-design/update.snapvere.com/assets/css/updates.css":
        "deploy/update.snapvere.com/updates.css",
}


def verified_web_asset_mirrors(root=ROOT):
    """Return only explicit, byte-identical deployment mirrors; reject drift."""
    if not (root / "deploy/web-design").exists():
        return set()
    for mirror, canonical in WEB_ASSET_MIRRORS.items():
        copy, source = root / mirror, root / canonical
        if any(path.is_symlink() or not path.is_file() for path in (copy, source)):
            raise ValueError(f"Missing or unsafe web asset mirror: {mirror} -> {canonical}")
        if copy.read_bytes() != source.read_bytes():
            raise ValueError(f"Web asset mirror differs from canonical source: {mirror} -> {canonical}")
    return set(WEB_ASSET_MIRRORS)


def design_ready(required=False):
    if not DESIGN.exists():
        if required:
            raise ValueError("Owner-provided three-domain web sources have not been imported")
        return False
    for name in REQUIRED:
        if not (DESIGN / name).is_file():
            raise ValueError("Missing owner web source: " + name)
    for file in DESIGN.rglob("*"):
        rel = file.relative_to(DESIGN)
        if file.is_symlink() or file.suffix.lower() in FORBIDDEN_SUFFIXES:
            raise ValueError("Unsafe web baseline member: " + str(rel))
        if ("cloud" in rel.parts and rel.parts[-1] != "plans.css"
                and not (file.is_dir() and rel.parts == ("snapvere.com", "assets", "css", "cloud"))):
            raise ValueError("Retired account service in baseline: " + str(rel))
    verified_web_asset_mirrors()
    return True


def verified_copy(source, destination, entry):
    if source.is_symlink() or not source.is_file() or source.stat().st_size != entry["size"]:
        raise ValueError("Missing or incorrect release asset: " + source.name)
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, destination)
    with destination.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if destination.stat().st_size != entry["size"] or "sha256:" + digest != entry["digest"]:
        raise ValueError("Release asset digest mismatch: " + source.name)
    return digest


def stage_marketing(release, assets_dir, out):
    if not design_ready(required=True) or assets_dir is None:
        raise ValueError("Verified release assets are required")
    version = release["tag_name"][1:]
    assets = {item["name"]: item for item in release["assets"]}
    shutil.copytree(DESIGN / "snapvere.com", out)
    substitutions = {"SNAPVERE_VERSION": version}
    checksums = []
    for token, name in MARKETING_PACKAGES.items():
        entry = assets[name]
        digest = verified_copy(assets_dir / name, out / "files/current" / name, entry)
        substitutions["SIZE_" + token] = f'{entry["size"] / 1048576:.1f}'
        substitutions["SHA_" + token] = digest
        checksums.append(f"{digest}  {name}\n")
    (out / "files/current/SHA256SUMS.txt").write_text("".join(checksums), encoding="ascii")
    for relative in ("index.html", "assets/js/config.js", "core/gate-core.php"):
        path = out / relative
        source = path.read_text(encoding="utf-8")
        for key, value in substitutions.items():
            source = source.replace("{{" + key + "}}", value)
        if re.search(r"\{\{[A-Z_]+\}\}", source):
            raise ValueError("Unresolved release metadata: " + relative)
        path.write_text(source, encoding="utf-8")
    page = (out / "index.html").read_text(encoding="utf-8")
    inline = re.findall(r'<script type="application/ld\+json">(.*?)</script>', page, re.S)
    if len(inline) != 1:
        raise ValueError("Unexpected marketing structured data")
    json.loads(inline[0])
    csp_hash = base64.b64encode(hashlib.sha256(inline[0].encode("utf-8")).digest()).decode("ascii")
    htaccess = out / ".htaccess"
    rules = htaccess.read_text(encoding="utf-8")
    if rules.count("{{MARKETING_JSONLD_SHA256}}") != 1:
        raise ValueError("Missing marketing CSP marker")
    htaccess.write_text(rules.replace("{{MARKETING_JSONLD_SHA256}}", csp_hash), encoding="utf-8")
    # Keep the owner design and marketing plans. No signup or login is shipped.
    return {f.relative_to(out).as_posix(): f for f in out.rglob("*") if f.is_file()}


def overlay_share(files, release, work):
    # The supplied templates use the /assets layout. Map current maintained
    # scripts to those paths rather than reviving the supplied old protocol.
    if design_ready():
        root = DESIGN / "snpv.re"
        for path in root.rglob("*"):
            if path.is_file():
                files[path.relative_to(root).as_posix()] = path
        for name in ("share.js", "share-history.js", "direct.mjs"):
            files["assets/js/" + name] = files[name]
    version_file = work / "sharing-release.json"
    version_file.write_text(json.dumps({"product": "snapvere-link-sharing",
        "version": release["tag_name"][1:]}) + "\n", encoding="ascii")
    files["release.json"] = version_file
    return files


def overlay_update(out):
    if not design_ready():
        return
    root = DESIGN / "update.snapvere.com"
    # Never overwrite the verified stable.json, signature key, patches or
    # hardened catalog/download endpoints with the supplied old copies.
    for source in root.rglob("*"):
        if source.is_file():
            relative = source.relative_to(root)
            if relative.as_posix() != "index.php" and relative.parts[0] != "assets" and relative.as_posix() not in ("robots.txt", "sitemap.xml"):
                raise ValueError("Unexpected update presentation file: " + str(relative))
            destination = out / relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, destination)


if __name__ == "__main__":
    design_ready(required=True)
    print("All three owner web source trees are present")
