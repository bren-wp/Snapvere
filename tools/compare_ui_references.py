#!/usr/bin/env python3
# Snapvere by Brendigo
"""SNAPVERE UI reference audit. Never accepts screenshots as approved baselines.

Inventory mode reports coverage gaps; compare mode requires an external approved
reference PNG for every actual PNG. Results record exact and tolerant pixel deltas.
"""
import argparse
import hashlib
import json
import re
import shutil
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image, ImageChops, ImageStat

from check_brand_references import verify as verify_brand_references

# Application/window-state coverage, not the separately deployed marketing site.
REQUIRED = (
    "home.png", "home-clipboard-import-error.png", "home-compact.png", "home-hover.png", "home-focus.png",
    "home-legacy-light-host.png", "home-hover-legacy-light-host.png",
    "settings.png", "settings-hotkeys.png", "settings-capture.png",
    "settings-recording.png", "settings-recording-gif-disabled.png",
    "settings-save.png", "settings-privacy.png", "settings-about.png",
    "settings-legacy-light-host.png", "settings-general-dark.png",
    "settings-hotkeys-legacy-light-host.png", "settings-capture-legacy-light-host.png",
    "settings-recording-legacy-light-host.png", "settings-save-legacy-light-host.png",
    "settings-privacy-legacy-light-host.png", "settings-about-legacy-light-host.png",
    "editor.png", "editor-legacy-light-host.png", "capture-overlay.png",
    "recbar-palette.png", "recbar-stop-error.png",
)
# Native Window/WebView2, gallery/player, and non-default control states are
# intentionally NOT certified by this headless Chromium screenshot harness.
NATIVE_ONLY = (
    "recbar-recording", "recbar-paused", "recbar-error", "recbar-finishing",
    "recdraw", "recframe", "gallery-populated", "viewer-image", "viewer-video",
    "save-as-dialog", "capture-cancel-dialog", "settings-general",
    "home-hover-focus-disabled", "editor-active-hover-focus",
)


def compare(actual: Path, reference: Path, output: Path, threshold: int, bundle=False):
    with Image.open(actual) as a, Image.open(reference) as r:
        a = a.convert("RGB")
        r = r.convert("RGB")
        row = {"file": actual.name, "actual_size": list(a.size), "reference_size": list(r.size)}
        if bundle:
            output.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(reference, output / "reference.png")
            shutil.copyfile(actual, output / "actual.png")
        if a.size != r.size:
            row["status"] = "dimension_mismatch"
            return row
        delta = ImageChops.difference(a, r)
        pixels = a.width * a.height
        exact = tolerant = 0
        for rgb in delta.getdata():
            value = max(rgb)
            exact += value > 0
            tolerant += value > threshold
        row.update(
            changed_pixels=exact,
            changed_percent=round(100 * exact / pixels, 4),
            significant_pixels=tolerant,
            significant_percent=round(100 * tolerant / pixels, 4),
            mean_rgb_error=round(sum(ImageStat.Stat(delta).mean) / 3, 4),
            status="match" if exact == 0 else "diff",
        )
        output.mkdir(parents=True, exist_ok=True)
        delta.save(output / (actual.stem + "-diff.png"))
        if bundle:
            Image.blend(r, a, 0.5).save(output / "overlay.png")
        return row


