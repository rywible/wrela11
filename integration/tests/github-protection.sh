#!/bin/sh
set -eu

module=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
repo=$(CDPATH= cd -- "$module/.." && pwd)
fixtures="$module/testdata/github-protection"
protection="$repo/tools/github-branch-protection"
config="$repo/policy/github/main-protection.json"

actual=$(
  "$protection" verify \
    --config "$config" \
    --current "$fixtures/protected.json"
)
expected='protection allowed repository=rywible/wrela11 branch=main required-status="Change firewall required" pull-request=yes approvals=0 enforce-admins=yes force-pushes=no deletions=no
result allowed'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'protected-branch verification output differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

set +e
actual=$(
  "$protection" verify \
    --config "$config" \
    --current "$fixtures/unprotected.json" 2>&1
)
status=$?
set -e
[ "$status" -eq 1 ] || {
  printf '%s\n' "unprotected-branch verification exited $status, expected 1" >&2
  exit 1
}
expected='protection forbidden path=$ expected=protected actual=HTTP-404
result forbidden'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'unprotected-branch diagnostic differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

actual=$(
  "$protection" apply --config "$config" --dry-run
)
printf '%s\n' "$actual" | grep -F 'protection apply method=PUT endpoint=repos/rywible/wrela11/branches/main/protection' >/dev/null
printf '%s\n' "$actual" | grep -F '"required_approving_review_count":0' >/dev/null
printf '%s\n' "$actual" | grep -F '"allow_force_pushes":false' >/dev/null
printf '%s\n' "$actual" | grep -F 'result planned' >/dev/null

printf '%s\n' 'Regression Cases: default-branch protection is verifiable and applicable'
