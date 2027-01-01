#!/bin/sh
# Brings the Ichor in this folder up to date: builds everything first, and only then swaps it in and restarts it.
#   --pull          get the newest release from Git before that
#   --pull --main   get the newest code instead, released or not
# If a step fails, the Ichor you have keeps running as it was.
# The app starts it with ICHOR_UPDATE_WAIT=1: then it restarts Ichor only once no thread is working.
set -eu
cd "$(dirname "$0")/.."
here=$(pwd -P)
OS=$(uname -s 2>/dev/null || echo Linux)
mkdir -p target .ichor
# Gets the Blood that package.blood asks for when it is another one, without a question nobody would see.
export BLOOD_TOOLCHAIN_AUTO=1
log=$here/.ichor/update.log
# How far it is, for the app: see src/updates.blood.
state() { echo "$$ $1" >.ichor/update.state.new && mv .ichor/update.state.new .ichor/update.state; }
trap 'if [ $? = 0 ]; then rm -f "$here/.ichor/update.state"; else cd "$here" && state failed; fi' EXIT

. ./tools/vial.sh

# Moves on to the newest release. One who is past it already, as with --main, stays there.
get_release() {
  git fetch --tags origin || return 1
  tag=$(./tools/newest-release.sh) || return 1
  if [ -n "$tag" ]; then git merge --ff-only "$tag^{commit}"; else git pull --ff-only; fi
}

if [ "${1:-}" = --pull ]; then
  case "${2:-}" in
    '') get=get_release ;;
    --main) get='git pull --ff-only' ;;
    *) echo "Unknown option: $2 (try: ichor update --main)" >&2; exit 1 ;;
  esac
  printf '\n  %s●%s %sUpdating Ichor%s\n\n' "$red" "$off" "$bold" "$off"
  state getting
  was=$(git rev-parse HEAD)
  plan Code Server
  # shellcheck disable=SC2086 # a command and its options
  if ! step Code pulled $get; then
    printf '  Nothing was changed.\n\n'
    exit 1
  fi
  now=$(git rev-parse HEAD)
  if [ "$was" != "$now" ]; then
    git log --no-merges --format='%s' "$was..$now" | head -n 8 | while read -r subject; do printf '      %s%s%s\n' "$dim" "$subject" "$off"; done
  fi
  # The rest is the new code's business.
  export ICHOR_UPDATE_PAST=$past ICHOR_UPDATE_LEVEL=$level
  exec ./tools/update.sh --pulled
fi

[ "${1:-}" = --pulled ] || printf '\n'
kept() { printf '\n  The update stopped here. The Ichor you have is unchanged.\n\n'; exit 1; }
state building
plan Server
if [ "$OS" = Linux ] && [ -x "$HOME/.local/bin/ichor-app" ]; then plan 'Desktop app'; fi
if [ -x target/ichor-native ]; then plan 'Native app'; fi
step Server built sh -c 'blood pkg fetch && blood build -o target/ichor-next' || kept
if [ "$OS" = Linux ] && [ -x "$HOME/.local/bin/ichor-app" ]; then
  step 'Desktop app' built ./app/install.sh || line "$yellow!$off" 'Desktop app' 'kept as it was'
fi
if [ -x target/ichor-native ]; then
  step 'Native app' built sh -c 'cd native && blood pkg fetch && blood build -o ../target/ichor-native-next && mv ../target/ichor-native-next ../target/ichor-native' || line "$yellow!$off" 'Native app' 'kept as it was'
fi
mkdir -p "$HOME/.local/bin"
install -m 755 tools/ichor "$HOME/.local/bin/ichor"

if [ "${ICHOR_UPDATE_WAIT:-}" = 1 ]; then
  state waiting
  while ./target/ichor status 2>/dev/null | grep -Eq '^ *Threads .* working'; do sleep 2; done
fi
state restarting
ran=0
# By the new program: the old one may not know how.
if ./target/ichor-next stop >"$log" 2>&1; then ran=1; fi
mv target/ichor-next target/ichor
# Earlier versions ran Pi themselves. Git leaves the packages they installed for it.
if [ -d engine/node_modules ] && [ ! -e engine/main.mjs ]; then rm -rf engine; fi
version=$(./target/ichor version)
if [ $ran = 1 ]; then
  step Restart "running" ./target/ichor start || exit 1
  pour
  printf '\n  %s%s is running.%s Reload open windows to see what is new.\n\n' "$bold" "$version" "$off"
else
  pour
  printf '\n  %s%s is ready.%s Open it with: ichor\n\n' "$bold" "$version" "$off"
fi
