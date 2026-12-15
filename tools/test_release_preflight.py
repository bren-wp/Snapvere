#!/usr/bin/env python3
# Snapvere by Brendigo
"""Run the actual release preflight Bash step against isolated API fixtures."""
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import textwrap
import unittest

ROOT = Path(__file__).resolve().parents[1]
SHA = "a" * 40
OTHER = "b" * 40
TAG = [{"ref": "refs/tags/v0.2.33"}]


def release(draft=True, target=SHA, preview=True):
    return dict(id=123, tag_name="v0.2.33", draft=draft, target_commitish=target,
                prerelease=preview)


class ReleasePreflightTest(unittest.TestCase):
    def test_artifact_runtime_is_pinned_and_download_digest_is_strict(self):
        workflows = ROOT / ".github/workflows"
        upload = "cf430e030ddbb5b0abf93d22962f4752f3646cd9"
        download = "9000827ccba6bdab643e8b6fd33ac0654aef8333"
        counts = {"upload": 0, "download": 0}
        strict_downloads = 0
        for path in sorted(workflows.glob("*.yml")):
            content = path.read_text(encoding="utf-8")
            for kind, ref in re.findall(
                r"actions/(upload|download)-artifact@([^\s#]+)", content
            ):
                with self.subTest(path=path.name, kind=kind):
                    self.assertEqual(ref, upload if kind == "upload" else download)
                    counts[kind] += 1
            for block in re.findall(
                r"(?m)^        uses: actions/download-artifact@[^\n]+\n"
                r"        with:\n((?:          [^\n]*\n)+)",
                content,
            ):
                self.assertEqual(
                    re.findall(r"(?m)^          digest-mismatch: (.+)$", block),
                    ["error"],
                )
                strict_downloads += 1
        self.assertGreaterEqual(counts["upload"], 18)
        self.assertEqual(counts["download"], 2)
        self.assertEqual(strict_downloads, counts["download"])
        release = (workflows / "release.yml").read_text(encoding="utf-8")
        quality = (workflows / "quality.yml").read_text(encoding="utf-8")
        self.assertIn("digest-mismatch: error", release)
        self.assertIn("needs: artifact-transport-upload", quality)
        self.assertIn("digest-mismatch: error", quality)

    def test_marketing_evidence_is_not_a_release_prerequisite(self):
        release_workflow = (ROOT / ".github/workflows/release.yml").read_text()
        quality = (ROOT / ".github/workflows/quality.yml").read_text()
        self.assertNotIn("verify_marketing_screenshots.py", release_workflow)
        self.assertNotIn("marketing-release-readiness:", quality)
        self.assertNotIn("python tools/verify_marketing_screenshots.py", quality)
        self.assertIn("python tools/test_marketing_screenshots.py", quality)
        self.assertIn("quality.yml screenshots.yml native-update-auth.yml native-updater-packages.yml web-packages.yml",
                      release_workflow)
        self.assertIn("python tools/build_owner_web.py", release_workflow)
        self.assertIn("python tools/signed_installer_catalog.py --check-config", release_workflow)

    def test_publication_requires_latest_discovery(self):
        # Static contract regression; the Windows release job executes PowerShell.
        workflow = (ROOT / ".github/workflows/release.yml").read_text()
        publish = workflow.index("-F draft=false -F prerelease=false -f make_latest=true")
        check = workflow.index('gh api "repos/$repo/releases/latest"', publish)
        guard = workflow.index("if (-not $latestVerified)", check)
        success = workflow.index("Published verified Snapvere stable-channel packages", guard)
        self.assertLess(publish, check)
        self.assertLess(check, guard)
        self.assertLess(guard, success)
        self.assertIn("$latest.id -eq $releaseId", workflow[check:guard])
        self.assertIn("$latest.tag_name -eq $tag", workflow[check:guard])
        self.assertIn("throw", workflow[guard:success])

    def test_release_decisions(self):
        workflow = (ROOT / ".github/workflows/release.yml").read_text()
        match = re.search(r"        id: plan\n[\s\S]*?        run: \|\n((?:          [^\n]*\n)+)", workflow)
        self.assertIsNotNone(match, "Release preflight step missing")
        script = textwrap.dedent(match.group(1))
        subprocess.run(["bash", "-n"], input=script, text=True, check=True)
        cases = [
            ("new release", [], [], SHA, SHA, "build=true"),
            ("published preview", [[release(False, OTHER)]], TAG, SHA, OTHER, "build=false"),
            ("same SHA draft", [[release()]], [], SHA, SHA, "build=true"),
            ("tagged draft", [[release()]], TAG, SHA, SHA, "build=true"),
            ("wrong draft target", [[release(target=OTHER)]], [], SHA, OTHER, None),
            ("orphan tag", [], TAG, SHA, SHA, None),
            ("wrong tagged draft", [[release()]], TAG, SHA, OTHER, None),
            ("duplicate releases", [[release()], [release()]], [], SHA, SHA, None),
            ("published stable", [[release(False, SHA, False)]], TAG, SHA, SHA, "build=false"),
            ("stale latest tag", [[release(False, SHA, False)]], TAG, SHA, SHA, None),
            ("wrong latest identity", [[release(False, SHA, False)]], TAG, SHA, SHA, None),
            ("latest is draft", [[release(False, SHA, False)]], TAG, SHA, SHA, None),
            ("latest is prerelease", [[release(False, SHA, False)]], TAG, SHA, SHA, None),
            ("latest lookup failed", [[release(False, SHA, False)]], TAG, SHA, SHA, None),
            ("incorrect draft label", [[release(True, SHA, False)]], [], SHA, SHA, None),
            ("stale main", [], [], OTHER, SHA, "build=false"),
            ("published tag mismatch", [[release(False, OTHER)]], TAG, SHA, SHA, None),
            ("prefix tag", [], [{"ref": "refs/tags/v0.2.330"}], SHA, SHA, "build=true"),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            bin_dir = root / "bin"
            bin_dir.mkdir()
            app = root / "apps/desktop"
            (app / "src-tauri").mkdir(parents=True)
            for path in (app / "package.json", app / "src-tauri/tauri.conf.json"):
                path.write_text('{"version":"0.2.33"}')
            mocks = {
                "git": '#!/bin/sh\nprintf "%s\\n" "$GITHUB_SHA"\n',
                "gh": '''#!/bin/sh
case "$*" in
 *git/ref/heads/main*) echo "$MOCK_MAIN";;
 *releases?per_page=100*) echo "$MOCK_RELEASES";;
 *releases/latest*) [ "$MOCK_LATEST" != FAIL ] || exit 89; echo "$MOCK_LATEST";;
 *git/matching-refs/tags/*) echo "$MOCK_REFS";;
 *commits/v0.2.33*) echo "$MOCK_TAG_SHA";;
 *) exit 88;;
esac
''',
            }
            for name, body in mocks.items():
                path = bin_dir / name
                path.write_text(body)
                path.chmod(0o755)
            out = root / "output"
            for name, releases, refs, main, tag_sha, expected in cases:
                with self.subTest(name=name):
                    out.write_text("")
                    latest = release(False, SHA, False)
                    latest.update({
                        "stale latest tag": {"tag_name": "v0.2.32"},
                        "wrong latest identity": {"id": 124},
                        "latest is draft": {"draft": True},
                        "latest is prerelease": {"prerelease": True},
                    }.get(name, {}))
                    env = dict(os.environ, PATH=str(bin_dir) + os.pathsep + os.environ["PATH"],
                               MOCK_LATEST="FAIL" if name == "latest lookup failed" else json.dumps(latest),
                               GITHUB_REF="refs/heads/main", GITHUB_SHA=SHA,
                               GITHUB_REPOSITORY="bren-wp/Snapvere", GITHUB_OUTPUT=str(out),
                               MOCK_MAIN=main, MOCK_RELEASES=json.dumps(releases),
                               MOCK_REFS=json.dumps(refs), MOCK_TAG_SHA=tag_sha)
                    result = subprocess.run(["bash"], input=script, cwd=root, env=env,
                                            text=True, capture_output=True)
                    if expected is None:
                        self.assertNotEqual(result.returncode, 0, result.stdout)
                        self.assertEqual(out.read_text(), "")
                    else:
                        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
                        self.assertEqual(out.read_text().strip(), expected)


if __name__ == "__main__":
    unittest.main()
