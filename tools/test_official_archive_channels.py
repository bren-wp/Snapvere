#!/usr/bin/env python3
# Snapvere by Brendigo
"""Regression coverage for current and legacy release archive separation."""
import hashlib
from pathlib import Path
import tempfile
import unittest
import zipfile

from test_web_packages import verify_official_archive


class OfficialArchiveChannelsTest(unittest.TestCase):
    def make_archive(self, directory, updater, leak=False):
        legacy = {"Snapvere-Portable.exe", "Snapvere-Setup.exe", "Snapvere-Setup.msi"}
        current = legacy | {"Snapvere-Linux-amd64.deb", "Snapvere-Linux-x86_64.AppImage"}
        if updater:
            current.add("Snapvere-Update.exe")
        with zipfile.ZipFile(directory / "snapvere.com-English.zip", "w") as archive:
            checksums = []
            for name in sorted(current):
                payload = name.encode("ascii")
                archive.writestr("files/current/" + name, payload)
                checksums.append(hashlib.sha256(payload).hexdigest() + "  " + name)
            archive.writestr("files/current/SHA256SUMS.txt", "\n".join(checksums))
            page = '<a href="/files/current/SHA256SUMS.txt">Checksums</a>' + "".join(
                '<a href="/files/current/' + name + '" download>Download</a>'
                for name in sorted(current)
            )
            for path in ("download/index.html", "download/tauri/index.html"):
                archive.writestr(path, page)
            if leak:
                legacy.add("Snapvere-Update.exe")
            archive.writestr("download/legacy/index.html", "".join(
                '<a href="/files/' + name + '">Download</a>' for name in sorted(legacy)
            ))
            for name in legacy:
                archive.writestr("files/" + name, b"legacy fixture")

    def test_current_updater_is_not_required_in_legacy(self):
        with tempfile.TemporaryDirectory() as work:
            for updater in (False, True):
                with self.subTest(updater=updater):
                    self.make_archive(Path(work), updater)
                    verify_official_archive(Path(work))

    def test_legacy_updater_leak_is_rejected(self):
        with tempfile.TemporaryDirectory() as work:
            self.make_archive(Path(work), updater=True, leak=True)
            with self.assertRaises(AssertionError):
                verify_official_archive(Path(work))


if __name__ == "__main__":
    unittest.main()
