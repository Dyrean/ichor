#!/bin/sh
# Builds Bloodroam's app and adds it to your programs on Linux. Needs Rust and WebKitGTK 4.1:
#   Arch: sudo pacman -S --needed rust webkit2gtk-4.1
#   Debian, Ubuntu: sudo apt install cargo libwebkit2gtk-4.1-dev
set -eu
cd "$(dirname "$0")"
export CARGO_TARGET_DIR="$PWD/../target/app"
cargo build --release
data=${XDG_DATA_HOME:-$HOME/.local/share}
bin=$HOME/.local/bin
install -Dm755 "$CARGO_TARGET_DIR/release/bloodroam-app" "$bin/bloodroam-app"
install -Dm644 icons/icon.png "$data/icons/hicolor/512x512/apps/bloodroam.png"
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
StartupWMClass=bloodroam-app
ENTRY
echo "Bloodroam is in your programs now. To remove it, delete:"
echo "  $bin/bloodroam-app"
echo "  $data/applications/bloodroam.desktop"
echo "  $data/icons/hicolor/512x512/apps/bloodroam.png"
