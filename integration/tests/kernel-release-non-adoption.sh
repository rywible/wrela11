#!/bin/sh
set -eu

module=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
workspace=$(CDPATH= cd -- "$module/.." && pwd)
version=kernel-v1.0.0
release_root="$workspace/kernel/releases/$version"
build_dir=$(mktemp -d "${TMPDIR:-/tmp}/wrela-release-integration.XXXXXX")
lock="$workspace/corpus-platform/kernel.lock"
head_dir="$workspace/corpus-platform/official"
head="$head_dir/head"
noise="$workspace/corpus-platform/ambient-release-noise"

cleanup() {
  rm -f "$lock" "$head" "$noise"
  rmdir "$head_dir" 2>/dev/null || true
  rm -rf "$build_dir"
}
trap cleanup EXIT HUP INT TERM

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

[ ! -e "$lock" ] || fail 'kernel release regression requires an unadopted platform lock'
[ ! -e "$head" ] || fail 'kernel release regression requires no local official head'
[ ! -e "$noise" ] || fail 'kernel release regression noise path already exists'

set -- "$release_root"/[0-9a-f][0-9a-f]*
[ "$#" -eq 1 ] && [ -d "$1" ] || fail 'expected one immutable kernel-v1.0.0 bundle'
bundle=$1
digest=$(basename "$bundle")
case "$digest" in
  [0-9a-f][0-9a-f]*) ;;
  *) fail 'release directory is not a lowercase hexadecimal digest' ;;
esac
"$workspace/kernel/verify-release" "$bundle" "$version" "sha256:$digest" >/dev/null

mkdir -p "$head_dir"
printf '%s\n' 'unrelated platform bytes must not enter a kernel release identity' >"$noise"
printf '%s\n' 'synthetic platform adoption lock' >"$lock"
printf '%s\n' 'synthetic official corpus head' >"$head"

platform_state() {
  (
    cd "$workspace"
    find corpus-platform -type f -print0 | sort -z | xargs -0 shasum -a 256
  )
}

before=$(platform_state)
if ! "$workspace/kernel/check" >"$build_dir/kernel-check.txt" 2>&1; then
  tail -n 40 "$build_dir/kernel-check.txt" >&2
  fail 'kernel/check depends on ambient corpus-platform state'
fi
after=$(platform_state)
[ "$after" = "$before" ] || fail 'kernel release checking changed corpus-platform state'
grep -Fq 'release: versioned Required Checker bundle records immutable compatibility inputs without platform adoption' "$build_dir/kernel-check.txt"

cleanup
trap - EXIT HUP INT TERM
[ ! -e "$lock" ]
[ ! -e "$head" ]
[ ! -e "$noise" ]

printf '%s\n' 'integration: ambient platform bytes neither identify the kernel release nor change during publication'
