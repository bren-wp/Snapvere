#!/usr/bin/env python3
# Snapvere by Brendigo
"""Regression tests for revision-bound inventory evidence."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


class InventoryTest(unittest.TestCase):
    def test_inventory_rejects_staged_tree_different_from_head(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            (root / "tools").mkdir()
            script = root / "tools" / "audit_repository_inventory.py"
            shutil.copyfile(Path(__file__).with_name(script.name), script)
            source = root / "example.txt"
            source.write_text("original\n", encoding="utf-8")

            def git(*args):
                return subprocess.check_output(["git", *args], cwd=root, stderr=subprocess.STDOUT)

            git("init")
            git("add", ".")
            git("-c", "user.name=Inventory Test", "-c", "user.email=inventory@example.invalid",
                "commit", "-m", "baseline")
            out = root / "inventory.json"
            command = [sys.executable, str(script), "--out", str(out)]
            subprocess.run(command, cwd=root, check=True, capture_output=True)
            self.assertEqual(json.loads(out.read_text(encoding="utf-8"))["revision"],
                             git("rev-parse", "HEAD").decode().strip())
            out.unlink()
            source.write_text("changed\n", encoding="utf-8")
            git("add", "example.txt")
            failed = subprocess.run(command, cwd=root, capture_output=True, text=True)
            self.assertNotEqual(failed.returncode, 0)
            self.assertIn("Staged tree differs", failed.stderr)
            self.assertFalse(out.exists())


if __name__ == "__main__":
    unittest.main()
