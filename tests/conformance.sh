#!/bin/sh
set -eu

repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
build_dir=$1
fixture="$build_dir/golden.proof"
xxd -r -p "$repo/testdata/golden.hex" > "$fixture"

expected='ACCEPT claim=8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c proof=789e7db9105fe574cae59db77c226693668fc6784f4ceb89ab86e3f3c36ae978'

rust_output=$($build_dir/wrela-check-rust "$fixture")
go_output=$($build_dir/wrela-check-go "$fixture")

[ "$rust_output" = "$expected" ]
[ "$go_output" = "$expected" ]
[ "$rust_output" = "$go_output" ]

printf '%s\n' 'conformance: canonical Proof accepted identically'

alternate="$build_dir/alternate.proof"
xxd -r -p "$repo/testdata/alternate-proof.hex" > "$alternate"
alternate_expected='ACCEPT claim=8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c proof=a3d89dc8c662e895a3a1a52fad4bbc8c7a4072aebdbece7fc77e3b0210356253'
rust_alternate=$($build_dir/wrela-check-rust "$alternate")
go_alternate=$($build_dir/wrela-check-go "$alternate")
[ "$rust_alternate" = "$alternate_expected" ]
[ "$go_alternate" = "$alternate_expected" ]
[ "$rust_alternate" = "$go_alternate" ]

printf '%s\n' 'conformance: distinct Proof retains Claim identity'

assert_rejects() {
  checker=$1
  proof=$2
  label=$3
  output_file="$build_dir/rejection-output"
  if "$checker" "$proof" >"$output_file" 2>/dev/null; then
    printf '%s accepted %s\n' "$checker" "$label" >&2
    exit 1
  fi
  output=$(cat "$output_file")
  if [ "$output" != 'REJECT' ]; then
    printf '%s returned a malformed rejection for %s\n' "$checker" "$label" >&2
    exit 1
  fi
}

for vector in truncated trailing malformed unknown-tag invalid-proof; do
  rejected="$build_dir/reject-$vector.proof"
  xxd -r -p "$repo/testdata/reject-$vector.hex" > "$rejected"
  assert_rejects "$build_dir/wrela-check-rust" "$rejected" "$vector"
  assert_rejects "$build_dir/wrela-check-go" "$rejected" "$vector"
done

printf '%s\n' 'conformance: hostile Proof bytes rejected identically'
