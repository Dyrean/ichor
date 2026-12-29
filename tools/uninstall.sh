#!/bin/sh
# Removes Ichor from your programs: `ichor uninstall`. With --all also its settings, its data and, when the installer
# made it, this folder.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd -P)
OS=$(uname -s 2>/dev/null || echo Linux)
if [ "$OS" = Darwin ]; then
  CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/Library/Application Support}/dev.ichor.app"
  DATA_DIR="${XDG_DATA_HOME:-$HOME/Library/Application Support}"
  CACHE_DIR="${XDG_CACHE_HOME:-$HOME/Library/Caches}"
else
  CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/dev.ichor.app"
  DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}"
  CACHE_DIR="${XDG_CACHE_HOME:-$HOME/.cache}"
fi
BIN_DIR="$HOME/.local/bin"
MANAGED_HOME="$DATA_DIR/ichor"

all=0
for arg in "$@"; do
  case "$arg" in
    --all|--purge) all=1 ;;
    -h|--help) echo "Usage: ichor uninstall [--all]"; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; exit 1 ;;
  esac
done

if [ -x "$here/target/ichor" ]; then
  (cd "$here" && ./target/ichor stop) >/dev/null 2>&1 || true
fi
if [ "$OS" = Linux ] && [ -x "$here/app/uninstall.sh" ]; then
  if [ "$all" -eq 1 ]; then "$here/app/uninstall.sh" --purge; else "$here/app/uninstall.sh"; fi
fi
rm -f "$BIN_DIR/ichor" "$BIN_DIR/ichor-app"
rm -rf "$DATA_DIR/ichor-app"
rm -f "$DATA_DIR/applications/dev.ichor.app.desktop" "$DATA_DIR/applications/ichor.desktop"
rm -f "$DATA_DIR/icons/hicolor/512x512/apps/dev.ichor.app.png" "$DATA_DIR/icons/hicolor/512x512/apps/ichor.png"
if [ "$all" -eq 1 ]; then
  rm -rf "$CONFIG_DIR" "$DATA_DIR/dev.ichor.app" "$CACHE_DIR/dev.ichor.app" "$HOME/.config/dev.ichor.app"
  if [ "$here" = "$(cd "$MANAGED_HOME" 2>/dev/null && pwd -P)" ]; then
    cd "$HOME"
    rm -rf "$MANAGED_HOME"
  fi
  echo "Ichor and all local config/data have been removed."
else
  echo "Ichor CLI and desktop app removed. Settings kept in $CONFIG_DIR (run 'ichor uninstall --all' to remove everything)."
fi
