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

need() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Missing required tool: $1. $2" >&2
    exit 1
  fi
}

need git "Install git first."
need blood "Install the Blood compiler first: https://blood-lang.org"
need clang "Blood needs it to build. Debian, Ubuntu: sudo apt install clang lld. Arch: sudo pacman -S clang lld. Fedora: sudo dnf install clang lld. macOS: xcode-select --install"

# The newest release, or nothing when there is none.
newest() { [ ! -x "$HOME_DIR/tools/newest-release.sh" ] || "$HOME_DIR/tools/newest-release.sh"; }
# Gets the Blood that Ichor asks for when it is another one.
export BLOOD_TOOLCHAIN_AUTO=1

if [ -d "$HOME_DIR/.git" ]; then
  echo "Updating Ichor in $HOME_DIR..."
  if git -C "$HOME_DIR" fetch --tags origin; then
    tag=$(newest)
    if [ -n "$tag" ]; then git -C "$HOME_DIR" merge --ff-only "$tag^{commit}" || true; else git -C "$HOME_DIR" pull --ff-only || true; fi
  fi
elif [ ! -d "$HOME_DIR" ]; then
  echo "Cloning Ichor into $HOME_DIR..."
  mkdir -p "$(dirname "$HOME_DIR")"
  git clone "$REPO_URL" "$HOME_DIR"
  # Still on the main branch, but where the newest release is. `ichor update` goes on from there.
  tag=$(newest)
  [ -z "$tag" ] || git -C "$HOME_DIR" reset --quiet --hard "$tag^{commit}"
fi

cd "$HOME_DIR"
echo "Building Ichor server..."
mkdir -p target
blood pkg fetch
blood build -o target/ichor

echo "Installing ichor CLI to $BIN_DIR/ichor..."
mkdir -p "$BIN_DIR" "$CONFIG_DIR"
install -m 755 tools/ichor "$BIN_DIR/ichor"
printf '%s\n' "$HOME_DIR" > "$CONFIG_DIR/home"

if [ "$OS" = "Linux" ] && command -v pkg-config >/dev/null 2>&1 && pkg-config --exists webkit2gtk-4.1 2>/dev/null; then
  echo "Building Ichor desktop app..."
  ./app/install.sh
elif [ "$OS" = "Darwin" ]; then
  echo "macOS detected: use 'ichor web' or 'ichor .' to launch Ichor in your browser (native desktop app is Linux-only for now)."
else
  echo "Skipping desktop app (webkit2gtk-4.1 not detected). To enable the native Linux desktop app, install WebKitGTK 4.1 + libnotify:"
  if command -v pacman >/dev/null 2>&1; then
    echo "  sudo pacman -S --needed webkit2gtk-4.1 libnotify"
  elif command -v apt-get >/dev/null 2>&1; then
    echo "  sudo apt install libwebkit2gtk-4.1-dev libnotify-dev pkg-config"
  elif command -v dnf >/dev/null 2>&1; then
    echo "  sudo dnf install webkit2gtk4.1-devel libnotify-devel pkgconf-pkg-config"
  elif command -v zypper >/dev/null 2>&1; then
    echo "  sudo zypper install webkit2gtk3-devel libnotify-devel pkg-config"
  elif command -v apk >/dev/null 2>&1; then
    echo "  sudo apk add webkit2gtk-4.1-dev libnotify-dev pkgconf"
  elif command -v xbps-install >/dev/null 2>&1; then
    echo "  sudo xbps-install webkit2gtk41-devel libnotify-devel pkg-config"
  fi
  echo "Then run: $HOME_DIR/app/install.sh"
fi

echo ""
echo "Ichor is installed!"
case ":${PATH:-}:" in
  *":$BIN_DIR:"*) ;;
  *) echo "Note: add $BIN_DIR to your PATH (e.g. export PATH=\"\$HOME/.local/bin:\$PATH\")." ;;
esac
echo ""
echo "  ichor app               Open the desktop app (Linux) or browser (macOS)"
echo "  ichor web               Open Ichor in your browser"
echo "  ichor .                 Start a session in the current folder"
echo "  ichor update            Update to the latest version"
echo "  ichor uninstall [--all] Remove Ichor"