def audit(actual_dir: Path, reference_dir: Path | None, report_dir: Path,
          threshold: int, inventory_only: bool):
    actual_files = sorted(p for p in actual_dir.glob("*.png") if p.is_file())
    found = {p.name for p in actual_files}
    missing = sorted(set(REQUIRED) - found)
    result = {
        "project": "SNAPVERE Tauri/Rust Windows",
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "mode": "inventory" if inventory_only else "reference-comparison",
        "threshold": threshold,
        "actual_dir": str(actual_dir),
        "reference_dir": str(reference_dir) if reference_dir else None,
        "present": sorted(found),
        "missing_required_previews": missing,
        "native_windows_unverified": list(NATIVE_ONLY),
        "comparisons": [],
        "exact_reference_match_for_supplied_previews": False,
        "native_windows_pixel_perfect_accepted": False,
        "warning": "Chromium previews with stubbed Tauri IPC are NOT native Windows hardware QA.",
    }
    if not inventory_only:
        assert reference_dir is not None
        if actual_dir.resolve() == reference_dir.resolve():
            raise ValueError("Approved baseline directory must differ from captured screenshots")
        for actual in actual_files:
            reference = reference_dir / actual.name
            if not reference.is_file():
                result["comparisons"].append({"file": actual.name, "status": "missing_approved_reference"})
                continue
            result["comparisons"].append(compare(actual, reference, report_dir / "diffs", threshold))
        # A green result requires complete capture coverage AND exact 0-pixel
        # deviation from externally approved baseline images.
        result["exact_reference_match_for_supplied_previews"] = bool(
            not missing and actual_files and
            all(row["status"] == "match" for row in result["comparisons"])
        )
    report_dir.mkdir(parents=True, exist_ok=True)
    (report_dir / "ui-reference-report.json").write_text(
        json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    return result


def compare_official_entries(entries, branding_dir: Path, actual_dir: Path,
                             report_dir: Path, threshold: int):
    """Compare every classified reference, not only the captures that exist."""
    originals = (branding_dir / "references" / "originals").resolve()
    if actual_dir.resolve() == originals or actual_dir.resolve().is_relative_to(originals):
        raise ValueError("Actual captures must be separate from the owner reference directory")
    if report_dir.resolve() == originals or report_dir.resolve().is_relative_to(originals):
        raise ValueError("Audit output must not modify the owner reference directory")
    rows = []
    for entry in entries:
        reference = branding_dir / entry["path"]
        actual = actual_dir / reference.name
        row = {"reference_id": entry["id"], "screen": entry["screen"],
               "state": entry["purpose"], "file": actual.name,
               "reference_sha256": entry["sha256"]}
        if not actual.is_file():
            row["status"] = "missing_actual_capture"
        elif actual.is_symlink() or actual.samefile(reference):
            row["status"] = "actual_is_reference_or_symlink"
        else:
            row.update(compare(actual, reference, report_dir / "diffs", threshold))
        rows.append(row)
    report = {
        "mode": "official-reference-comparison",
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "threshold": threshold,
        "reference_count": len(entries),
        "comparisons": rows,
        "all_official_rgb_exact": bool(len(rows) == 11 and
                                       all(row["status"] == "match" for row in rows)),
        "native_capture_provenance_verified": False,
        "native_functional_acceptance_verified": False,
        "warning": "Exact RGB equality does not authenticate the capture source or prove runtime functionality.",
    }
    report_dir.mkdir(parents=True, exist_ok=True)
    (report_dir / "official-reference-report.json").write_text(
        json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    return report


# Preserve the archival gate. Only reference 10 is retired; reference 05
# requires separate visual review because its window composition changed.
PRODUCT_EXACT = frozenset(("01", "02", "03", "04", "06", "07", "08", "09", "11"))
PRODUCT_ACTIVE = PRODUCT_EXACT | {"05"}


def capture_metadata(actual: Path, commit: str, dimensions):
    sidecar = actual.with_suffix(".metadata.json")
    if not sidecar.is_file() or sidecar.is_symlink():
        raise ValueError("Missing or unsafe capture metadata")
    meta = json.loads(sidecar.read_text(encoding="utf-8-sig"))
    expected = {
        "artifact": actual.name,
        "sha256": hashlib.sha256(actual.read_bytes()).hexdigest(),
        "source": "native_Windows_screen_region_of_Snapvere_HWND",
        "is_browser_preview": False,
        "capture_commit_operator_confirmed": commit,
        "theme_operator_confirmed": "dark",
        "screen_state_operator_confirmed": actual.stem,
        "locale_operator_confirmed": "en",
        "captured_pixel_dimensions": dimensions,
    }
    if not isinstance(meta, dict) or any(meta.get(k) != v for k, v in expected.items()):
        raise ValueError("Capture metadata does not match image, state or commit")
    dpi = meta.get("display_dpi")
    if type(dpi) is not int or dpi not in (96, 120, 144, 192):
        raise ValueError("Unsupported or missing capture DPI")
    if meta.get("display_scale_percent") != dpi * 100 // 96:
        raise ValueError("Inconsistent display scale")
    fixture = meta.get("fixture_operator_confirmed")
    if not isinstance(fixture, str) or not fixture.strip():
        raise ValueError("Missing fixture description")
    return meta


def compare_current_product(entries, branding_dir: Path, actual_dir: Path,
                            report_dir: Path, threshold: int, commit: str):
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("Expected full lowercase commit SHA")
    if len(entries) != 11 or {entry["id"] for entry in entries} != PRODUCT_ACTIVE | {"10"}:
        raise ValueError("Unexpected product reference inventory")
    originals = (branding_dir / "references" / "originals").resolve()
    actual_root, report_root = actual_dir.resolve(), report_dir.resolve()
    if any(p == originals or p.is_relative_to(originals) for p in (actual_root, report_root)):
        raise ValueError("Evidence must not modify the owner reference directory")
    if (report_root == actual_root or report_root.is_relative_to(actual_root)
            or actual_root.is_relative_to(report_root) or originals.is_relative_to(report_root)):
        raise ValueError("Evidence output and captured images must be separate")
    # Require a fresh output directory to avoid stale diff files and symlink targets.
    if report_dir.exists() and any(report_dir.iterdir()):
        raise ValueError("Use a new empty evidence directory")
    rows = []
    for entry in entries:
        rid = entry["id"]
        reference = branding_dir / entry["path"]
        actual = actual_dir / reference.name
        row = {"reference_id": rid, "screen": entry["screen"],
               "reference_sha256": entry["sha256"], "metadata_consistent": False}
        if rid == "10":
            row["status"] = "not_applicable_owner_decision"
        elif not actual.is_file():
            row["status"] = "missing_actual_capture"
        elif actual.is_symlink() or actual.samefile(reference):
            row["status"] = "actual_is_reference_or_symlink"
        else:
            try:
                if hashlib.sha256(actual.read_bytes()).hexdigest() == entry["sha256"]:
                    raise ValueError("Actual capture is an exact copy of the archived file")
                with Image.open(actual) as image:
                    dimensions = list(image.size)
                row["capture"] = capture_metadata(actual, commit, dimensions)
                row.update(compare(actual, reference, report_dir / ("reference-" + rid),
                                   threshold, bundle=True))
                row["metadata_consistent"] = True
                if rid == "05":
                    row["diagnostic_status"] = row["status"]
                    row["status"] = "integrated_settings_visual_review_required"
            except (OSError, ValueError, TypeError) as error:
                row["status"] = "invalid_capture_evidence"
                row["error"] = str(error)
        rows.append(row)
    exact = [row for row in rows if row["reference_id"] in PRODUCT_EXACT]
    active = [row for row in rows if row["reference_id"] in PRODUCT_ACTIVE]
    dpis = {row["capture"]["display_dpi"] for row in active if row["metadata_consistent"]}
    report = {
        "mode": "current-product-reference-diagnostics",
        "expected_commit": commit,
        "comparisons": rows,
        "comparable_rgb_exact": all(row["status"] == "match" for row in exact),
        "capture_metadata_complete": all(row["metadata_consistent"] for row in active) and len(dpis) == 1,
        "integrated_settings_visual_review_required": True,
        "native_capture_provenance_verified": False,
        "native_functional_acceptance_verified": False,
        "production_visual_accepted": False,
        "warning": "Operator metadata is not authenticated hardware evidence. Reference 05 requires independent review; reference 10 is archival.",
    }
    report_dir.mkdir(parents=True, exist_ok=True)
    (report_dir / "current-product-reference-report.json").write_text(
        json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return report


def audit_official(actual_dir: Path, report_dir: Path, threshold: int):
    root = Path(__file__).resolve().parents[1]
    verify_brand_references(root)
    branding_dir = root / "branding"
    manifest = json.loads((branding_dir / "manifest.json").read_text(encoding="utf-8"))
    return compare_official_entries(manifest["references"], branding_dir, actual_dir,
                                    report_dir, threshold)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--actual-dir", type=Path, default=Path("docs/screenshots"))
    parser.add_argument("--reference-dir", type=Path, help="Approved user-provided PNG baselines")
    parser.add_argument("--report-dir", type=Path, default=Path("docs/visual-audit"))
    parser.add_argument("--threshold", type=int, default=16)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--inventory", action="store_true")
    mode.add_argument("--official", action="store_true", help="Compare all 11 preserved owner references by ID")
    mode.add_argument("--current-product", action="store_true", help="Audit current product captures and operator metadata")
    parser.add_argument("--commit", help="Full expected Git commit SHA for current-product captures")
    args = parser.parse_args()
    if not 0 <= args.threshold <= 255:
        parser.error("--threshold must be from 0 to 255")
    if args.current_product:
        if args.reference_dir is not None or not args.commit:
            parser.error("--current-product requires --commit and uses the immutable owner references")
        root = Path(__file__).resolve().parents[1]
        verify_brand_references(root)
        branding = root / "branding"
        manifest = json.loads((branding / "manifest.json").read_text(encoding="utf-8"))
        result = compare_current_product(manifest["references"], branding, args.actual_dir,
                                         args.report_dir, args.threshold, args.commit)
        print(json.dumps(result, indent=2, ensure_ascii=False))
        return 0 if result["comparable_rgb_exact"] and result["capture_metadata_complete"] else 1
    if args.official:
        if args.reference_dir is not None:
            parser.error("--official uses only the preserved owner references")
        result = audit_official(args.actual_dir, args.report_dir, args.threshold)
        print(json.dumps(result, indent=2, ensure_ascii=False))
        return 0 if result["all_official_rgb_exact"] else 1
    if not args.inventory and args.reference_dir is None:
        parser.error("--reference-dir is required for comparisons; use --inventory for preview coverage")
    result = audit(args.actual_dir, args.reference_dir, args.report_dir,
                   args.threshold, args.inventory)
    print(json.dumps(result, indent=2, ensure_ascii=False))
    if result["missing_required_previews"]:
        return 2
    if args.inventory:
        return 0  # inventory is never a pixel-perfect acceptance certificate
    return 0 if result["exact_reference_match_for_supplied_previews"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
