#!/usr/bin/env python3
# Snapvere by Brendigo
from pathlib import Path
import tempfile
import unittest

from audit_duplicate_sources import analyze


class DuplicateSourceTest(unittest.TestCase):
    def test_complete_candidates_and_overlap_clusters(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            lines = [f"const distinct_{i} = 'a sufficiently long unique value {i}';" for i in range(60)]
            paths = [root / f"source{i}.ts" for i in range(7)]
            for i, path in enumerate(paths):
                path.write_text(f"// source {i}\n" + "\n".join(lines), encoding="utf-8")
            report = analyze(root, paths, set())
            self.assertEqual(report["candidate_count"], 49)
            self.assertTrue(all(len(item["locations"]) == 7 for item in report["candidates"]))
            self.assertEqual(report["cluster_count"], 1)
            cluster = report["clusters"][0]
            self.assertEqual(len(cluster["window_sha256"]), 49)
            self.assertEqual(cluster["classification"], "UNREVIEWED")
            self.assertTrue(all(loc["line"] == 2 and loc["end_line"] == 61 for loc in cluster["locations"]))
            self.assertEqual(report["identical_file_groups"], [])

    def test_exact_duplicates_and_verified_mirror(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            paths = [root / name for name in ("a.ts", "b.ts", "mirror.ts")]
            for path in paths:
                path.write_text("const a = 1;\n", encoding="utf-8")
            report = analyze(root, paths, {"mirror.ts"})
            self.assertEqual(report["maintained_files"], 2)
            self.assertEqual(report["identical_file_groups"], [["a.ts", "b.ts"]])
            self.assertEqual(report["verified_mirrors"], ["mirror.ts"])
            self.assertEqual(report["candidate_count"], 0)

    def test_changed_occurrence_set_splits_clusters(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            lines = [f"const item_{i} = 'unique normalized source value {i}';" for i in range(40)]
            paths = [root / name for name in ("a.ts", "b.ts", "c.ts")]
            for path in paths[:2]:
                path.write_text("\n".join(lines), encoding="utf-8")
            paths[2].write_text("\n".join(lines[:20]), encoding="utf-8")
            report = analyze(root, paths, set())
            self.assertEqual(report["candidate_count"], 29)
            self.assertEqual(report["cluster_count"], 2)
            self.assertEqual([len(c["window_sha256"]) for c in report["clusters"]], [9, 20])
            self.assertEqual([len(c["locations"]) for c in report["clusters"]], [3, 2])


if __name__ == "__main__":
    unittest.main()
