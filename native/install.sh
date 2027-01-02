#!/bin/sh
# Builds and installs the pure-Blood native Ichor desktop app and registers the `ichor://` URL handler.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd -P)
OS=$(uname -s 2>/dev/null || echo Linux)
mkdir -p "$here/target" "$HOME/.local/bin"

(cd "$here/native" && blood pkg fetch && blood build -o ../target/ichor-native-next && mv ../target/ichor-native-next ../target/ichor-native)
install -m 755 "$here/target/ichor-native" "$HOME/.local/bin/ichor-native"
rm -f "$HOME/.local/bin/ichor-app"

if [ "$OS" = Linux ]; then
  DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}"
  mkdir -p "$DATA_DIR/applications"
  cat >"$DATA_DIR/applications/dev.ichor.app.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Ichor
Comment=Multi-agent coding workspace in pure Blood
Exec=$HOME/.local/bin/ichor-native %u
Terminal=false
Categories=Development;IDE;
MimeType=x-scheme-handler/ichor;
StartupWMClass=Ichor
DESKTOP
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$DATA_DIR/applications" >/dev/null 2>&1 || true
  fi
  if command -v xdg-mime >/dev/null 2>&1; then
    xdg-mime default dev.ichor.app.desktop x-scheme-handler/ichor >/dev/null 2>&1 || true
  fi
fi
