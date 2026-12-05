#!/usr/bin/env python3
# Snapvere by Brendigo
"""Generate and independently decode a sparse MP4 with samples beyond 4 GiB."""
import argparse
import json
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile


PADDING = (1 << 32) + 4096


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    output = args.output.resolve()
    with tempfile.TemporaryDirectory() as work:
        source = Path(work) / "source.mp4"
        subprocess.run([
            "ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
            "testsrc2=size=128x96:rate=30", "-t", "2", "-c:v", "libx264",
            "-pix_fmt", "yuv420p", "-movflags",
            "+frag_keyframe+empty_moov+default_base_moof+skip_trailer", str(source),
        ], check=True, timeout=60)
        with source.open("rb") as original, output.open("xb") as target:
            header = original.read(8)
            length, kind = struct.unpack(">I4s", header)
            if kind != b"ftyp" or not 8 <= length <= 4096:
                raise ValueError("Unexpected MP4 header")
            target.write(header)
            target.write(original.read(length - 8))
            target.write(struct.pack(">I4sQ", 1, b"free", PADDING))
            target.seek(length + PADDING)
            shutil.copyfileobj(original, target, 1024 * 1024)
        size = output.stat().st_size
        if size <= 1 << 32:
            raise ValueError("Fixture must exceed 4 GiB")
        probe = json.loads(subprocess.check_output([
            "ffprobe", "-v", "error", "-count_frames", "-select_streams", "v:0",
            "-show_entries", "stream=codec_name,width,height,nb_read_frames,duration",
            "-of", "json", str(output),
        ], timeout=60))
        streams = probe["streams"]
        if len(streams) != 1:
            raise ValueError("Unexpected video stream count")
        stream = streams[0]
        if (stream["codec_name"], stream["width"], stream["height"],
                int(stream["nb_read_frames"])) != ("h264", 128, 96, 60):
            raise ValueError("Unexpected decoded fixture")
        subprocess.run([
            "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", str(output),
            "-map", "0:v:0", "-f", "null", "-",
        ], check=True, timeout=60)
        print(json.dumps({
            "logical_bytes": size, "media_offset": length + PADDING,
            "allocated_bytes": getattr(output.stat(), "st_blocks", 0) * 512,
            "decoded_video": stream, "complete_decode": True,
            "scope": "Sparse padded two-second MP4; not a long recording or physical capture",
        }, indent=2))


if __name__ == "__main__":
    main()
