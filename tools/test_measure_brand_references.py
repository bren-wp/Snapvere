#!/usr/bin/env python3
# Snapvere by Brendigo
"""Check exact RGB accounting and invalid input handling."""
import unittest
from PIL import Image
from measure_brand_references import describe


class ReferenceMeasurementTests(unittest.TestCase):
    def test_exact_color_counts_and_bounds(self):
        image = Image.new("RGB", (4, 1), (12, 24, 36))
        image.putpixel((3, 0), (100, 120, 140))
        report = describe(image)
        self.assertEqual(report["pixels"], 4)
        self.assertEqual(report["mean_rgb"], [34.0, 48.0, 62.0])
        self.assertEqual(report["median_rgb"], [12, 24, 36])
        self.assertEqual(report["channel_extrema"], [[12, 100], [24, 120], [36, 140]])
        self.assertEqual(report["dominant_colors"][0],
                         {"rgb": [12, 24, 36], "hex": "#0c1824",
                          "count": 3, "percent": 75.0})

    def test_rejects_non_rgb_and_empty_regions(self):
        for image in (Image.new("RGBA", (1, 1)), Image.new("RGB", (0, 0))):
            with self.assertRaises(ValueError):
                describe(image)


if __name__ == "__main__":
    unittest.main()
