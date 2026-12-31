#!/bin/sh
# Prints the tag of the newest published release on GitHub, such as v0.21.0, or nothing when there is none yet.
# A tag alone is not enough: .github/workflows/release.yml publishes it only once it passed every check.
# Fails without a network. Sends nothing but the request for that page.
set -eu
cd "$(dirname "$0")/.."
[ -e .git ] || exit 1
repo=$(git config --get remote.origin.url | sed -nE 's#^(https://|ssh://git@|git@)github\.com[:/]([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)/?$#\2#p' | sed 's/\.git$//')
# A copy that is kept elsewhere has no releases, only code.
[ -n "$repo" ] || exit 0
# GitHub sends this address on to the newest release, or to the empty list.
url=$(curl -fsSIL --max-time 20 -o /dev/null -w '%{url_effective}' "https://github.com/$repo/releases/latest")
echo "$url" | sed -nE 's#^https://github\.com/.*/releases/tag/(v[0-9]+\.[0-9]+\.[0-9]+)$#\1#p'
