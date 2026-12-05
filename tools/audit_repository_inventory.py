#!/usr/bin/env python3
# Snapvere by Brendigo
"""Exact tracked-tree inventory; evidence, not proof of vulnerability absence."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SOURCE = {".rs", ".c", ".h", ".ts", ".tsx", ".js", ".mjs", ".mts",
          ".py", ".php", ".sh", ".ps1", ".css", ".html", ".yml", ".yaml",
          ".toml", ".json", ".lock", ".xml", ".wxs", ".sql"}
def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)

def classify(name):
    if name.startswith(".github/"):
        return "ci-release"
    if name.startswith("apps/desktop/src-tauri/"):
        return "native"
    if name.startswith("apps/desktop/tests/"):
        return "desktop-test"
    if name.startswith("apps/desktop/"):
        return "desktop"
    if name.startswith(("services/sharing/", "deploy/")):
        return "service-deployment"
    if name.startswith("branding/web/"):
        return "shared-brand-assets"
    if name.startswith("tools/"):
        return "tools-tests"
    return "documentation-assets-other"

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    revision = git("rev-parse", "HEAD").decode().strip()
    # The report identifies HEAD, not a potentially different staged tree.
    if subprocess.run(["git", "diff", "--cached", "--quiet", revision, "--"], cwd=ROOT).returncode != 0:
        raise RuntimeError("Staged tree differs from audited revision: " + revision)
    records = []
    for row in git("ls-files", "--stage", "-z").split(b"\0"):
        if not row:
            continue
        meta, raw_name = row.split(b"\t", 1)
        mode, oid, stage = meta.decode("ascii").split()
        name = raw_name.decode("utf-8")
        if stage != "0":
            raise RuntimeError("Unmerged source: " + name)
        file = ROOT / name
        if mode not in ("100644", "100755") or file.is_symlink() or not file.is_file():
            raise RuntimeError("Unexpected tracked file type: " + name)
        # Compare actual checkout to the tracked object (Git's clean filters
        # can normalize line endings); inventory the bytes actually audited.
        actual = git("hash-object", "--path", name, name).decode().strip()
        if actual != oid:
            raise RuntimeError("Tracked source differs from index: " + name)
        raw = file.read_bytes()
        records.append({"path": name, "category": classify(name),
                        "source_or_config": file.suffix.lower() in SOURCE or file.name == ".htaccess",
                        "bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest()})
    assert records, "Missing tracked inventory"
    report = {"revision": revision,
              "coverage": "tracked inventory only; not individual semantic review",
              "total_files": len(records),
              "source_or_config": sum(item["source_or_config"] for item in records),
              "categories": dict(Counter(item["category"] for item in records)),
              "files": records}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2)+"\n", encoding="utf-8")
    print(f"Repository inventory: {report['total_files']} tracked files; {report['source_or_config']} source/config files")

if __name__ == "__main__":
    main()
