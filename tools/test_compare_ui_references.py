#!/usr/bin/env python3
# Snapvere by Brendigo
"""Offline deterministic tests for the Snapvere UI comparison gate."""
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import unittest

from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parent))
from compare_ui_references import compare, audit, REQUIRED, compare_official_entries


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


if __name__ == "__main__":
    unittest.main()
