#!/usr/bin/env bash
# Snapvere by Brendigo — isolated real native single-instance lifecycle test.
set -euo pipefail
binary="$(realpath "$1")"
state="$(mktemp -d)"
primary=""
cleanup() {
  local status=$?
  trap - EXIT
  if [[ "$status" != 0 ]]; then
    for log in "$state"/*.log; do
      if [[ -f "$log" ]]; then printf '\n--- %s ---\n' "$log" >&2; cat "$log" >&2; fi
    done
  fi
  if [[ -n "$primary" ]]; then kill "$primary" 2>/dev/null || true; wait "$primary" 2>/dev/null || true; fi
  rm -rf "$state"
  exit "$status"
}
trap cleanup EXIT
export XDG_DATA_HOME="$state/data" XDG_CONFIG_HOME="$state/config" XDG_CACHE_HOME="$state/cache"
export GDK_BACKEND=x11 XDG_SESSION_TYPE=x11 WEBKIT_DISABLE_DMABUF_RENDERER=1 RUST_BACKTRACE=1
unset WAYLAND_DISPLAY
mkdir -p "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME"
bus_owner() {
  dbus-send --session --print-reply --dest=org.freedesktop.DBus /org/freedesktop/DBus org.freedesktop.DBus.GetNameOwner string:com.brendigo.snapvere.SingleInstance | sed -n 's/^[[:space:]]*string "\([^"]*\)"$/\1/p'
}
wait_for_log() {
  local message="$1"
  for attempt in $(seq 1 60); do
    kill -0 "$primary" 2>/dev/null || return 1
    if grep -Fq "$message" "$state/primary.log"; then return 0; fi
    sleep 1
  done
  echo "Timed out waiting for $message" >&2
  return 1
}
"$binary" --snapvere-startup-hidden >"$state/primary.log" 2>&1 &
primary=$!
wait_for_log 'Native event loop ready'
wait_for_log 'Recording overlay input shapes initialized'
owner="$(bus_owner)"
test -n "$owner"
timeout 30 "$binary" --snapvere-startup-hidden >"$state/background.log" 2>&1
wait_for_log 'Single-instance background launch ignored'
if grep -Fq 'Single-instance activation completed' "$state/primary.log"; then
  echo 'Background launch activated the main window' >&2
  exit 1
fi
test "$(bus_owner)" = "$owner"
timeout 30 "$binary" >"$state/foreground.log" 2>&1
wait_for_log 'Single-instance activation completed'
kill -0 "$primary"
test "$(bus_owner)" = "$owner"
if grep -Eq 'FATALNO:|failed to initialize plugin|PANIC \[' "$state/background.log" "$state/foreground.log" "$state/primary.log"; then
  echo 'Native startup or callback failure' >&2
  exit 1
fi
echo "Real secondary processes forwarded successfully; primary survived both launch paths and completed foreground activation"
