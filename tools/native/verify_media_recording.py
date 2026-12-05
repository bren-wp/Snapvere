#!/usr/bin/env python3
# Snapvere by Brendigo
"""Independent local MP4 acceptance; no uploads, no modification of source media."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import time
from decimal import Decimal


def verify(path, width, height, min_seconds, require_audio, timeout):
    if not path.is_file() or path.stat().st_size == 0:
        raise ValueError("Missing or empty recording")
    before = path.stat()
    started = time.monotonic()
    probe = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-count_frames", "-show_entries",
        "stream=codec_type,codec_name,width,height,start_time,duration,nb_read_frames:format=duration",
        "-of", "json", str(path.resolve()),
    ], timeout=timeout))
    videos = [s for s in probe["streams"] if s["codec_type"] == "video"]
    audio = [s for s in probe["streams"] if s["codec_type"] == "audio"]
    if len(videos) != 1 or (require_audio and not audio):
        raise ValueError("Unexpected video/audio stream inventory")
    video = videos[0]
    if (video["width"], video["height"]) != (width, height):
        raise ValueError("Unexpected decoded video dimensions")
    duration = Decimal(probe["format"]["duration"])
    video_duration = Decimal(video["duration"])
    frames = int(video["nb_read_frames"])
    if not duration.is_finite() or not video_duration.is_finite():
        raise ValueError("Invalid duration")
    if duration < min_seconds or video_duration < min_seconds or frames <= 0:
        raise ValueError("Recording duration or frame count is insufficient")
    subprocess.run([
        "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", str(path.resolve()),
        "-map", "0:v", "-map", "0:a?", "-f", "null", "-",
    ], check=True, timeout=timeout)
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    after = path.stat()
    if (before.st_size, before.st_mtime_ns, before.st_ino) != (after.st_size, after.st_mtime_ns, after.st_ino):
        raise ValueError("Recording changed during verification")
    return {
        "bytes": after.st_size, "sha256": digest.hexdigest(),
        "codec": video["codec_name"], "width": width, "height": height,
        "container_seconds": str(duration), "video_seconds": str(video_duration),
        "decoded_frames": frames, "decoded_frames_per_video_second": str(Decimal(frames) / video_duration),
        "audio_streams": audio, "decode_complete": True,
        "verification_seconds": round(time.monotonic() - started, 3),
        "scope": "Independent file decode only; not source FPS, dropped-frame, hardware or A/V sync proof",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", type=Path)
    parser.add_argument("--width", type=int, required=True)
    parser.add_argument("--height", type=int, required=True)
    parser.add_argument("--min-seconds", type=Decimal, required=True)
    parser.add_argument("--require-audio", action="store_true")
    parser.add_argument("--timeout", type=int, default=3600, help="Seconds per decoder subprocess, not a recording limit")
    args = parser.parse_args()
    if min(args.width, args.height, args.timeout) <= 0 or not args.min_seconds.is_finite() or args.min_seconds <= 0:
        parser.error("Expected dimensions, duration and timeout must be positive")
    print(json.dumps(verify(args.path, args.width, args.height, args.min_seconds, args.require_audio, args.timeout), indent=2))


if __name__ == "__main__":
    main()
