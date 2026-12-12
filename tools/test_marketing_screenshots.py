#!/usr/bin/env python3
# Snapvere by Brendigo
"""Synthetic PNGs are unit fixtures only; never use them in the marketing README."""
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import tempfile
import unittest
import zlib

from prepare_marketing_screenshots import prepare
from verify_marketing_screenshots import FOLDER, STATES, WINDOWS_SOURCE, git, verify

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
        # Use real temporary Git history; synthetic image bytes remain test-only.
        self.run_git("init", "--quiet")
        self.run_git("config", "user.name", "Snapvere test")
        self.run_git("config", "user.email", "test@example.invalid")
        for folder in ("apps/desktop", "branding"):
            (self.root / folder).mkdir(parents=True)
            (self.root / folder / "fixture.txt").write_text("original")
        self.run_git("add", "apps", "branding")
        self.run_git("commit", "--quiet", "-m", "Earlier source")
        self.stale_commit = git(self.root, "rev-parse", "HEAD")
        (self.root / "apps/desktop/fixture.txt").write_text("current")
        self.run_git("add", "apps")
        self.run_git("commit", "--quiet", "-m", "Capture source")
        self.source_commit = git(self.root, "rev-parse", "HEAD")
        self.desktop_tree = git(self.root, "rev-parse", "HEAD:apps/desktop")
        self.branding_tree = git(self.root, "rev-parse", "HEAD:branding")
        (self.root / FOLDER).mkdir(parents=True)
        self.manifest_path = f"{FOLDER}/manifest.json"
        self.tracked = {self.manifest_path}
        self.manifest = dict(schema=1, version="1.0.18", desktop_tree=self.desktop_tree,
                             branding_tree=self.branding_tree, captures={})
        for i, state in enumerate(STATES):
            path = f"{FOLDER}/{state}.png"
            data = fixture_png(i + 1)
            (self.root / path).write_bytes(data)
            self.tracked.add(path)
            self.manifest["captures"][state] = dict(
                path=path, sha256=hashlib.sha256(data).hexdigest(), dimensions=[40, 40],
                source="native_Windows_screen_region_of_Snapvere_HWND", is_browser_preview=False,
                source_commit=self.source_commit, desktop_tree=self.desktop_tree,
                branding_tree=self.branding_tree,
                locale="en", theme="dark", human_reviewed=True, privacy_reviewed=True,
            )
        (self.root / "README.md").write_text("\n".join(f"![{s}]({FOLDER}/{s}.png)" for s in STATES))

        # Evidence may be committed after capture without changing source trees.
        self.run_git("add", "README.md")
        self.run_git("commit", "--quiet", "-m", "Embed evidence")
        self.revision = git(self.root, "rev-parse", "HEAD")

    def run_git(self, *args):
        subprocess.run(["git", "-C", str(self.root), *args], check=True)

    def check(self):
        (self.root / self.manifest_path).write_text(json.dumps(self.manifest))
        verify(self.root, revision=self.revision, desktop_tree=self.desktop_tree,
               branding_tree=self.branding_tree, version="1.0.18", tracked=self.tracked)

    def test_complete_inventory(self):
        self.check()

    def test_nonexistent_capture_commit(self):
        self.manifest["captures"]["home"]["source_commit"] = "0"*40
        with self.assertRaisesRegex(ValueError, "missing or not an ancestor"):
            self.check()

    def test_ancestor_with_stale_source_trees(self):
        self.manifest["captures"]["home"]["source_commit"] = self.stale_commit
        with self.assertRaisesRegex(ValueError, "source trees differ"):
            self.check()

    def test_unrelated_commit_with_matching_source_trees(self):
        tree = git(self.root, "rev-parse", "HEAD^{tree}")
        unrelated = git(self.root, "commit-tree", tree, "-m", "Unrelated source")
        self.manifest["captures"]["home"]["source_commit"] = unrelated
        with self.assertRaisesRegex(ValueError, "missing or not an ancestor"):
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


class MarketingImportTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for folder in ("apps/desktop", "branding", "raw"):
            (self.root / folder).mkdir(parents=True)
        (self.root / "apps/desktop/package.json").write_text('{"version":"1.0.18"}')
        (self.root / "branding/fixture.txt").write_text("branding")
        for args in (("init", "--quiet"), ("config", "user.name", "Test"),
                     ("config", "user.email", "test@example.invalid"),
                     ("add", "apps", "branding"), ("commit", "--quiet", "-m", "Source")):
            subprocess.run(["git", "-C", str(self.root), *args], check=True)
        self.revision = git(self.root, "rev-parse", "HEAD")
        self.raw = self.root / "raw"
        self.reviews = self.root / "reviews.json"
        self.approvals = {}
        for i, state in enumerate(STATES):
            data = fixture_png(i + 1)
            digest = hashlib.sha256(data).hexdigest()
            (self.raw / f"{state}.png").write_bytes(data)
            metadata = dict(artifact=f"{state}.png", source=WINDOWS_SOURCE,
                            is_browser_preview=False, process="snapvere.exe",
                            screen_state_operator_confirmed=state,
                            theme_operator_confirmed="dark", locale_operator_confirmed="en",
                            capture_commit_operator_confirmed=self.revision,
                            sha256=digest, captured_pixel_dimensions=[40, 40])
            (self.raw / f"{state}.metadata.json").write_text(json.dumps(metadata))
            self.approvals[state] = dict(sha256=digest, human_reviewed=True, privacy_reviewed=True)
        self.save_reviews()
        (self.root / "README.md").write_text("\n".join(f"![{s}]({FOLDER}/{s}.png)" for s in STATES))

    def save_reviews(self):
        self.reviews.write_text(json.dumps(self.approvals))

    def test_import_passes_existing_gate(self):
        prepare(self.root, self.raw, self.reviews)
        tracked = {f"{FOLDER}/manifest.json", *(f"{FOLDER}/{s}.png" for s in STATES)}
        verify(self.root, revision=self.revision,
               desktop_tree=git(self.root, "rev-parse", "HEAD:apps/desktop"),
               branding_tree=git(self.root, "rev-parse", "HEAD:branding"),
               version="1.0.18", tracked=tracked)
        with self.assertRaisesRegex(ValueError, "already exists"):
            prepare(self.root, self.raw, self.reviews)

    def test_unreviewed_capture_leaves_no_current_directory(self):
        self.approvals["update-center"]["privacy_reviewed"] = False
        self.save_reviews()
        with self.assertRaisesRegex(ValueError, "human/privacy approval"):
            prepare(self.root, self.raw, self.reviews)
        self.assertFalse((self.root / FOLDER).exists())

    def test_review_digest_mismatch(self):
        self.approvals["home"]["sha256"] = "0" * 64
        self.save_reviews()
        with self.assertRaisesRegex(ValueError, "human/privacy approval"):
            prepare(self.root, self.raw, self.reviews)
        self.assertFalse((self.root / FOLDER).exists())

    def test_missing_capture(self):
        (self.raw / "home.metadata.json").unlink()
        with self.assertRaisesRegex(ValueError, "exactly one"):
            prepare(self.root, self.raw, self.reviews)
        self.assertFalse((self.root / FOLDER).exists())

    def test_browser_capture_rejected(self):
        path = self.raw / "home.metadata.json"
        record = json.loads(path.read_text())
        record["is_browser_preview"] = True
        path.write_text(json.dumps(record))
        with self.assertRaisesRegex(ValueError, "Invalid Windows capture"):
            prepare(self.root, self.raw, self.reviews)
        self.assertFalse((self.root / FOLDER).exists())


if __name__ == "__main__":
    unittest.main()
