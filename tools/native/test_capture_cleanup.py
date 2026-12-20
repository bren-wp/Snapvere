#!/usr/bin/env python3
# Snapvere by Brendigo
"""Regression for a native preview child that ignores normal termination."""
from pathlib import Path
import subprocess
import unittest


class CaptureCleanupTests(unittest.TestCase):
    def test_unresponsive_child_is_stopped_and_reaped(self):
        source = (Path(__file__).parent / "capture_packaged_linux.sh").read_text(encoding="utf-8")
        start = source.index("  stop_child() {")
        end = source.index('\n  stop_child "$app_pid"', start)
        function = source[start:end]
        script = function + r"""
bash -c 'trap "" TERM; while :; do sleep 0.1; done' &
pid=$!
sleep 0.2
start=$SECONDS
stop_child "$pid"
if kill -0 "$pid" 2>/dev/null; then exit 1; fi
(( SECONDS - start < 8 ))
"""
        subprocess.run(["bash", "-euo", "pipefail", "-c", script], check=True, timeout=10)


if __name__ == "__main__":
    unittest.main()
