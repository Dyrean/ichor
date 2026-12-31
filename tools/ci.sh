#!/bin/sh
# What GitHub checks: see .github/workflows. Each part also runs here, such as: ./tools/ci.sh server-test
set -eu
cd "$(dirname "$0")/.."
stop() { echo "$1" >&2; exit 1; }

# Clang and lld, through which Blood compiles, and what else is named. GitHub's Linux has the first two, but only one of
# them where programs are looked for.
get_tools() {
  [ "$(uname -s)" = Linux ] || return 0
  for dir in /usr/lib/llvm-*/bin; do
    if [ -x "$dir/clang" ] && [ -x "$dir/ld.lld" ]; then PATH=$dir:$PATH; export PATH; break; fi
  done
  if command -v clang >/dev/null 2>&1 && command -v ld.lld >/dev/null 2>&1; then [ $# -gt 0 ] || return 0; else set -- clang lld "$@"; fi
  [ -n "${CI:-}" ] || { [ $# = 0 ] || echo "This may need: $*"; return 0; }
  sudo apt-get update -qq
  sudo apt-get install -y -qq --no-install-recommends "$@" >/dev/null
}

# The Blood that package.blood asks for.
get_blood() {
  version=$(sed -n 's/^    toolchain: "\(.*\)"$/\1/p' package.blood)
  [ -n "$version" ] || stop "package.blood doesn't say which Blood it needs."
  PATH=$PATH:$HOME/.blood/bin
  export PATH
  if ! command -v blood >/dev/null 2>&1; then
    curl -fsSL --retry 3 https://blood-lang.org/install.sh -o "${TMPDIR:-/tmp}/blood-install.sh"
    sh "${TMPDIR:-/tmp}/blood-install.sh" --version "$version"
  fi
  # Tests always run, also when nothing they use has changed.
  export BLOOD_TOOLCHAIN_AUTO=1 BLOOD_NO_VERDICT_CACHE=1
  blood --version
}

case "${1:-}" in
  server-test)
    get_tools
    get_blood
    blood pkg fetch
    blood check
    blood test
    ;;
  server-build)
    get_tools
    get_blood
    blood pkg fetch
    mkdir -p target
    blood build -o target/ichor-ci
    ./target/ichor-ci version
    ;;
  native)
    get_tools
    get_blood
    mkdir -p target
    cd native
    blood pkg fetch
    blood check
    blood test
    blood build -o ../target/ichor-native-ci
    ;;
  desktop)
    get_tools libwebkit2gtk-4.1-dev libnotify-dev pkg-config
    get_blood
    mkdir -p target
    cd app
    blood pkg fetch
    blood check
    blood build -o ../target/ichor-app-ci
    ;;
  scripts)
    for file in install.sh app/*.sh tools/ichor tools/*.sh; do sh -n "$file"; done
    for file in web/*.js; do node --check "$file"; done
    node --test tests/*.test.mjs
    ./tools/ci.sh version
    ;;
  # That every part says the same version, and that it is that of the tag when there is one.
  version)
    version=$(sed -n 's/^pub const VERSION: str = "\(.*\)"$/\1/p' src/cli.blood)
    blood=$(grep '^    toolchain: ' package.blood) || stop "package.blood doesn't say which Blood it needs."
    for file in package.blood app/package.blood native/package.blood; do
      grep -qxF "    version: \"$version\"" "$file" || stop "$file isn't version $version, as src/cli.blood is."
      grep -qxF "$blood" "$file" || stop "$file needs another Blood than package.blood."
    done
    [ -z "${2:-}" ] || [ "$2" = "v$version" ] || stop "The tag is $2, but this is $version."
    echo "Ichor $version"
    ;;
  # What is new in a tag: the commits since the release before it.
  notes)
    before=$(git tag --list 'v*' --merged "$2^{commit}" --sort=-v:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | grep -vxF "$2" | head -n 1 || true)
    if [ -z "$before" ]; then
      echo "The first release of Ichor."
    else
      git log --no-merges --format='- %s' "$before..$2" | grep -vxE -- '- Release [0-9.]+' || echo "Nothing but the version changed."
    fi
    printf '\nGet it with the **Update** button in Ichor, or run `ichor update`.\n'
    ;;
  *) stop "Which part? server-test, server-build, native, desktop, scripts, version or notes" ;;
esac
