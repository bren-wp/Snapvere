#!/usr/bin/env python3
# Snapvere by Brendigo
"""Offline deterministic tests for the Snapvere UI comparison gate."""
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import unittest

from PIL import Image, PngImagePlugin
sys.path.insert(0, str(Path(__file__).resolve().parent))
from compare_ui_references import (
    compare, audit, REQUIRED, compare_official_entries, compare_current_product,
)


class ReferenceCompareTests(unittest.TestCase):
    def test_identical_is_exact(self):
        with TemporaryDirectory() as d:
            root = Path(d)
            a = root / "actual.png"
            b = root / "approved.png"
            Image.new("RGB", (3, 2), (12, 35, 99)).save(a)
            Image.new("RGB", (3, 2), (12, 35, 99)).save(b)
            r = compare(a, b, root / "diff", 16)
            self.assertEqual(r["status"], "match")
            self.assertEqual(r["changed_pixels"], 0)

    def test_small_differences_are_not_certified_as_exact(self):
        with TemporaryDirectory() as d:
            root = Path(d)
            a = root / "a.png"
            b = root / "b.png"
            Image.new("RGB", (2, 2), (0, 0, 0)).save(a)
            Image.new("RGB", (2, 2), (1, 0, 0)).save(b)
            r = compare(a, b, root / "diff", 16)
            self.assertEqual(r["status"], "diff")
            self.assertEqual(r["changed_pixels"], 4)
            self.assertEqual(r["significant_pixels"], 0)

    def test_dimensions_fail(self):
        with TemporaryDirectory() as d:
            root = Path(d)
            a, b = root / "a.png", root / "b.png"
            Image.new("RGB", (2, 2)).save(a)
            Image.new("RGB", (3, 2)).save(b)
            self.assertEqual(compare(a, b, root / "diff", 16)["status"], "dimension_mismatch")

    def test_missing_references_fail_closed(self):
        with TemporaryDirectory() as d:
            root = Path(d)
            actual, reference = root / "actual", root / "approved"
            actual.mkdir()
            reference.mkdir()
            for filename in REQUIRED:
                Image.new("RGB", (2, 2)).save(actual / filename)
            row = audit(actual, reference, root / "report", 16, False)
            self.assertFalse(row["exact_reference_match_for_supplied_previews"])
            self.assertTrue(all(
                x["status"] == "missing_approved_reference" for x in row["comparisons"]
            ))

    def test_inventory_never_certifies_approved_reference(self):
        with TemporaryDirectory() as d:
            root = Path(d)
            actual = root / "actual"
            actual.mkdir()
            for filename in REQUIRED:
                Image.new("RGB", (2, 2)).save(actual / filename)
            row = audit(actual, None, root / "report", 16, True)
            self.assertFalse(row["exact_reference_match_for_supplied_previews"])
            self.assertEqual(row["missing_required_previews"], [])

    def test_official_comparison_requires_every_reference_and_zero_rgb_delta(self):
        with TemporaryDirectory() as d:
            root = Path(d)
            branding, actual, report = root / "branding", root / "actual", root / "report"
            originals = branding / "references" / "originals"
            originals.mkdir(parents=True)
            actual.mkdir()
            entries = []
            for n in range(1, 12):
                id = f"{n:02}"
                name = f"reference-{id}.png"
                entries.append({"id": id, "screen": f"screen-{id}",
                                "purpose": "test fixture", "sha256": "fixture",
                                "path": f"references/originals/{name}"})
                Image.new("RGB", (2, 2), (10, 20, 30)).save(originals / name)
                if n != 11:
                    Image.new("RGB", (2, 2), (10, 20, 30)).save(actual / name)
            result = compare_official_entries(entries, branding, actual, report, 16)
            self.assertFalse(result["all_official_rgb_exact"])
            self.assertEqual(result["comparisons"][-1]["status"], "missing_actual_capture")
            Image.new("RGB", (2, 2), (11, 20, 30)).save(actual / "reference-11.png")
            result = compare_official_entries(entries, branding, actual, report, 16)
            self.assertFalse(result["all_official_rgb_exact"])
            self.assertEqual(result["comparisons"][-1]["changed_pixels"], 4)
            self.assertEqual(result["comparisons"][-1]["significant_pixels"], 0)
            Image.new("RGB", (2, 2), (10, 20, 30)).save(actual / "reference-11.png")
            result = compare_official_entries(entries, branding, actual, report, 16)
            self.assertTrue(result["all_official_rgb_exact"])
            self.assertFalse(result["native_capture_provenance_verified"])
            self.assertFalse(result["native_functional_acceptance_verified"])
            with self.assertRaises(ValueError):
                compare_official_entries(entries, branding, originals, report, 16)

    def test_current_product_requires_consistent_evidence_and_preserves_exceptions(self):
        with TemporaryDirectory() as d:
            root = Path(d)
            branding, actual = root / "branding", root / "actual"
            originals = branding / "references" / "originals"
            originals.mkdir(parents=True)
            actual.mkdir()
            entries = []
            commit = "a" * 40
            for n in range(1, 12):
                rid = f"{n:02}"
                name = f"reference-{rid}.png"
                baseline = originals / name
                Image.new("RGB", (2, 2), (10, 20, 30)).save(baseline)
                entries.append({"id": rid, "screen": rid, "path": f"references/originals/{name}",
                                "sha256": hashlib.sha256(baseline.read_bytes()).hexdigest()})
                if rid == "10":
                    continue
                path = actual / name
                info = PngImagePlugin.PngInfo()
                info.add_text("fixture", "synthetic regression, not native evidence")
                Image.new("RGB", (2, 2), (10, 20, 31 if rid == "05" else 30)).save(path, pnginfo=info)
                meta = {
                    "artifact": name, "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                    "source": "native_Windows_screen_region_of_Snapvere_HWND",
                    "is_browser_preview": False, "capture_commit_operator_confirmed": commit,
                    "theme_operator_confirmed": "dark", "screen_state_operator_confirmed": path.stem,
                    "locale_operator_confirmed": "en", "captured_pixel_dimensions": [2, 2],
                    "display_dpi": 120, "display_scale_percent": 125,
                    "fixture_operator_confirmed": "synthetic fixture only",
                }
                path.with_suffix(".metadata.json").write_text(json.dumps(meta))
            report = root / "report"
            result = compare_current_product(entries, branding, actual, report, 16, commit)
            self.assertTrue(result["comparable_rgb_exact"])
            self.assertTrue(result["capture_metadata_complete"])
            self.assertFalse(result["production_visual_accepted"])
            self.assertEqual(result["comparisons"][4]["status"], "integrated_settings_visual_review_required")
            self.assertEqual(result["comparisons"][9]["status"], "not_applicable_owner_decision")
            self.assertTrue((report / "reference-01" / "overlay.png").is_file())
            with self.assertRaises(ValueError):
                compare_current_product(entries, branding, actual, report, 16, commit)
            (actual / "reference-01.metadata.json").unlink()
            (actual / "reference-02.png").write_bytes((originals / "reference-02.png").read_bytes())
            result = compare_current_product(entries, branding, actual, root / "report2", 16, commit)
            self.assertFalse(result["capture_metadata_complete"])
            self.assertFalse(result["comparable_rgb_exact"])
            self.assertEqual(result["comparisons"][1]["status"], "invalid_capture_evidence")


if __name__ == "__main__":
    unittest.main()
