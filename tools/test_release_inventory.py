#!/usr/bin/env python3
# Snapvere by Brendigo
"""Regression tests for the unified and historical public release inventories."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from build_web_packages import release_catalog, prepare_published_update, EXTRA
from generate_update_manifest import PACKAGE_NAMES, package_names_for_version, write_manifest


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
        new = (current - {"Snapvere-Setup.msi"}) | {"Snapvere-build-provenance.json"}
        self.assertEqual(len(new), 9)
        for version, inventory in (("1.0.1", legacy), ("1.0.2", names), ("1.0.9", names),
                                   ("1.0.10", current), ("1.0.16", current),
                                   ("1.0.17", new), ("1.1.0", new)):
            self.assertEqual(release_catalog(fixture(version, inventory))["packages"], [])
        for version, inventory in (("1.0.1", names), ("1.0.2", legacy),
                                   ("1.0.2", names - {"SHA256SUMS.txt"}),
                                   ("1.0.10", names), ("1.0.9", current),
                                   ("1.0.17", current), ("1.0.16", new),
                                   ("1.0.17", new - {"Snapvere-build-provenance.json"})):
            with self.assertRaises(ValueError):
                release_catalog(fixture(version, inventory))

    def test_manual_release_without_keys_keeps_installed_feed_empty(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            version = "1.0.10"
            names = package_names_for_version(version)
            for name in names:
                (root / name).write_bytes(b"MZ" + b"x" * 1000000)
            manifest = root / "Snapvere-update-stable.json"
            write_manifest(version, manifest, root)
            release = fixture(version, set(names) | EXTRA)
            for asset in release["assets"]:
                source = root / asset["name"]
                if source.is_file():
                    asset["size"] = source.stat().st_size
                    asset["digest"] = "sha256:" + hashlib.sha256(source.read_bytes()).hexdigest()
            fallback = root / "fallback.json"
            fallback.write_text(json.dumps(release_catalog(release)), encoding="utf-8")
            prepare_published_update(release, root, fallback, root / "update")
            self.assertEqual(json.loads((root / "update/stable.json").read_bytes())["packages"], [])
            self.assertFalse((root / "update/patches").exists())
            self.assertNotIn("installer_catalog", json.loads(manifest.read_bytes()))
            # A tampered manifest is not silently downgraded to informational.
            original = manifest.read_bytes()
            manifest.write_bytes(original + b" ")
            with self.assertRaises(ValueError):
                prepare_published_update(release, root, fallback, root / "bad")
            # A present but malformed signed catalog must also fail closed.
            data = json.loads(original)
            data["installer_catalog"] = None
            raw = json.dumps(data).encode()
            manifest.write_bytes(raw)
            asset = next(a for a in release["assets"] if a["name"] == manifest.name)
            asset.update(size=len(raw), digest="sha256:" + hashlib.sha256(raw).hexdigest())
            with self.assertRaises(ValueError):
                prepare_published_update(release, root, fallback, root / "malformed")

    def test_unsigned_full_release_assets_for_all_distributions(self):
        from build_web_packages import FULL_FORMATS, stage_full_release_assets
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            version = "1.0.14"
            names = set(package_names_for_version(version)) | EXTRA
            release = dict(fixture(version, names), id=321, target_commitish="a" * 40)
            for entry in release["assets"]:
                if entry["name"] in FULL_FORMATS:
                    data = entry["name"].encode("ascii") * 100000
                    (root / entry["name"]).write_bytes(data)
                    entry.update(size=len(data), digest="sha256:" + hashlib.sha256(data).hexdigest())
            out = root / "update"
            stage_full_release_assets(release, root, out)
            inventory = json.loads((out / "release-assets.json").read_text())
            self.assertEqual(inventory["version"], version)
            self.assertEqual(inventory["release_id"], 321)
            self.assertEqual(inventory["source_sha"], "a" * 40)
            self.assertEqual({p["distribution"] for p in inventory["packages"]}, set(FULL_FORMATS.values()))
            for item in inventory["packages"]:
                self.assertEqual(item["path"], f"/releases/v{version}/{item['name']}")
                self.assertEqual(hashlib.sha256((out / item["path"].lstrip("/")).read_bytes()).hexdigest(), item["sha256"])
            self.assertFalse((out / "stable.json").exists(), "Inventory must not authorize execution")
            (root / "Snapvere-Portable.exe").write_bytes(b"tampered")
            with self.assertRaises(ValueError):
                stage_full_release_assets(release, root, root / "bad")

    def test_new_release_manifest_excludes_msi(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            version = "1.0.17"
            names = package_names_for_version(version)
            self.assertEqual(len(names), 5)
            self.assertNotIn("Snapvere-Setup.msi", names)
            for name in names:
                (root / name).write_bytes(b"x" * 1000000)
            manifest = root / "stable.json"
            write_manifest(version, manifest, root)
            self.assertEqual([p["name"] for p in json.loads(manifest.read_bytes())["packages"]], list(names))
            from build_web_packages import stage_full_release_assets
            release = dict(fixture(version, set(names) | EXTRA | {"Snapvere-build-provenance.json"}),
                           id=321, target_commitish="a" * 40)
            for asset in release["assets"]:
                source = root / asset["name"]
                if source.is_file():
                    asset.update(size=source.stat().st_size,
                                 digest="sha256:" + hashlib.sha256(source.read_bytes()).hexdigest())
            out = root / "update"
            stage_full_release_assets(release, root, out)
            inventory = json.loads((out / "release-assets.json").read_bytes())
            self.assertEqual({p["name"] for p in inventory["packages"]}, set(names))
            self.assertFalse((out / "releases/v1.0.17/Snapvere-Setup.msi").exists())

    def test_build_provenance_verifies_content_not_just_asset_name(self):
        from build_web_packages import verify_build_provenance
        from generate_update_manifest import PROVENANCE_NAME
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            version = "1.0.17"
            names = set(package_names_for_version(version)) | EXTRA | {PROVENANCE_NAME}
            release = dict(fixture(version, names), target_commitish="b" * 40, id=1)
            entry = next(a for a in release["assets"] if a["name"] == PROVENANCE_NAME)
            record = {"schema": 1, "repository": "bren-wp/Snapvere",
                      "source_sha": release["target_commitish"], "version": version,
                      "workflow_run_id": "123", "workflow_run_attempt": "1",
                      "artifacts": [{"name": a["name"], "size": a["size"], "sha256": a["digest"][7:]}
                                    for a in release["assets"]
                                    if a["name"] not in {PROVENANCE_NAME, "SHA256SUMS.txt"}]}
            source = root / PROVENANCE_NAME

            def publish(value):
                raw = json.dumps(value).encode()
                source.write_bytes(raw)
                entry.update(size=len(raw), digest="sha256:" + hashlib.sha256(raw).hexdigest())

            publish(record)
            verify_build_provenance(release, root)
            source.write_bytes(source.read_bytes() + b" ")
            with self.assertRaises(ValueError):
                verify_build_provenance(release, root)
            for changed in (
                dict(record, source_sha="c" * 40),
                dict(record, workflow_run_id="0"),
                dict(record, artifacts=record["artifacts"][:-1]),
                dict(record, artifacts=record["artifacts"] + record["artifacts"][:1]),
                dict(record, artifacts=[dict(record["artifacts"][0], size=1)] + record["artifacts"][1:]),
                dict(record, artifacts=[dict(record["artifacts"][0], sha256="d" * 64)] + record["artifacts"][1:]),
            ):
                publish(changed)
                with self.assertRaises(ValueError):
                    verify_build_provenance(release, root)
            source.unlink()
            with self.assertRaises(ValueError):
                verify_build_provenance(release, root)
            verify_build_provenance(fixture("1.0.16", set(package_names_for_version("1.0.16")) | EXTRA), None)

    def test_exact_published_web_release_identity(self):
        from verify_web_release_identity import verify_identity
        names = set(package_names_for_version("1.0.14")) | EXTRA
        sha = "a" * 40
        release = dict(fixture("1.0.14", names), id=123, target_commitish=sha)
        self.assertEqual(verify_identity(release, "v1.0.14", sha, 123), 123)
        for tag, revision, identity in (("v1.0.15", sha, 123),
                                         ("v1.0.14", "b" * 40, 123),
                                         ("v1.0.14", sha, 124),
                                         ("v1.0.14", "main", 123)):
            with self.assertRaises(ValueError):
                verify_identity(release, tag, revision, identity)
        for changes in ({"draft": True}, {"prerelease": True}, {"id": None}):
            with self.assertRaises(ValueError):
                verify_identity(dict(release, **changes), "v1.0.14", sha)

    def test_production_web_requires_matching_latest_identity_and_assets(self):
        from copy import deepcopy
        from verify_web_release_identity import verify_latest_identity
        names = set(package_names_for_version("1.0.17")) | EXTRA
        names.add("Snapvere-build-provenance.json")
        sha = "a" * 40
        release = dict(fixture("1.0.17", names), id=123, target_commitish=sha)
        self.assertEqual(verify_latest_identity(release, deepcopy(release),
                                                "v1.0.17", sha, 123), 123)
        for changes in ({"id": 124}, {"tag_name": "v1.0.16"},
                        {"target_commitish": "b" * 40}, {"draft": True},
                        {"prerelease": True}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                verify_latest_identity(release, dict(release, **changes), "v1.0.17", sha)
        for field, value in (("size", 2000001), ("digest", "sha256:" + "b" * 64)):
            latest = deepcopy(release)
            latest["assets"][0][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                verify_latest_identity(release, latest, "v1.0.17", sha)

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
