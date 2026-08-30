#!/bin/sh
set -eu

repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
workspace=$(CDPATH= cd -- "$repo/.." && pwd)
build_dir=$1
build_dir=$(CDPATH= cd -- "$build_dir" && pwd -P)
registry="$build_dir/releases"
definition="$repo/release-definitions/kernel-v1.0.0.json"
mkdir -p "$registry"
registry=$(CDPATH= cd -- "$registry" && pwd -P)

state() {
  path=$1
  if [ -f "$path" ]; then
    printf 'file:%s\n' "$(shasum -a 256 "$path" | awk '{print $1}')"
  elif [ -d "$path" ]; then
    find "$path" -type f -print0 | sort -z | xargs -0 shasum -a 256
  else
    printf '%s\n' absent
  fi
}

lock="$workspace/corpus-platform/kernel.lock"
head="$workspace/corpus-platform/official/head"
lock_before=$(state "$lock")
head_before=$(state "$head")

published=$(
  "$repo/release" publish \
    --definition "$definition" \
    --registry "$registry"
)

case "$published" in
  'PUBLISHED version=kernel-v1.0.0 digest=sha256:'*' path='*) ;;
  *) printf 'unexpected release publication result: %s\n' "$published" >&2; exit 1 ;;
esac

version=$(printf '%s\n' "$published" | sed -n 's/^PUBLISHED version=\([^ ]*\) .*/\1/p')
digest=$(printf '%s\n' "$published" | sed -n 's/.* digest=\([^ ]*\) .*/\1/p')
bundle=$(printf '%s\n' "$published" | sed -n 's/.* path=//p')

[ "$version" = kernel-v1.0.0 ]
case "$digest" in sha256:[0-9a-f][0-9a-f]*) ;; *) exit 1 ;; esac
[ -d "$bundle" ]
[ "$bundle" = "$registry/$version/${digest#sha256:}" ]
[ -f "$bundle/manifest.json" ]
checked_bundle="$repo/releases/$version/${digest#sha256:}"
if [ ! -d "$checked_bundle" ]; then
  printf 'release publication is not retained at its immutable version+digest address: %s\n' "$checked_bundle" >&2
  exit 1
fi
cmp "$bundle/manifest.json" "$checked_bundle/manifest.json"

python3 - "$bundle/manifest.json" <<'PY'
import json
import pathlib
import sys

manifest = json.loads(pathlib.Path(sys.argv[1]).read_text())
assert manifest["schema"] == "wrela-kernel-release/v1"
assert manifest["release_version"] == "kernel-v1.0.0"
assert set(manifest["targets"]) == {"darwin-arm64", "linux-arm64"}
for target in manifest["targets"].values():
    assert set(target["required_checkers"]) == {"rust", "go"}
    for checker in target["required_checkers"].values():
        assert len(checker["sha256"]) == 64
        assert checker["size"] > 0
assert manifest["compatibility"]["checker_contract_id"] == "1432546f23540c788088e2c5a0bd6ba9adb6eaa72db0cd1200dbd3f2498e1b65"
assert manifest["compatibility"]["foundation_root"] == "522b9bd8f0461e1db27dfa301c299628676893e67afe9615b38275ceb16cd17e"
assert manifest["compatibility"]["process_protocol_version"] == 1
assert manifest["compatibility"]["conformance_corpus_version"] == 1
assert manifest["compatibility"]["conformance_vector_digest"].startswith("sha256:")
assert manifest["public_process_boundary"] == "README.md"
assert {item["target"] for item in manifest["complete_replay"]["published_evidence"]} == {
    "darwin-arm64",
    "linux-arm64",
}
PY
grep -Fq 'Corpus-platform consumers invoke only the released executables' "$bundle/README.md"
grep -Fq 'CHECKER REQUEST_PATH' "$bundle/README.md"
grep -Fq './verify-release BUNDLE VERSION sha256:DIGEST' "$bundle/README.md"

verified=$("$repo/verify-release" "$bundle" "$version" "$digest")
[ "$verified" = "VERIFIED version=$version digest=$digest targets=darwin-arm64,linux-arm64" ]

expect_verification_failure() {
  expected=$1
  mutated=$2
  output="$build_dir/verification-failure.txt"
  if "$repo/verify-release" "$mutated" "$version" "$digest" >"$output" 2>&1; then
    printf 'verification accepted mutated release: %s\n' "$mutated" >&2
    exit 1
  fi
  if ! grep -Fq "$expected" "$output"; then
    printf 'verification did not diagnose %s: %s\n' "$expected" "$(cat "$output")" >&2
    exit 1
  fi
}

