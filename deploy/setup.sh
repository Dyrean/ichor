#!/bin/sh
# Sets Bloodroam up on a server, or updates it. Run it as the user Pi should work as, not as root.
set -eu
cd "$(dirname "$0")"
here=$PWD

if [ "$(id -u)" = 0 ]; then
  echo "Run this as an ordinary user: Pi can do whatever this user can." >&2
  exit 1
fi
for tool in node npm git; do
  command -v $tool >/dev/null || { echo "Install $tool first." >&2; exit 1; }
done
node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 19) ? 0 : 1)' ||
  { echo "Bloodroam needs Node.js 22.19 or newer; this is $(node --version)." >&2; exit 1; }

# Conversations and keys in this folder are nobody else's business.
umask 077
chmod 700 "$here"
npm ci --prefix engine --ignore-scripts --omit=dev --no-audit --no-fund

if ! systemctl --user show-environment >/dev/null 2>&1; then
  echo "Ready. This user has no systemd session, so start it yourself:  cd $here && ./bloodroam serve"
  exit 0
fi
units=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user
mkdir -p "$units"
cat > "$units/bloodroam.service" <<UNIT
[Unit]
Description=Bloodroam
After=network-online.target

[Service]
WorkingDirectory=$here
ExecStart="$here/bloodroam" serve
Environment="PATH=$(printf %s "$PATH" | sed 's/%/%%/g')"
UMask=0077
Restart=on-failure

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable bloodroam
systemctl --user restart bloodroam
echo
echo "Bloodroam is running on this server, on http://127.0.0.1:7777."
echo "To keep it running when you log out:  sudo loginctl enable-linger $(id -un)"
echo "Next: docs/server.md says how to reach it and sign in."
