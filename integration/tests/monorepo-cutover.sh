#!/bin/sh
set -eu

module=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
repo=$(CDPATH= cd -- "$module/.." && pwd)

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

for area in kernel corpus-platform wrela integration; do
  [ -x "$repo/$area/check" ] || fail "$area does not expose an executable check command"
  [ -f "$repo/$area/README.md" ] || fail "$area does not document its responsibility boundary"
done

[ ! -e "$repo/check" ] || fail 'the monorepo root still exposes the old aggregate check path'

for path in checkers corpus-admit corpus-store testdata tests; do
  [ ! -e "$repo/$path" ] || fail "formal kernel material remains outside kernel/: $path"
done

for path in \
  check \
  checkers/rust/main.rs \
  checkers/go/main.go \
  corpus-admit \
  corpus-store \
  docs/checker-contract-v1.md \
  docs/checker-contract-v1-candidate.txt \
  testdata \
  tests; do
  [ -e "$repo/kernel/$path" ] || fail "formal kernel material is missing from kernel/: $path"
done

for path in CONTEXT.md AGENTS.md docs/adr docs/corpus-agent-sdk.md; do
  [ -e "$repo/$path" ] || fail "shared monorepo guidance moved out of the repository root: $path"
done

for path in src lib packages apps; do
  [ ! -e "$module/$path" ] || fail "integration contains a production-code path: $path"
done