binary_mutation="$build_dir/binary-mutation"
cp -R "$bundle" "$binary_mutation"
printf 'mutation' >>"$binary_mutation/artifacts/darwin-arm64/wrela-check-rust"
expect_verification_failure 'artifact digest mismatch: artifacts/darwin-arm64/wrela-check-rust' "$binary_mutation"

manifest_mutation="$build_dir/manifest-mutation"
cp -R "$bundle" "$manifest_mutation"
python3 - "$manifest_mutation/manifest.json" <<'PY'
import json
import pathlib
import sys

path = pathlib.Path(sys.argv[1])
manifest = json.loads(path.read_text())
manifest["mutable_latest"] = True
path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n")
PY
expect_verification_failure 'release manifest field set mismatch' "$manifest_mutation"

vector_mutation="$build_dir/vector-mutation"
cp -R "$bundle" "$vector_mutation"
printf '00\n' >>"$vector_mutation/compatibility/kernel/testdata/golden.hex"
expect_verification_failure 'conformance-vector digest mismatch' "$vector_mutation"

identity_mutation="$build_dir/identity-mutation"
cp -R "$bundle" "$identity_mutation"
python3 - "$identity_mutation/manifest.json" <<'PY'
import json
import pathlib
import sys

path = pathlib.Path(sys.argv[1])
manifest = json.loads(path.read_text())
manifest["compatibility"]["checker_contract_id"] = "0" * 64
path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n")
PY
expect_verification_failure 'manifest Checker Contract identity mismatch' "$identity_mutation"

case "$(uname -s):$(uname -m)" in
  Darwin:arm64) replay_target=darwin-arm64 ;;
  Linux:aarch64|Linux:arm64) replay_target=linux-arm64 ;;
  *) printf 'release replay has no declared target for %s:%s\n' "$(uname -s)" "$(uname -m)" >&2; exit 1 ;;
esac
replay_output="$build_dir/complete-release-replay.txt"
"$repo/verify-release" "$bundle" "$version" "$digest" --replay "$replay_target" >"$replay_output"
grep -Fq 'conformance: canonical and distinct Proof identities agree' "$replay_output"
grep -Fq 'conformance: clean independent cold replay reproduces every content identity and ordered Corpus Root' "$replay_output"
grep -Fq 'conformance: hostile Proof bytes rejected identically' "$replay_output"
grep -Fq "conformance: Checker Contract candidate identity=1432546f23540c788088e2c5a0bd6ba9adb6eaa72db0cd1200dbd3f2498e1b65 Foundation Root=522b9bd8f0461e1db27dfa301c299628676893e67afe9615b38275ceb16cd17e" "$replay_output"
grep -Fq "VERIFIED version=$version digest=$digest targets=darwin-arm64,linux-arm64" "$replay_output"

fetched="$build_dir/fetched-release"
fetched_output=$(
  "$repo/release" fetch \
    --registry "$registry" \
    --version "$version" \
    --digest "$digest" \
    --destination "$fetched"
)
[ "$fetched_output" = "FETCHED version=$version digest=$digest path=$fetched" ]
"$repo/verify-release" "$fetched" "$version" "$digest" >/dev/null

if "$repo/release" fetch --registry "$registry" --version "$version" --digest "$digest" --destination "$fetched" >"$build_dir/refetch.txt" 2>&1; then
  printf '%s\n' 'fetch overwrote an existing immutable destination' >&2
  exit 1
fi
grep -Fq 'fetch destination already exists' "$build_dir/refetch.txt"

wrong_digest="sha256:$(printf '%064d' 0)"
if "$repo/release" fetch --registry "$registry" --version "$version" --digest "$wrong_digest" --destination "$build_dir/wrong-release" >"$build_dir/wrong-fetch.txt" 2>&1; then
  printf '%s\n' 'fetch resolved an undeclared digest' >&2
  exit 1
fi
grep -Fq 'immutable release does not exist' "$build_dir/wrong-fetch.txt"

[ "$(state "$lock")" = "$lock_before" ]
[ "$(state "$head")" = "$head_before" ]

printf '%s\n' 'release: versioned Required Checker bundle records immutable compatibility inputs without platform adoption'
