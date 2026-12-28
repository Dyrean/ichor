#!/bin/sh
# Ichor installer — installs the Ichor server, `ichor` CLI, and (if WebKitGTK 4.1 is available) the desktop app.
#   curl -fsSL https://raw.githubusercontent.com/Dyrean/ichor/main/install.sh | sh
set -eu

REPO_URL="${ICHOR_REPO:-https://github.com/Dyrean/ichor.git}"
DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}"
CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/dev.ichor.app"
BIN_DIR="$HOME/.local/bin"

# If run directly inside an existing Ichor checkout, use it; otherwise install to ~/.local/share/ichor.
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
need node "Install Node.js 22+ first."
need npm "Install npm first."

if [ -d "$HOME_DIR/.git" ]; then
  echo "Updating Ichor in $HOME_DIR..."
  git -C "$HOME_DIR" pull --ff-only || true
elif [ ! -d "$HOME_DIR" ]; then
  echo "Cloning Ichor into $HOME_DIR..."
  mkdir -p "$(dirname "$HOME_DIR")"
  git clone "$REPO_URL" "$HOME_DIR"
fi

cd "$HOME_DIR"
echo "Installing Pi Durable engine dependencies..."
npm ci --prefix engine --ignore-scripts

echo "Building Ichor server..."
mkdir -p target
blood pkg fetch
blood build -o target/ichor

echo "Installing ichor CLI to $BIN_DIR/ichor..."
install -Dm755 tools/ichor "$BIN_DIR/ichor"
mkdir -p "$CONFIG_DIR"
printf '%s\n' "$HOME_DIR" > "$CONFIG_DIR/home"

if command -v pkg-config >/dev/null 2>&1 && pkg-config --exists webkit2gtk-4.1 2>/dev/null; then
  echo "Building Ichor desktop app..."
  ./app/install.sh
else
  echo "Skipping desktop app (webkit2gtk-4.1 not detected). You can install it later with: $HOME_DIR/app/install.sh"
fi

echo ""
echo "Ichor is installed!"
case ":${PATH:-}:" in
  *":$BIN_DIR:"*) ;;
  *) echo "Note: add $BIN_DIR to your PATH (e.g. export PATH=\"\$HOME/.local/bin:\$PATH\")." ;;
esac
echo ""
echo "  ichor app              Open the desktop app"
echo "  ichor web              Open Ichor in your browser"
echo "  ichor .                Start a session in the current folder"
echo "  ichor update           Update to the latest version"
echo "  ichor uninstall [--all] Remove Ichor"
