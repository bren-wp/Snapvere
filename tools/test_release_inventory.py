#!/usr/bin/env python3
# Snapvere by Brendigo
"""Regression tests for the unified and historical public release inventories."""
import unittest
from build_web_packages import release_catalog, EXTRA
from generate_update_manifest import PACKAGE_NAMES, package_names_for_version


def fixture(version, names):
    return {
        "tag_name": "v" + version, "draft": False, "prerelease": False,
        "assets": [
            {"name": name, "state": "uploaded", "size": 2000000,
             "digest": "sha256:" + "a" * 64,
             "browser_download_url":
                 f"https://github.com/bren-wp/Snapvere/releases/download/v{version}/{name}"}
            for name in sorted(names)
        ],
    }


class ReleaseInventoryTests(unittest.TestCase):
    def test_exact_unified_and_historical_inventories(self):
        names = set(PACKAGE_NAMES) | EXTRA
        legacy = names | {name.replace("Snapvere-", "Snapvere-Pro-", 1) for name in PACKAGE_NAMES}
        self.assertEqual(len(names), 8)
        self.assertEqual(len(legacy), 13)
        current = set(package_names_for_version("1.0.10")) | EXTRA
        self.assertEqual(len(current), 9)
        for version, inventory in (("1.0.1", legacy), ("1.0.2", names), ("1.0.9", names),
                                   ("1.0.10", current), ("1.1.0", current)):
            self.assertEqual(release_catalog(fixture(version, inventory))["packages"], [])
        for version, inventory in (("1.0.1", names), ("1.0.2", legacy),
                                   ("1.0.2", names - {"SHA256SUMS.txt"}),
                                   ("1.0.10", names), ("1.0.9", current)):
            with self.assertRaises(ValueError):
                release_catalog(fixture(version, inventory))

    def test_reject_duplicate_and_unverified_asset(self):
        release = fixture("1.0.2", set(PACKAGE_NAMES) | EXTRA)
        release["assets"].append(release["assets"][0])
        with self.assertRaises(ValueError):
            release_catalog(release)
        release["assets"].pop()
        release["assets"][0]["digest"] = None
        with self.assertRaises(ValueError):
            release_catalog(release)


if __name__ == "__main__":
    unittest.main()
