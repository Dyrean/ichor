#!/bin/sh
# Builds target/bloodroam-server.tar.gz: everything a 64-bit Intel or AMD Linux server needs besides
# Node.js. The program in it is static, so it doesn't depend on the server's own libraries.
set -eu
cd "$(dirname "$0")/.."

# musl's libc, from Debian. The checksum is what makes this download trustworthy.
deb=musl-dev_1.2.3-1_amd64.deb
sum=7c34f29a0c1aa12f6da1d25ed6de6fe6bbd9e048ee76b3dcb88c5e51fb65507f
libc=$PWD/target/musl
if [ ! -f "$libc/usr/lib/x86_64-linux-musl/libc.a" ]; then
  mkdir -p "$libc"
  curl -fsSL -o "$libc/$deb" "https://deb.debian.org/debian/pool/main/m/musl/$deb"
  echo "$sum  $libc/$deb" | sha256sum -c --quiet
  (cd "$libc" && ar x "$deb" data.tar.xz && tar -xf data.tar.xz)
fi

pack=$(mktemp -d "$PWD/target/pack.XXXXXX")
trap 'rm -r "$pack"' EXIT
mkdir "$pack/bloodroam"
BLOOD_MUSL_SYSROOT=$libc blood build --target x86_64-unknown-linux-musl -o "$pack/bloodroam/bloodroam"
# Only files git knows, so nothing private in these folders comes along.
git ls-files web engine extensions plugins themes docs/server.md | grep -v '\.test\.mjs$' | tar -cf - -T - | tar -xf - -C "$pack/bloodroam"
cp deploy/setup.sh "$pack/bloodroam/"
tar -czf target/bloodroam-server.tar.gz -C "$pack" bloodroam
echo "target/bloodroam-server.tar.gz"
