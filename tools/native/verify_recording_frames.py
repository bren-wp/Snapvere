# Snapvere by Brendigo
"""Independent FFmpeg acceptance of bounded native 12-frame H.264 fixtures."""
import json
import subprocess
import sys
from decimal import Decimal
from pathlib import Path

path = Path(sys.argv[1])
fps = int(sys.argv[2]) if len(sys.argv) > 2 else 10
assert fps in (10, 240, 480)
tolerance = Decimal("0.005") if fps == 10 else Decimal("0.0009")
assert path.is_file() and 0 < path.stat().st_size <= 32 * 1024 * 1024
probe = json.loads(subprocess.check_output([
    "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_streams",
    "-show_frames", "-show_entries",
    "stream=codec_name,width,height:frame=best_effort_timestamp_time",
    "-of", "json", str(path),
], timeout=30))
assert len(probe["streams"]) == 1
stream = probe["streams"][0]
assert (stream["codec_name"], stream["width"], stream["height"]) == ("h264", 64, 48)
pts = [Decimal(frame["best_effort_timestamp_time"]) for frame in probe["frames"]]
assert len(pts) == 12, ("decoded frames", len(pts))
assert all(a < b for a, b in zip(pts, pts[1:])), "Non-monotonic presentation timestamps"
for index, value in enumerate(pts):
    assert abs(value - pts[0] - Decimal(index) / fps) <= tolerance, (index, value)
raw = subprocess.check_output([
    "ffmpeg", "-v", "error", "-xerror", "-i", str(path), "-map", "0:v:0",
    "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
], timeout=30)
frame_bytes = 64 * 48 * 3
assert len(raw) == 12 * frame_bytes, ("decoded bytes", len(raw))
# Native fixture deliberately increases the blue component on every input frame.
blue = [raw[i * frame_bytes + (24 * 64 + 32) * 3 + 2] for i in range(12)]
assert all(b - a >= 5 for a, b in zip(blue, blue[1:])), ("frame sequence", blue)
print(f"Native fixture: 12 decoded H.264 frames, 64x48, {fps} FPS relative PTS and increasing blue verified")
