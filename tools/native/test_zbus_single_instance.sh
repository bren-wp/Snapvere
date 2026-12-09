#!/usr/bin/env bash
# Snapvere by Brendigo — isolated real native single-instance lifecycle test.
set -euo pipefail
binary="$(realpath "$1")"
state="$(mktemp -d)"
primary=""
cleanup() {
  if [[ -n "$primary" ]]; then kill "$primary" 2>/dev/null || true; wait "$primary" 2>/dev/null || true; fi
  rm -rf "$state"
}
trap cleanup EXIT
export XDG_DATA_HOME="$state/data" XDG_CONFIG_HOME="$state/config" XDG_CACHE_HOME="$state/cache"
export GDK_BACKEND=x11 XDG_SESSION_TYPE=x11 WEBKIT_DISABLE_DMABUF_RENDERER=1
unset WAYLAND_DISPLAY
mkdir -p "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME"
"$binary" --snapvere-startup-hidden >"$state/primary.log" 2>&1 &
primary=$!
ready=0
for attempt in $(seq 1 60); do
  if ! kill -0 "$primary" 2>/dev/null; then cat "$state/primary.log"; exit 1; fi
  if dbus-send --session --print-reply --dest=org.freedesktop.DBus /org/freedesktop/DBus org.freedesktop.DBus.NameHasOwner string:com.brendigo.snapvere.SingleInstance | grep -q 'boolean true' && grep -q 'hotkeyi' "$state/primary.log"; then ready=1; break; fi
  sleep 1
done
if [[ "$ready" != 1 ]]; then cat "$state/primary.log"; exit 1; fi
timeout 30 "$binary" --snapvere-startup-hidden
kill -0 "$primary"
timeout 30 "$binary"
kill -0 "$primary"
echo "Real secondary processes forwarded successfully; primary survived both launch paths"
