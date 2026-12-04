# Snapvere by Brendigo
"""Verify every successfully produced high-rate native encoder probe.
A rejected/failed native encode is reported as unavailable, never accepted.
"""
import json
import subprocess
import sys
from pathlib import Path

directory = Path(sys.argv[1])
rows = (directory / "outcomes.csv").read_text(encoding="utf-8").splitlines()
assert len(rows) == 2
outcomes = {}
for row in rows:
    rate, outcome = row.split(",")
    assert rate in ("240", "480") and rate not in outcomes
    assert outcome in ("encoded", "unavailable")
    outcomes[rate] = outcome
assert set(outcomes) == {"240", "480"}
report = []
for rate, outcome in outcomes.items():
    media = directory / f"native-{rate}.mp4"
    if outcome == "encoded":
        subprocess.run(
            [sys.executable, str(Path(__file__).with_name("verify_recording_frames.py")),
             str(media), rate], check=True, timeout=70,
        )
        result = "independently-decoded"
    else:
        assert not media.exists()
        result = "unavailable-not-accepted"
    report.append({"target_fps": int(rate), "result": result,
                   "physical_capture_verified": False})
(directory / "acceptance.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
print(json.dumps(report, indent=2))
