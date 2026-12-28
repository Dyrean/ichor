#!/bin/sh
# After new code came into this folder: builds it, ends the running Ichor of this folder, and renews the desktop app on
# Linux if you have it. Work that was going on continues when Ichor starts again.
set -eu
cd "$(dirname "$0")/.."
here=$(pwd -P)
OS=$(uname -s 2>/dev/null || echo Linux)
[ -d engine/node_modules ] || npm ci --prefix engine --ignore-scripts
mkdir -p target
blood pkg fetch
blood build -o target/ichor-next
if [ "$OS" = "Linux" ] && { [ -x "$HOME/.local/bin/ichor-app" ] || [ -x "$HOME/.local/bin/bloodroam-app" ]; }; then
  ./app/install.sh >/dev/null
fi
# Stop the server running from this folder (PID file works on both Linux and macOS; /proc catches earlier runs on Linux).
if [ -f .bloodroam/server.pid ]; then
  pid=$(cat .bloodroam/server.pid 2>/dev/null || true)
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    echo "Stopping the running Ichor ($pid)."
    kill "$pid" 2>/dev/null || true
    i=0
    while kill -0 "$pid" 2>/dev/null && [ "$i" -lt 40 ]; do sleep 0.15; i=$((i + 1)); done
  fi
  rm -f .bloodroam/server.pid
fi
if [ -d /proc ]; then
  for proc in /proc/[0-9]*; do
    exe=$(readlink "$proc/exe" 2>/dev/null) || continue
    clean=${exe% (deleted)}
    if [ "$clean" != "$here/target/ichor" ] && [ "$clean" != "$here/target/bloodroam" ]; then
      continue
    fi
    pid=${proc#/proc/}
    tr '\0' ' ' < "$proc/cmdline" | grep -q ' serve' || continue
    echo "Stopping the running Ichor ($pid)."
    kill "$pid"
    while [ -d "$proc" ]; do sleep 0.2; done
  done
elif command -v pkill >/dev/null 2>&1; then
  pkill -f "$here/target/ichor serve" 2>/dev/null || true
fi
mv target/ichor-next target/ichor
rm -f target/bloodroam
echo "$(./target/ichor version) is ready. Close Ichor's window if it is open, and start it again."
