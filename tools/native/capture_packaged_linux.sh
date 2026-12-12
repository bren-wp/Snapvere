#!/usr/bin/env bash
# Snapvere by Brendigo — real packaged native screenshot candidate, not physical QA.
set -euo pipefail
package="$(realpath "$1")"
out="$2"
test ! -e "$out"
mkdir -p "$out"
out="$(realpath "$out")"
state="$(mktemp -d)"
app_pid=""
wm_pid=""
cleanup() {
  local status=$?
  trap - EXIT
  if [[ "$status" != 0 ]]; then
    for log in "$state/app.log" "$state/wm.log" "$state/data/com.brendigo.snapvere/logs/snapvere.log"; do
      if [[ -f "$log" ]]; then printf '\n--- %s ---\n' "$log" >&2; tail -n 100 "$log" >&2; fi
    done
    xdotool search --all --onlyvisible --pid "$app_pid" --name '^Snapvere
  if [[ -n "$app_pid" ]]; then kill "$app_pid" 2>/dev/null || true; wait "$app_pid" 2>/dev/null || true; fi
  if [[ -n "$wm_pid" ]]; then kill "$wm_pid" 2>/dev/null || true; wait "$wm_pid" 2>/dev/null || true; fi
  rm -rf -- "$state"
  exit "$status"
}
trap cleanup EXIT
export HOME="$state/home" XDG_DATA_HOME="$state/data" XDG_CONFIG_HOME="$state/config" XDG_CACHE_HOME="$state/cache"
export XDG_RUNTIME_DIR="$state/runtime" GDK_BACKEND=x11 XDG_SESSION_TYPE=x11 WEBKIT_DISABLE_DMABUF_RENDERER=1
export LANG=C.UTF-8 LC_ALL=C.UTF-8 LANGUAGE=en
unset WAYLAND_DISPLAY
mkdir -p "$HOME" "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME"
mkdir -m 700 "$XDG_RUNTIME_DIR"
dpkg-deb -x "$package" "$state/package"
binary="$state/package/usr/bin/snapvere"
test -x "$binary"
openbox >"$state/wm.log" 2>&1 &
wm_pid=$!
"$binary" >"$state/app.log" 2>&1 &
app_pid=$!
window=""
# Release binaries write readiness to the bounded local diagnostic file;
# stdout only contains the debug-build message. Use the actual isolated
# app-data path rather than enabling development logging in production.
native_log="$XDG_DATA_HOME/com.brendigo.snapvere/logs/snapvere.log"
for attempt in $(seq 1 60); do
  kill -0 "$app_pid"
  if [[ -f "$native_log" ]] && grep -Fq 'Native event loop ready' "$native_log"; then
    candidates="$(xdotool search --all --onlyvisible --pid "$app_pid" --name '^Snapvere$' 2>/dev/null || true)"
    if [[ "$candidates" =~ ^[0-9]+$ ]]; then window="$candidates"; break; fi
  fi
  sleep 1
done
if [[ -z "$window" ]]; then
  echo "Timed out waiting for packaged native readiness and matching visible window" >&2
  exit 1
fi
# Capture only the actual client window; never the host desktop.
xdotool windowactivate --sync "$window"
xdotool mousemove 0 0
sleep 5
kill -0 "$app_pid"
test "$(xdotool getwindowpid "$window")" = "$app_pid"
import -window "$window" "$out/home.png"
kill -0 "$app_pid"
python - "$package" "$binary" "$out" <<'PY'
import hashlib
import json
import os
import pathlib
import subprocess
import sys
from datetime import datetime, timezone

package, binary, out = map(pathlib.Path, sys.argv[1:])
def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

png = out / "home.png"
# ImageMagick verifies decoding, expected window dimensions, and rejects
# blank frames. This does not certify screen content or branding.
geometry = subprocess.check_output(
    ["identify", "-format", "%w %h %k", str(png)], text=True
).split()
width, height, colors = map(int, geometry)
if not (640 <= width <= 1600 and 480 <= height <= 1000 and colors > 100):
    raise SystemExit("Native capture is blank or has unexpected dimensions")
sha = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
if sha != os.environ.get("GITHUB_SHA", sha):
    raise SystemExit("Capture checkout differs from CI revision")
