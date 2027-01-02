#!/bin/sh
# Builds and installs the pure-Blood native Ichor desktop app, icon, and `ichor://` URL handler.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd -P)
OS=$(uname -s 2>/dev/null || echo Linux)
mkdir -p "$here/target" "$HOME/.local/bin"

(cd "$here/native" && blood pkg fetch && blood build -o ../target/ichor-native-next && mv ../target/ichor-native-next ../target/ichor-native)
install -m 755 "$here/target/ichor-native" "$HOME/.local/bin/ichor-native"
rm -f "$HOME/.local/bin/ichor-app"

if [ "$OS" = Linux ]; then
  DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}"
  ICON_DIR="$DATA_DIR/icons/hicolor/scalable/apps"
  mkdir -p "$DATA_DIR/applications" "$ICON_DIR"
  cat >"$ICON_DIR/dev.ichor.app.svg" <<'SVG'
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="512" height="512">
  <title>Ichor</title>
  <defs>
    <linearGradient id="tile" x2=".3" y2="1">
      <stop stop-color="#302029"/>
      <stop offset=".52" stop-color="#1c131c"/>
      <stop offset="1" stop-color="#100d14"/>
    </linearGradient>
    <linearGradient id="silk" x1=".65" y1="0" x2=".35" y2="1">
      <stop stop-color="#ff8a70"/>
      <stop offset=".36" stop-color="#ff515b"/>
      <stop offset=".78" stop-color="#ec1645"/>
      <stop offset="1" stop-color="#c40840"/>
    </linearGradient>
    <linearGradient id="fold" x2="1" y2=".2">
      <stop stop-color="#92042f"/>
      <stop offset="1" stop-color="#f72b4b"/>
    </linearGradient>
  </defs>
  <rect x="4" y="4" width="120" height="120" rx="29" fill="url(#tile)" stroke="#46303a"/>
  <path fill="url(#silk)" d="M39 43 54 26H104L89 43H79L66 85H89L74 102H24L39 85H49L62 43Z"/>
  <path fill="url(#fold)" d="M39 43 54 26H84L62 43Z"/>
  <path fill="url(#fold)" transform="rotate(180 64 64)" d="M39 43 54 26H84L62 43Z"/>
</svg>
SVG
  cp "$ICON_DIR/dev.ichor.app.svg" "$ICON_DIR/ichor.svg"
  # The window calls itself "ichor", and a desktop finds its icon through the file of that name.
  rm -f "$DATA_DIR/applications/dev.ichor.app.desktop"
  cat >"$DATA_DIR/applications/ichor.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Ichor
Comment=Multi-agent coding workspace in pure Blood
Exec=$HOME/.local/bin/ichor-native %u
Icon=dev.ichor.app
Terminal=false
Categories=Development;IDE;
MimeType=x-scheme-handler/ichor;
StartupWMClass=ichor
DESKTOP
  if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -f -t "$DATA_DIR/icons/hicolor" >/dev/null 2>&1 || true
  fi
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$DATA_DIR/applications" >/dev/null 2>&1 || true
  fi
  if command -v xdg-mime >/dev/null 2>&1; then
    xdg-mime default ichor.desktop x-scheme-handler/ichor >/dev/null 2>&1 || true
  fi
fi
