#!/bin/sh
# Builds Bloodroam's app and adds it to your programs on Linux. Needs Blood and WebKitGTK 4.1:
#   Arch: sudo pacman -S --needed webkit2gtk-4.1 libnotify
#   Debian, Ubuntu: sudo apt install libwebkit2gtk-4.1-dev libnotify-dev
set -eu
cd "$(dirname "$0")"
mkdir -p ../target
blood pkg fetch
blood build -o ../target/bloodroam-app
data=${XDG_DATA_HOME:-$HOME/.local/share}
bin=$HOME/.local/bin
# The app looks for its page next to its own folder: ../share/bloodroam-app/ui.
share=$HOME/.local/share/bloodroam-app/ui
install -Dm755 ../target/bloodroam-app "$bin/bloodroam-app"
for file in index.html style.css app.js; do install -Dm644 "ui/$file" "$share/$file"; done
install -Dm644 icon.png "$data/icons/hicolor/512x512/apps/bloodroam.png"
mkdir -p "$data/applications"
cat > "$data/applications/bloodroam.desktop" <<ENTRY
[Desktop Entry]
Type=Application
Name=Bloodroam
Comment=Work with Pi, here or on your server
Exec="$bin/bloodroam-app"
Icon=bloodroam
Terminal=false
Categories=Development;
StartupWMClass=dev.bloodroam.app
ENTRY
echo "Bloodroam is in your programs now. To remove it, delete:"
echo "  $bin/bloodroam-app"
echo "  $HOME/.local/share/bloodroam-app"
echo "  $data/applications/bloodroam.desktop"
echo "  $data/icons/hicolor/512x512/apps/bloodroam.png"
