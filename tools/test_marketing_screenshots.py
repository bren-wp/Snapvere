#!/usr/bin/env python3
# Snapvere by Brendigo
"""Synthetic PNGs are unit fixtures only; never use them in the marketing README."""
import hashlib
import json
from pathlib import Path
import struct
import tempfile
import unittest
import zlib

from verify_marketing_screenshots import FOLDER, STATES, verify

def chunk(kind, payload):
    return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload))


def fixture_png(color):
    header = struct.pack(">IIBBBBB", 40, 40, 8, 2, 0, 0, 0)
    raw = (b"\0" + bytes([color, 0, 0]) * 40) * 40
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


class MarketingGateTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / FOLDER).mkdir(parents=True)
        self.manifest_path = f"{FOLDER}/manifest.json"
        self.tracked = {self.manifest_path}
        self.manifest = dict(schema=1, version="1.0.18", desktop_tree="a"*40, branding_tree="b"*40, captures={})
        for i, state in enumerate(STATES):
            path = f"{FOLDER}/{state}.png"
            data = fixture_png(i + 1)
            (self.root / path).write_bytes(data)
            self.tracked.add(path)
            self.manifest["captures"][state] = dict(
                path=path, sha256=hashlib.sha256(data).hexdigest(), dimensions=[40, 40],
                source="native_Windows_screen_region_of_Snapvere_HWND", is_browser_preview=False,
                source_commit="c"*40, desktop_tree="a"*40, branding_tree="b"*40,
                locale="en", theme="dark", human_reviewed=True, privacy_reviewed=True,
            )
        (self.root / "README.md").write_text("\n".join(f"![{s}]({FOLDER}/{s}.png)" for s in STATES))

    def check(self):
        (self.root / self.manifest_path).write_text(json.dumps(self.manifest))
        verify(self.root, revision="d"*40, desktop_tree="a"*40, branding_tree="b"*40,
               version="1.0.18", tracked=self.tracked)

    def test_complete_inventory(self):
        self.check()

    def test_missing_manifest(self):
        self.tracked.remove(self.manifest_path)
        with self.assertRaises(ValueError):
            self.check()

    def test_stale_tree(self):
        self.manifest["desktop_tree"] = "e"*40
        with self.assertRaises(ValueError):
            self.check()

    def test_fixture_source_rejected(self):
        self.manifest["captures"]["home"]["is_browser_preview"] = True
        with self.assertRaises(ValueError):
            self.check()

    def test_linux_native_source_rejected_for_windows_marketing(self):
        self.manifest["captures"]["home"]["source"] = "native_linux_deb_executable_x11_virtual_display"
        with self.assertRaisesRegex(ValueError, "Non-Windows-native"):
            self.check()

    def test_missing_required_state(self):
        del self.manifest["captures"]["update-center"]
        with self.assertRaisesRegex(ValueError, "17 Windows"):
            self.check()

    def test_unreviewed(self):
        self.manifest["captures"]["editor"]["privacy_reviewed"] = False
        with self.assertRaises(ValueError):
            self.check()

    def test_changed_bytes(self):
        (self.root / FOLDER / "settings.png").write_bytes(b"broken")
        with self.assertRaises(ValueError):
            self.check()

    def test_link_not_image(self):
        (self.root / "README.md").write_text(f"[Home]({FOLDER}/home.png)")
        with self.assertRaises(ValueError):
            self.check()

    def test_duplicate_images(self):
        data = (self.root / FOLDER / "home.png").read_bytes()
        (self.root / FOLDER / "editor.png").write_bytes(data)
        self.manifest["captures"]["editor"]["sha256"] = hashlib.sha256(data).hexdigest()
        with self.assertRaises(ValueError):
            self.check()

    def test_invalid_compressed_raster_with_valid_crc_and_hash(self):
        path = self.root / FOLDER / "home.png"
        header = struct.pack(">IIBBBBB", 40, 40, 8, 2, 0, 0, 0)
        data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", b"invalid") + chunk(b"IEND", b"")
        path.write_bytes(data)
        self.manifest["captures"]["home"]["sha256"] = hashlib.sha256(data).hexdigest()
        with self.assertRaises((ValueError, OSError)):
            self.check()

    def test_truncated_png_even_with_matching_hash(self):
        path = self.root / FOLDER / "home.png"
        data = path.read_bytes()[:-3]
        path.write_bytes(data)
        self.manifest["captures"]["home"]["sha256"] = hashlib.sha256(data).hexdigest()
        with self.assertRaises(ValueError):
            self.check()

if __name__ == "__main__":
    unittest.main()
