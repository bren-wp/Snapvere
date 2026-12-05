#!/usr/bin/env python3
# Snapvere by Brendigo
import tempfile
import unittest
from pathlib import Path

from audit_semantic_clones import analyze, python_signatures


class CloneAuditTest(unittest.TestCase):
    def test_renamed_python_functions_are_candidates(self):
        template = """def {fn}({arg}):
    result = []
    for index in range(20):
        if {arg}[index] > 4:
            result.append({arg}[index] * 2)
        else:
            result.append({arg}[index] + 8)
    if len(result) > 5:
        return result[:4]
    return result
"""
        first = template.format(fn="process", arg="data")
        second = template.format(fn="convert", arg="items")
        self.assertEqual(list(python_signatures(first)), list(python_signatures(second)))
        self.assertNotEqual(list(python_signatures(first)), list(python_signatures(second.replace("+ 8", "- 8"))))
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            (root / "tools").mkdir()
            paths = [root / "tools" / name for name in ("one.py", "two.py")]
            paths[0].write_text(first)
            paths[1].write_text(second)
            report = analyze(root, paths)
            self.assertEqual(report["candidate_count"], 1)
            self.assertEqual(report["scanned"], {".py": 2})


    def test_same_file_python_functions_are_reported_separately(self):
        template = """def {fn}(data):
    result = []
    for index in range(20):
        if data[index] > 4:
            result.append(data[index] * 2)
        else:
            result.append(data[index] + 8)
    if len(result) > 5:
        return result[:4]
    return result
"""
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            (root / "tools").mkdir()
            path = root / "tools" / "same.py"
            path.write_text(template.format(fn="first") + "\n" + template.format(fn="second"),
                            encoding="utf-8")
            report = analyze(root, [path])
            self.assertEqual(report["candidate_count"], 0)
            self.assertEqual(report["same_file_candidate_count"], 1)
            locations = report["same_file_candidates"][0]["locations"]
            self.assertEqual(len({entry["line"] for entry in locations}), 2)

    def test_cpp_sources_are_in_scope(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            (root / "tools").mkdir()
            paths = [root / "tools" / name for name in ("native.cpp", "native.hpp")]
            for path in paths:
                path.write_text("// fixture\n", encoding="utf-8")
            report = analyze(root, paths)
            self.assertEqual(report["scanned"], {".cpp": 1, ".hpp": 1})


    def test_translation_logic_is_not_excluded_by_filename_prefix(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            lib = root / "apps" / "desktop" / "src" / "lib"
            lib.mkdir(parents=True)
            logic = lib / "i18n.ts"
            future = lib / "i18nFuture.ts"
            catalog = lib / "i18nEditor.ts"
            for path in (logic, future):
                path.write_text("export function lookup() { return 'en'; }\n",
                                encoding="utf-8")
            catalog.write_text("export const EDITOR_KEYS = ['Edit'];\n",
                               encoding="utf-8")
            report = analyze(root, [logic, future, catalog])
            self.assertEqual(report["scanned"], {".ts": 2})


if __name__ == "__main__":
    unittest.main()
