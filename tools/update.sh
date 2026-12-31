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

live=0; dim=; bold=; red=; green=; yellow=; off=
if [ -t 1 ] && [ "${TERM:-dumb}" != dumb ]; then
  live=1
  if [ -z "${NO_COLOR:-}" ]; then
    e=$(printf '\033')
    dim="$e[2m" bold="$e[1m" red="$e[38;5;167m" green="$e[32m" yellow="$e[33m" off="$e[0m"
  fi
fi
# While it works, a vial of blood shows how far it is: every step has the share of it that it took of the time before.
times=$here/.ichor/update.times
wide=0
if [ $live = 1 ] && [ -z "${NO_COLOR:-}" ] && command -v awk >/dev/null 2>&1; then
  size=$(stty size 2>/dev/null </dev/tty || echo "24 80")
  wide=$((${size#* } - 10))
  [ $wide -le 44 ] || wide=44
  [ $wide -ge 16 ] || wide=0
fi
# usual NAME : how many seconds a step took the last time, or a guess.
usual() {
  t=$(sed -n "s/^$1=//p" "$times" 2>/dev/null | tail -n 1)
  case $t in '' | *[!0-9]*) case $1 in Server) t=60 ;; Code | Restart) t=2 ;; *) t=20 ;; esac ;; 0) t=1 ;; esac
  echo "$t"
}
keep_time() { { grep -v "^$1=" "$times" 2>/dev/null || true; echo "$1=$2"; } >"$times.new" && mv "$times.new" "$times"; }
past=${ICHOR_UPDATE_PAST:-0}   # seconds of work that are done
whole=$past                    # and those there are in all
level=${ICHOR_UPDATE_LEVEL:-0} # how full the vial is, of 1000
frame=0
drawn=0
plan() { for s in "$@"; do whole=$((whole + $(usual "$s"))); done; }
wipe() { [ $drawn = 0 ] || printf '\033[3A\r\033[J'; drawn=0; }
# blood SAYING : a line that says what goes on, and under it the vial, in half blocks. It fills all of the glass.
blood() {
  frame=$((frame + 1))
  picture=$(LC_ALL=C awk -v w=$wide -v f=$frame -v level=$level -v off="$off" -v dim="$dim" 'BEGIN {
    t = f / 11
    for (y = 0; y < 4; y++) for (x = 0; x < w; x++) {
      front = level >= 1000 ? w : w * level / 1000 + sin(y * 1.3 + t * 2.6) * 0.9 + sin(y * 2.1 - t * 1.7) * 0.4
      v = (sin(x / 6 - t * 0.9 + sin(y / 1.2 + t * 0.7) * 1.1) + sin(x / 2.6 + y - t * 1.5) * 0.45) * 0.42 + y / 3 * 0.6 - 0.1
      c = v > 0.72 ? 88 : v > 0.36 ? 124 : v > -0.12 ? 160 : 167
      if (y == 0 && sin(x / 4.5 - t * 0.55) + sin(x / 11 + t * 0.3) > 0.85) c = 210
      if (x >= front) c = y == 0 ? 238 : 236
      else if (level < 1000 && x >= front - 1) c = 203
      p[x, y] = c
    }
    for (y = 0; y < 4; y += 2) {
      s = "\033[K  "
      for (x = 0; x < w; x++) s = s "\033[38;5;" p[x, y] ";48;5;" p[x, y + 1] "m\342\226\200"
      print s off (y ? "  " dim int(level / 10) "%" off : "")
    }
  }')
  [ $drawn = 0 ] || printf '\033[3A'
  printf '\r\033[K%s\n%s\n' "$1" "$picture"
  drawn=1
}
# Fills the vial to the brim, lets it flow for a moment and puts it away.
pour() {
  [ $wide -gt 0 ] || return 0
  printf '\033[?25l'
  n=0
  while [ $n -lt 18 ]; do
    level=$((level + (1000 - level + 2) / 3))
    [ $n -lt 7 ] || level=1000
    blood "  $red●$off Done"
    n=$((n + 1))
    sleep 0.05
  done
  wipe
  printf '\033[?25h'
}
child=
cleanup() { [ -z "$child" ] || kill "$child" 2>/dev/null || true; [ $live = 0 ] || { wipe; printf '\r\033[K\033[?25h'; }; }
trap 'cleanup; exit 130' INT TERM

line() { printf '  %s %-13s %s%s%s\n' "$1" "$2" "$dim" "$3" "$off"; }
# What came from Git, in a few words.
pulled() {
  n=$(git rev-list --count "$was..HEAD")
  if [ "$n" = 0 ]; then echo "up to date"; elif [ "$n" = 1 ]; then echo "1 new commit"; else echo "$n new commits"; fi
}
# step NAME DONE COMMAND... : runs a command quietly, over the vial, or with a drop that beats. Shows what it said only if it fails.
step() {
  name=$1; said=$2; shift 2
  began=$(date +%s)
  share=$(usual "$name")
  "$@" >"$log" 2>&1 </dev/null &
  child=$!
  if [ $wide -gt 0 ]; then
    printf '\033[?25l'
    while kill -0 "$child" 2>/dev/null; do
      took=$(($(date +%s) - began))
      # A step that takes longer than the last time creeps towards the end of its share.
      if [ $((took * 10)) -lt $((share * 9)) ]; then part=$((took * 1000))
      else part=$((share * 900 + share * 100 * (took * 10 - share * 9) / (took * 10 + share))); fi
      goal=$(((past * 1000 + part) / (whole > past + share ? whole : past + share)))
      [ $goal -le $level ] || level=$((level + (goal - level + 7) / 8))
      blood "$(printf '  %s●%s %-13s %s%ss%s' "$red" "$off" "$name" "$dim" "$took" "$off")"
      sleep 0.06
    done
    wipe
    printf '\033[?25h'
  elif [ $live = 1 ]; then
    printf '\033[?25l'
    while kill -0 "$child" 2>/dev/null; do
      for f in '●' '•' '·' '•'; do
        printf '\r\033[K  %s%s%s %-13s %s%ss%s' "$red" "$f" "$off" "$name" "$dim" $(($(date +%s) - began)) "$off"
        sleep 0.12
        kill -0 "$child" 2>/dev/null || break
      done
    done
    printf '\r\033[K\033[?25h'
  fi
  code=0; wait "$child" || code=$?
  child=
  took=$(($(date +%s) - began))
  past=$((past + share))
  if [ $code != 0 ]; then
    printf '  %s✗ %s%s\n\n' "$red" "$name" "$off"
    tail -n 25 "$log" | sed 's/^/    /'
    printf '\n  %sEverything it said is in %s%s\n' "$dim" "$log" "$off"
    return $code
  fi
  keep_time "$name" "$took" 2>/dev/null || true
  [ "$said" != pulled ] || said=$(pulled)
  [ "$took" -lt 2 ] || said="$said in ${took}s"
  line "$green✓$off" "$name" "$said"
}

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
