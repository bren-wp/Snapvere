#!/usr/bin/env python3
# Snapvere by Brendigo
"""Fail on identical maintained files and retain every repeated-window candidate."""
import argparse
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
DIRECTORIES = (
    ROOT / "apps/desktop/src",
    ROOT / "apps/desktop/src-tauri/src",
    ROOT / "apps/desktop/src-tauri/native",
    ROOT / "apps/desktop/src-tauri/examples",
    ROOT / "deploy",
    ROOT / "services/sharing",
    ROOT / "branding/web",
    ROOT / "tools",
)
EXTENSIONS = {".rs", ".ts", ".tsx", ".c", ".h", ".mjs", ".py", ".css", ".sh", ".php", ".js"}
CATALOGS = {
    "apps/desktop/src/lib/i18nEditor.ts",
    "apps/desktop/src/lib/i18nFeedback.ts",
    "apps/desktop/src/lib/i18nGeneral.ts",
    "apps/desktop/src/lib/i18nHelp.ts",
    "apps/desktop/src/lib/i18nMisc.ts",
}
WINDOW = 12


def analyze(root, files, mirrors):
    exact = defaultdict(list)
    blocks = defaultdict(list)
    scanned = 0
    for path in sorted(set(files)):
        relative = path.relative_to(root).as_posix()
        if relative in mirrors:
            continue
        scanned += 1
        source = path.read_bytes()
        exact[sha256(source).hexdigest()].append(relative)
        if relative in CATALOGS:
            continue
        lines = [
            (number, re.sub(r"\s+", " ", line.strip()))
            for number, line in enumerate(source.decode("utf-8-sig").splitlines(), 1)
            if line.strip() and not line.lstrip().startswith(("//", "#", "/*", "*"))
        ]
        for index in range(len(lines) - WINDOW + 1):
            window = lines[index:index + WINDOW]
            normalized = "\n".join(line for _, line in window)
            if len(normalized) < 300:
                continue
            digest = sha256(normalized.encode()).hexdigest()
            blocks[digest].append({"path": relative, "line": window[0][0],
                                   "end_line": window[-1][0], "index": index})
    duplicates = [items for items in exact.values() if len(items) > 1]
    candidates = [
        {"sha256": digest, "locations": locations}
        for digest, locations in blocks.items()
        if len({location["path"] for location in locations}) > 1
    ]
    # Merge only consecutive windows whose entire occurrence sets advance by
    # one normalized line. Keep every constituent digest for manual review.
    by_positions = {
        tuple((loc["path"], loc["index"]) for loc in item["locations"]): item
        for item in candidates
    }
    clusters = []
    for positions, item in by_positions.items():
        previous = tuple((path, index - 1) for path, index in positions)
        if previous in by_positions:
            continue
        chain = [item]
        following = tuple((path, index + 1) for path, index in positions)
        while following in by_positions:
            chain.append(by_positions[following])
            following = tuple((path, index + 1) for path, index in following)
        clusters.append({
            "classification": "UNREVIEWED",
            "window_sha256": [entry["sha256"] for entry in chain],
            "locations": [
                {"path": first["path"], "line": first["line"], "end_line": last["end_line"]}
                for first, last in zip(item["locations"], chain[-1]["locations"])
            ],
        })
    return {"maintained_files": scanned, "verified_mirrors": sorted(mirrors),
            "identical_file_groups": duplicates, "candidate_count": len(candidates),
            "candidates": candidates, "cluster_count": len(clusters), "clusters": clusters}


def main():
    from build_owner_web import verified_web_asset_mirrors

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "audit-evidence/repeated-source-windows.json")
    args = parser.parse_args()
    files = sorted({
        path for directory in DIRECTORIES for path in directory.rglob("*")
        if path.is_file() and path.suffix in EXTENSIONS
        and not {"target", "node_modules", "__pycache__"} & set(path.parts)
    })
    try:
        mirrors = verified_web_asset_mirrors(ROOT)
    except ValueError as error:
        raise SystemExit(str(error)) from error
    report = analyze(ROOT, files, mirrors)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    duplicates = report["identical_file_groups"]
    print(f"Verified deployment mirrors: {len(mirrors)}")
    print(f"Duplicate-source audit: {report['maintained_files']} maintained files, {len(duplicates)} identical-file groups")
    print(f"Cross-file repeated 12-line windows requiring review: {report['candidate_count']}")
    print(f"Overlap clusters: {report['cluster_count']}; complete evidence: {args.out}")
    if duplicates:
        for items in duplicates:
            print("  Identical: " + " | ".join(items))
        raise SystemExit("Duplicate source files must be consolidated or explicitly reviewed")


if __name__ == "__main__":
    main()
