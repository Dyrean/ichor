#!/bin/sh
# Ichor installer (Linux & macOS) — installs the Ichor server, `ichor` CLI, and (on Linux with WebKitGTK 4.1) the desktop app.
#   curl -fsSL https://raw.githubusercontent.com/Dyrean/ichor/main/install.sh | sh
set -eu

OS=$(uname -s 2>/dev/null || echo Linux)
REPO_URL="${ICHOR_REPO:-https://github.com/Dyrean/ichor.git}"
if [ "$OS" = "Darwin" ]; then
  DATA_DIR="${XDG_DATA_HOME:-$HOME/Library/Application Support}"
  CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/Library/Application Support}/dev.ichor.app"
else
  DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}"
  CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/dev.ichor.app"
fi
BIN_DIR="$HOME/.local/bin"

# If run directly inside an existing Ichor checkout, use it; otherwise install to managed folder.
if [ -n "${ICHOR_HOME:-}" ]; then
  HOME_DIR="$ICHOR_HOME"
elif [ -f "./package.blood" ] && [ -f "./tools/ichor" ]; then
  HOME_DIR=$(pwd -P)
else
  HOME_DIR="$DATA_DIR/ichor"
fi

dim=; bold=; red=; green=; yellow=; off=; live=0
if [ -t 1 ] && [ "${TERM:-dumb}" != dumb ]; then
  live=1
  if [ -z "${NO_COLOR:-}" ]; then
    e=$(printf '\033')
    dim="$e[2m" bold="$e[1m" red="$e[38;5;167m" green="$e[32m" yellow="$e[33m" off="$e[0m"
  fi
fi
line() { printf '  %s %-13s %s%s%s\n' "$1" "$2" "$dim" "$3" "$off"; }
stopped() { printf '\n  Ichor was not installed.\n\n'; exit 1; }

need() {
  if ! command -v "$1" >/dev/null 2>&1; then
    printf '  %s✗ %s is missing.%s %s\n' "$red" "$1" "$off" "$2" >&2
    stopped
  fi
}

printf '\n  %s●%s %sInstalling Ichor%s\n\n' "$red" "$off" "$bold" "$off"
need git "Install git first."
need blood "Install the Blood compiler first: https://blood-lang.org"
need clang "Blood needs it to build. Debian, Ubuntu: sudo apt install clang lld. Arch: sudo pacman -S clang lld. Fedora: sudo dnf install clang lld. macOS: xcode-select --install"

# The newest release, or nothing when there is none.
newest() { [ ! -x "$HOME_DIR/tools/newest-release.sh" ] || "$HOME_DIR/tools/newest-release.sh"; }
# Gets the Blood that Ichor asks for when it is another one.
export BLOOD_TOOLCHAIN_AUTO=1

fresh=0
if [ ! -d "$HOME_DIR" ]; then
  fresh=1
  # The vial comes with the code, so this one step does without it.
  [ $live = 0 ] || printf '  %s●%s %-13s %sgetting it…%s' "$red" "$off" Code "$dim" "$off"
  mkdir -p "$(dirname "$HOME_DIR")"
  said=$(git clone --quiet "$REPO_URL" "$HOME_DIR" 2>&1) || { printf '\n%s\n' "$said" >&2; stopped; }
  # Still on the main branch, but where the newest release is. `ichor update` goes on from there.
  tag=$(newest) || tag=
  [ -z "$tag" ] || git -C "$HOME_DIR" reset --quiet --hard "$tag^{commit}"
  [ $live = 0 ] || printf '\r\033[K'
  line "$green✓$off" Code "in $HOME_DIR"
fi

cd "$HOME_DIR"
here=$(pwd -P)
mkdir -p target .ichor
log=$here/.ichor/install.log
if [ -f tools/vial.sh ]; then
  . ./tools/vial.sh
else
  # An older copy, that could not be brought up to date.
  plan() { :; }
  pour() { :; }
  step() { name=$1; said=$2; shift 2; "$@" || return 1; line "$green✓$off" "$name" "$said"; }
fi

desktop=0
if [ "$OS" = Linux ] && command -v pkg-config >/dev/null 2>&1 && pkg-config --exists webkit2gtk-4.1 2>/dev/null; then desktop=1; fi
get_code() {
  git fetch --tags origin || return 1
  tag=$(newest) || tag=
  if [ -n "$tag" ]; then git merge --ff-only "$tag^{commit}"; else git pull --ff-only; fi
}
old=0
if [ $fresh = 0 ] && [ -d .git ]; then old=1; plan Code; fi
plan Server
[ $desktop = 0 ] || plan 'Desktop app'

if [ $old = 1 ]; then
  was=$(git rev-parse HEAD)
  step Code pulled get_code || line "$yellow!$off" Code 'kept as it was'
fi
step Server built sh -c 'blood pkg fetch && blood build -o target/ichor-next && mv target/ichor-next target/ichor' || stopped
mkdir -p "$BIN_DIR" "$CONFIG_DIR"
install -m 755 tools/ichor "$BIN_DIR/ichor"
printf '%s\n' "$HOME_DIR" > "$CONFIG_DIR/home"
if [ $desktop = 1 ]; then
  step 'Desktop app' built ./app/install.sh || { desktop=0; line "$yellow!$off" 'Desktop app' 'not installed. Ichor works in your browser'; }
elif [ "$OS" = Linux ]; then
  line "$dim·$off" 'Desktop app' 'left out: it needs WebKitGTK 4.1 and libnotify. To add it:'
  if command -v pacman >/dev/null 2>&1; then
    get="sudo pacman -S --needed webkit2gtk-4.1 libnotify"
  elif command -v apt-get >/dev/null 2>&1; then
    get="sudo apt install libwebkit2gtk-4.1-dev libnotify-dev pkg-config"
  elif command -v dnf >/dev/null 2>&1; then
    get="sudo dnf install webkit2gtk4.1-devel libnotify-devel pkgconf-pkg-config"
  elif command -v zypper >/dev/null 2>&1; then
    get="sudo zypper install webkit2gtk3-devel libnotify-devel pkg-config"
  elif command -v apk >/dev/null 2>&1; then
    get="sudo apk add webkit2gtk-4.1-dev libnotify-dev pkgconf"
  elif command -v xbps-install >/dev/null 2>&1; then
    get="sudo xbps-install webkit2gtk41-devel libnotify-devel pkg-config"
  else
    get=
  fi
  [ -z "$get" ] || printf '      %s\n' "$get"
  printf '      "%s/app/install.sh"\n' "$HOME_DIR"
fi
pour

printf '\n  %s%s is ready.%s\n\n' "$bold" "$(./target/ichor version)" "$off"
tell() { printf '    %s%-14s%s %s%s%s\n' "$red" "$1" "$off" "$dim" "$2" "$off"; }
if [ $desktop = 1 ]; then tell ichor "Open the desktop app"; fi
tell "ichor web" "Open it in your browser"
tell "ichor ." "Start a thread in this folder"
tell "ichor update" "Get the newest version"
case ":${PATH:-}:" in
  *":$BIN_DIR:"*) ;;
  *)
    # shellcheck disable=SC2016 # to be typed as it is
    printf '\n  %s!%s Your shell does not look in %s yet. Add this to its settings:\n    export PATH="$HOME/.local/bin:$PATH"\n' "$yellow" "$off" "$BIN_DIR"
    ;;
esac
printf '\n'