meta = {
    "source": "native_linux_deb_executable_x11_virtual_display",
    "is_browser_preview": False,
    "physical_device": False,
    "installed_package": False,
    "commit": sha,
    "desktop_tree": subprocess.check_output(["git", "rev-parse", "HEAD:apps/desktop"], text=True).strip(),
    "branding_tree": subprocess.check_output(["git", "rev-parse", "HEAD:branding"], text=True).strip(),
    "version": subprocess.check_output(["dpkg-deb", "-f", str(package), "Version"], text=True).strip(),
    "package_sha256": digest(package),
    "executable_sha256": digest(binary),
    "png": png.name,
    "sha256": digest(png),
    "dimensions": [width, height],
    "requested_locale": "en",
    "state": "home",
    "captured_utc": datetime.now(timezone.utc).isoformat(),
    "manual_marketing_review": False,
    "approved_reference_match": False,
}
(out / "home.metadata.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
print("Native packaged Home screenshot candidate:", meta["sha256"], width, height)
PY
 >&2 || true
  fi
  if [[ -n "$app_pid" ]]; then kill "$app_pid" 2>/dev/null || true; wait "$app_pid" 2>/dev/null || true; fi
  if [[ -n "$wm_pid" ]]; then kill "$wm_pid" 2>/dev/null || true; wait "$wm_pid" 2>/dev/null || true; fi
  rm -rf -- "$state"
  exit "$status"
}
trap cleanup EXIT
export HOME="$state/home" XDG_DATA_HOME="$state/data" XDG_CONFIG_HOME="$state/config" XDG_CACHE_HOME="$state/cache"
export XDG_RUNTIME_DIR="$state/runtime" GDK_BACKEND=x11 XDG_SESSION_TYPE=x11 WEBKIT_DISABLE_DMABUF_RENDERER=1
export LANG=C.UTF-8 LC_ALL=C.UTF-8 LANGUAGE=en
unset WAYLAND_DISPLAY
mkdir -p "$HOME" "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME"
mkdir -m 700 "$XDG_RUNTIME_DIR"
dpkg-deb -x "$package" "$state/package"
binary="$state/package/usr/bin/snapvere"
test -x "$binary"
openbox >"$state/wm.log" 2>&1 &
wm_pid=$!
"$binary" >"$state/app.log" 2>&1 &
app_pid=$!
window=""
for attempt in $(seq 1 60); do
  kill -0 "$app_pid"
  if grep -Fq 'Native event loop ready' "$state/app.log"; then
    candidates="$(xdotool search --all --onlyvisible --pid "$app_pid" --name '^Snapvere$' 2>/dev/null || true)"
    if [[ "$candidates" =~ ^[0-9]+$ ]]; then window="$candidates"; break; fi
  fi
  sleep 1
done
test -n "$window"
# Capture only the actual client window; never the host desktop.
xdotool windowactivate --sync "$window"
xdotool mousemove 0 0
sleep 5
kill -0 "$app_pid"
test "$(xdotool getwindowpid "$window")" = "$app_pid"
import -window "$window" "$out/home.png"
kill -0 "$app_pid"
python - "$package" "$binary" "$out" <<'PY'
import hashlib
import json
import os
import pathlib
import subprocess
import sys
from datetime import datetime, timezone

package, binary, out = map(pathlib.Path, sys.argv[1:])
def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

png = out / "home.png"
# ImageMagick verifies decoding, expected window dimensions, and rejects
# blank frames. This does not certify screen content or branding.
geometry = subprocess.check_output(
    ["identify", "-format", "%w %h %k", str(png)], text=True
).split()
width, height, colors = map(int, geometry)
if not (640 <= width <= 1600 and 480 <= height <= 1000 and colors > 100):
    raise SystemExit("Native capture is blank or has unexpected dimensions")
sha = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
if sha != os.environ.get("GITHUB_SHA", sha):
    raise SystemExit("Capture checkout differs from CI revision")
meta = {
    "source": "native_linux_deb_executable_x11_virtual_display",
    "is_browser_preview": False,
    "physical_device": False,
    "installed_package": False,
    "commit": sha,
    "desktop_tree": subprocess.check_output(["git", "rev-parse", "HEAD:apps/desktop"], text=True).strip(),
    "branding_tree": subprocess.check_output(["git", "rev-parse", "HEAD:branding"], text=True).strip(),
    "version": subprocess.check_output(["dpkg-deb", "-f", str(package), "Version"], text=True).strip(),
    "package_sha256": digest(package),
    "executable_sha256": digest(binary),
    "png": png.name,
    "sha256": digest(png),
    "dimensions": [width, height],
    "requested_locale": "en",
    "state": "home",
    "captured_utc": datetime.now(timezone.utc).isoformat(),
    "manual_marketing_review": False,
    "approved_reference_match": False,
}
(out / "home.metadata.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
print("Native packaged Home screenshot candidate:", meta["sha256"], width, height)
PY
