#!/bin/sh
# Builds Ichor's desktop app and adds it to your programs on Linux. Needs Blood and WebKitGTK 4.1:
#   Arch: sudo pacman -S --needed webkit2gtk-4.1 libnotify
#   Debian, Ubuntu: sudo apt install libwebkit2gtk-4.1-dev libnotify-dev
set -eu
cd "$(dirname "$0")"
mkdir -p ../target
blood pkg fetch
blood build -o ../target/ichor-app
data=${XDG_DATA_HOME:-$HOME/.local/share}
bin=$HOME/.local/bin
# The app looks for its page next to its own folder: ../share/ichor-app/ui.
share=$HOME/.local/share/ichor-app/ui
install -Dm755 ../target/ichor-app "$bin/ichor-app"
for file in index.html style.css app.js; do install -Dm644 "ui/$file" "$share/$file"; done
install -Dm644 icon.png "$data/icons/hicolor/512x512/apps/dev.ichor.app.png"
mkdir -p "$data/applications"
# Wayland desktops match the running window's app_id (dev.ichor.app) to this filename.
cat > "$data/applications/dev.ichor.app.desktop" <<ENTRY
[Desktop Entry]
Type=Application
Name=Ichor
Comment=Your durable Pi harness, here or over Tailscale
Exec="$bin/ichor-app"
Icon=dev.ichor.app
Terminal=false
Categories=Development;
StartupWMClass=dev.ichor.app
ENTRY
# Remove legacy Bloodroam app files so launchers don't show duplicates.
rm -f "$bin/bloodroam-app" \
  "$data/applications/dev.bloodroam.app.desktop" "$data/applications/bloodroam.desktop" \
  "$data/icons/hicolor/512x512/apps/dev.bloodroam.app.png" "$data/icons/hicolor/512x512/apps/bloodroam.png"
rm -rf "$HOME/.local/share/bloodroam-app"
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -f -t "$data/icons/hicolor" >/dev/null 2>&1 || true
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$data/applications" >/dev/null 2>&1 || true
command -v kbuildsycoca6 >/dev/null 2>&1 && kbuildsycoca6 --noincremental >/dev/null 2>&1 || true
echo "Ichor is in your programs now. To remove it, run: ./app/uninstall.sh"
