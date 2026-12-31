#!/bin/sh
# Makes a release of Ichor: raises the version everywhere, checks and tests it, commits and tags. Pushes nothing.
#   ./tools/release.sh 0.21.0
set -eu
cd "$(dirname "$0")/.."
version=${1:-}
stop() { echo "$1" >&2; exit 1; }
echo "$version" | grep -Eq '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' || stop "Which version? Such as: ./tools/release.sh 0.21.0"
now=$(sed -n 's/^pub const VERSION: str = "\(.*\)"$/\1/p' src/cli.blood)
[ -n "$now" ] || stop "src/cli.blood doesn't say which version this is."
echo "$now $version" | awk '{ split($1, a, "."); split($2, b, "."); for (i = 1; i <= 3; i++) if (a[i] + 0 != b[i] + 0) exit !(b[i] + 0 > a[i] + 0); exit 1 }' || stop "$version is not newer than $now."
[ "$(git branch --show-current)" = main ] || stop "Releases are made on main."
[ -z "$(git status --porcelain)" ] || stop "Commit or put away your changes first."
git fetch --quiet --tags origin
git merge-base --is-ancestor origin/main HEAD || stop "origin/main has commits that you don't. Pull them first."
! git rev-parse --quiet --verify "refs/tags/v$version" >/dev/null || stop "There is a v$version already."

./tools/ci.sh version >/dev/null
files="src/cli.blood package.blood app/package.blood native/package.blood"
# shellcheck disable=SC2086 # several files
trap 'git checkout --quiet HEAD -- $files; echo "No release was made." >&2' EXIT
trap 'exit 130' INT TERM
for file in $files; do
  sed -E 's/^(pub const VERSION: str = |    version: )"[^"]*"/\1"'"$version"'"/' "$file" >"$file.new"
  cat "$file.new" >"$file"
  rm "$file.new"
  grep -q "\"$version\"" "$file" || stop "$file has no version to raise."
done
blood check
blood test
(cd native && blood check && blood test)
(cd app && blood check)
# shellcheck disable=SC2086 # several files
git add $files
git commit --quiet -m "Release $version"
trap - EXIT
git tag -a "v$version" -m "Ichor $version"

cat <<SAY

Ichor $version is committed and tagged here. To give it to everyone:
  git push --atomic origin main v$version
GitHub checks it again and then publishes it. To watch that: gh run watch
SAY
