#!/bin/sh
# Removes Ichor's desktop app from your programs on Linux.
# Pass --purge to also delete saved server settings and WebKit data.
set -eu
purge=0
for arg in "$@"; do
  case "$arg" in
    --purge) purge=1 ;;
    -h|--help)
      echo "Usage: ./app/uninstall.sh [--purge]"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

data=${XDG_DATA_HOME:-$HOME/.local/share}
config=${XDG_CONFIG_HOME:-$HOME/.config}
cache=${XDG_CACHE_HOME:-$HOME/.cache}
bin=$HOME/.local/bin

rm -f "$bin/ichor-app" "$bin/bloodroam-app"
rm -rf "$HOME/.local/share/ichor-app" "$HOME/.local/share/bloodroam-app"
rm -f "$data/applications/dev.ichor.app.desktop" "$data/applications/dev.bloodroam.app.desktop" "$data/applications/bloodroam.desktop"
rm -f "$data/icons/hicolor/512x512/apps/dev.ichor.app.png" "$data/icons/hicolor/512x512/apps/dev.bloodroam.app.png" "$data/icons/hicolor/512x512/apps/bloodroam.png"

if [ "$purge" -eq 1 ]; then
  rm -rf "$config/dev.ichor.app" "$data/dev.ichor.app" "$cache/dev.ichor.app" \
    "$config/dev.bloodroam.app" "$data/dev.bloodroam.app" "$cache/dev.bloodroam.app"
fi

command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -f -t "$data/icons/hicolor" >/dev/null 2>&1 || true
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$data/applications" >/dev/null 2>&1 || true
command -v kbuildsycoca6 >/dev/null 2>&1 && kbuildsycoca6 --noincremental >/dev/null 2>&1 || true

if [ "$purge" -eq 1 ]; then
  echo "Ichor's app and its saved settings have been removed."
else
  echo "Ichor's app has been removed. Saved server settings were kept in $config/dev.ichor.app (run with --purge to remove them too)."
fi
