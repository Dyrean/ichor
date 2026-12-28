#!/bin/sh
# After new code came into this folder: builds it, ends the running Bloodroam of this folder, and renews the app if you
# have it. Work that was going on continues when Bloodroam starts again.
set -eu
cd "$(dirname "$0")/.."
here=$(pwd -P)
[ -d engine/node_modules ] || npm ci --prefix engine --ignore-scripts
mkdir -p target
blood pkg fetch
blood build -o target/bloodroam-next
[ -x "$HOME/.local/bin/bloodroam-app" ] && ./app/install.sh >/dev/null
# Only the server that runs from exactly this folder.
for proc in /proc/[0-9]*; do
  exe=$(readlink "$proc/exe" 2>/dev/null) || continue
  [ "${exe% (deleted)}" = "$here/target/bloodroam" ] || continue
  pid=${proc#/proc/}
  tr '\0' ' ' < "$proc/cmdline" | grep -q ' serve' || continue
  echo "Stopping the running Bloodroam ($pid)."
  kill "$pid"
  while [ -d "$proc" ]; do sleep 0.2; done
done
mv target/bloodroam-next target/bloodroam
echo "$(./target/bloodroam version) is ready. Close Bloodroam's window if it is open, and start it again."
