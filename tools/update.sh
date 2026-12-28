#!/bin/sh
# After new code came into this folder: builds it, ends the running Ichor of this folder, and renews the app if you
# have it. Work that was going on continues when Ichor starts again.
set -eu
cd "$(dirname "$0")/.."
here=$(pwd -P)
[ -d engine/node_modules ] || npm ci --prefix engine --ignore-scripts
mkdir -p target
blood pkg fetch
blood build -o target/ichor-next
if [ -x "$HOME/.local/bin/ichor-app" ] || [ -x "$HOME/.local/bin/bloodroam-app" ]; then
  ./app/install.sh >/dev/null
fi
# Only the server that runs from exactly this folder.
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
mv target/ichor-next target/ichor
rm -f target/bloodroam
echo "$(./target/ichor version) is ready. Close Ichor's window if it is open, and start it again."
