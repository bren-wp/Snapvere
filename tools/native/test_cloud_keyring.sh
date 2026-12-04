#!/usr/bin/env bash
# Snapvere by Brendigo — no real user keyring or credentials.
set -euo pipefail
root="$(mktemp -d)"
trap 'rm -rf "$root"' EXIT
export CARGO_HOME="${CARGO_HOME:-$HOME/.cargo}"
export RUSTUP_HOME="${RUSTUP_HOME:-$HOME/.rustup}"
export HOME="$root/home" XDG_DATA_HOME="$root/data" XDG_CONFIG_HOME="$root/config"
export XDG_RUNTIME_DIR="$root/runtime"
mkdir -p "$HOME" "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR"
unset GNOME_KEYRING_CONTROL DBUS_SESSION_BUS_ADDRESS
dbus-run-session -- bash -euo pipefail -c '
  printf %s "isolated-snapvere-keyring-test" |
    gnome-keyring-daemon --daemonize --replace --unlock --components=secrets >/dev/null
  test_name=credential_vault::tests::linux_secret_service_round_trip_and_exact_record_removal
  output=$(cargo test --locked --lib "$test_name" -- --ignored --exact --nocapture)
  printf "%s\n" "$output"
  # A renamed or filtered-out ignored test must not make this gate green.
  grep -Fq "test $test_name ... ok" <<< "$output"
  grep -Fq "test result: ok. 1 passed; 0 failed;" <<< "$output"
'
