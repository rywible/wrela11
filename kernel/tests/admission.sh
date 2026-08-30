#!/bin/sh
set -eu

repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
build_dir=$1
rust_checker=$2
go_checker=$3
coverage_log="$build_dir/admission-executed-ids.txt"
: >"$coverage_log"
state="$build_dir/corpus.state"
candidate="$build_dir/admission-golden.proof"
xxd -r -p "$repo/testdata/golden.hex" >"$candidate"
alternate="$build_dir/admission-alternate.proof"
xxd -r -p "$repo/testdata/alternate-proof.hex" >"$alternate"

"$repo/corpus-admit" init "$state"
genesis='sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
if [ "$("$repo/corpus-admit" checkpoint "$state")" != "$genesis" ]; then
  printf '%s\n' 'canonical genesis checkpoint mismatch' >&2
  exit 1
fi

output=$(WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-admit" admit "$state" "$candidate")
expected='ADMITTED claim=8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c proof=52178d03bbfc257c65ad3ecd942200d3bdc99d3adfb43bb4a3387f1850453282 checkpoint=sha256:1:59e2662fb8e717ed7c3744c645a3c25ec218bbdc61b33ca5dcf70eb0f8fe3adc'
if [ "$output" != "$expected" ]; then printf 'unexpected admission result: %s\n' "$output" >&2; exit 1; fi

checkpoint=$("$repo/corpus-admit" checkpoint "$state")
if [ "$checkpoint" != 'sha256:1:59e2662fb8e717ed7c3744c645a3c25ec218bbdc61b33ca5dcf70eb0f8fe3adc' ]; then exit 1; fi
printf '%s\n' 'conformance: unanimous Checker agreement atomically advances the Corpus Root'

assert_stale_root_rejects() {
  checker=$1
  status=0
  result=$("$checker" --propose "$candidate" "$state" "$genesis") || status=$?
  if [ "$status" -eq 0 ] || [ "$result" != REJECT ]; then
    printf '%s accepted a stale prior Corpus Root\n' "$checker" >&2
    exit 1
  fi
}
assert_stale_root_rejects "$rust_checker"
assert_stale_root_rejects "$go_checker"
printf '%s\n' 'conformance: each Required Checker validates the exact prior Corpus Root'

double="$repo/tests/admission-checker-double.py"
for mode in reject crash malformed identity-mismatch root-mismatch timeout mutate-candidate state-sabotage sibling-sabotage raw80 raw81; do
  link="$build_dir/$mode"
  ln -s "$double" "$link"
done

assert_preserved() {
  label=$1
  first=$2
  second=$3
  expected_kind=$4
  before="$build_dir/$label.before"
  cp "$state" "$before"
  status=0
  result=$(WRELA_DOUBLE_REAL="$rust_checker" WRELA_RUST_CHECKER="$first" WRELA_GO_CHECKER="$second" \
    WRELA_CHECKER_TIMEOUT=0.5 "$repo/corpus-admit" admit "$state" "$candidate" 2>&1) || status=$?
  if [ "$status" -eq 0 ] || ! printf '%s\n' "$result" | grep -q "^$expected_kind"; then
    printf '%s was not reported honestly: status=%s result=%s\n' "$label" "$status" "$result" >&2
    exit 1
  fi
  if ! cmp -s "$before" "$state"; then
    printf '%s changed Certified Corpus State\n' "$label" >&2
    exit 1
  fi
}

assert_preserved rejection "$build_dir/reject" "$build_dir/reject" FAILURE
assert_preserved crash "$build_dir/crash" "$build_dir/crash" FAILURE
assert_preserved malformed "$build_dir/malformed" "$build_dir/malformed" FAILURE
assert_preserved one-reject "$rust_checker" "$build_dir/reject" 'CHECKER DIVERGENCE'
assert_preserved one-crash "$rust_checker" "$build_dir/crash" 'CHECKER DIVERGENCE'
assert_preserved timeout "$rust_checker" "$build_dir/timeout" 'CHECKER DIVERGENCE'
assert_preserved identity-mismatch "$rust_checker" "$build_dir/identity-mismatch" 'CHECKER DIVERGENCE'
assert_preserved root-mismatch "$rust_checker" "$build_dir/root-mismatch" 'CHECKER DIVERGENCE'
assert_preserved reverse-authority "$build_dir/root-mismatch" "$go_checker" 'CHECKER DIVERGENCE'
assert_preserved state-snapshot-sabotage "$build_dir/state-sabotage" "$go_checker" 'CHECKER DIVERGENCE'
assert_preserved sibling-snapshot-sabotage "$build_dir/sibling-sabotage" "$go_checker" 'CHECKER DIVERGENCE'
invalid_candidate="$build_dir/invalid-admission.proof"
xxd -r -p "$repo/testdata/reject-invalid-proof.hex" >"$invalid_candidate"
saved_candidate=$candidate
candidate=$invalid_candidate
assert_preserved actual-checker-rejection "$rust_checker" "$go_checker" FAILURE
candidate=$saved_candidate
printf '%s\n' \
  admission.both-reject \
  admission.process-crash \
  admission.process-timeout \
  admission.malformed-response \
  admission.checker-divergence >>"$coverage_log"
printf '%s\n' 'conformance: rejection, crash, timeout, malformed output, and disagreement preserve prior state byte-for-byte'
printf '%s\n' 'conformance: controlled divergence never selects either Required Checker as authoritative'
printf '%s\n' 'conformance: each Checker uses a cleaned unpredictable snapshot location with controlled tamper failure'

snapshot_state="$build_dir/candidate-snapshot.state"
"$repo/corpus-admit" init "$snapshot_state"
snapshot_output=$(WRELA_DOUBLE_REAL="$rust_checker" WRELA_LIVE_CANDIDATE="$candidate" \
  WRELA_ALTERNATE_CANDIDATE="$alternate" WRELA_RUST_CHECKER="$build_dir/mutate-candidate" \
  WRELA_GO_CHECKER="$go_checker" "$repo/corpus-admit" admit "$snapshot_state" "$candidate")
case "$snapshot_output" in *'proof=52178d03bbfc257c65ad3ecd942200d3bdc99d3adfb43bb4a3387f1850453282'*) ;; *)
  printf 'candidate A-B-A mutation crossed the snapshot boundary: %s\n' "$snapshot_output" >&2; exit 1;;
esac
printf '%s\n' 'conformance: coordinator-owned snapshots prevent candidate A-B-A substitution'

raw_status=0
raw_result=$(WRELA_RUST_CHECKER="$build_dir/raw80" WRELA_GO_CHECKER="$build_dir/raw81" \
  "$repo/corpus-admit" admit "$snapshot_state" "$candidate") || raw_status=$?
if [ "$raw_status" -ne 2 ] || ! printf '%s\n' "$raw_result" | grep -q '^CHECKER DIVERGENCE'; then
  printf 'distinct invalid raw Checker bytes were not divergence: %s\n' "$raw_result" >&2; exit 1
fi
printf '%s\n' 'conformance: raw Checker output bytes are compared before canonical ASCII parsing'

# Each process must receive the same candidate path and exact prior checkpoint.
ln -s "$double" "$build_dir/rust-spy"
ln -s "$double" "$build_dir/go-spy"
spy_state="$build_dir/spy.state"
"$repo/corpus-admit" init "$spy_state"
WRELA_DOUBLE_REAL="$rust_checker" WRELA_SPY_LOG="$build_dir/spy.log" \
  WRELA_LIVE_CANDIDATE="$candidate" WRELA_LIVE_STATE="$spy_state" \
  WRELA_RUST_CHECKER="$build_dir/rust-spy" WRELA_GO_CHECKER="$build_dir/go-spy" \
  "$repo/corpus-admit" admit "$spy_state" "$candidate" >/dev/null
if [ "$(wc -l <"$build_dir/spy.log" | tr -d ' ')" -ne 2 ] || \
   [ "$(cut -d' ' -f2- "$build_dir/spy.log" | sort -u | wc -l | tr -d ' ')" -ne 1 ]; then
  printf '%s\n' 'Required Checkers did not receive identical admission inputs' >&2
  exit 1
fi
printf '%s\n' 'conformance: separate Required Checker processes receive the exact same candidate and prior Corpus Root'

concurrent_state="$build_dir/concurrent.state"
"$repo/corpus-admit" init "$concurrent_state"
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-admit" admit "$concurrent_state" "$candidate" >"$build_dir/concurrent-one.out" &
first_pid=$!
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-admit" admit "$concurrent_state" "$alternate" >"$build_dir/concurrent-two.out" &
second_pid=$!
wait "$first_pid"
wait "$second_pid"
concurrent_root=$("$repo/corpus-admit" checkpoint "$concurrent_state")
case "$concurrent_root" in
  sha256:2:a7ea9ad3a6c8c3dc50e304bbf48031d26ad98298216b325db26e5ec83e23a49e|sha256:2:d31b28d8d92efdb4814662cdc24317bad27f5f73a92c4341087bd7acd138ab13) ;;
  *) printf 'concurrent Corpus Admissions lost, duplicated, or swapped content: %s\n' "$concurrent_root" >&2; exit 1;;
esac
if ! grep -q 'proof=52178d03bbfc257c65ad3ecd942200d3bdc99d3adfb43bb4a3387f1850453282' "$build_dir/concurrent-one.out" || \
   ! grep -q 'proof=f2e0eab969b5b7465d54c4d353caef276fa3f4196ec178676f2f1152279368d5' "$build_dir/concurrent-two.out"; then
  printf '%s\n' 'concurrent admission outputs did not retain both candidate identities' >&2; exit 1
fi
printf '%s\n' 'conformance: concurrent Corpus Admissions serialize without a partial or lost commit'

state_ab="$build_dir/history-ab.state"
state_ba="$build_dir/history-ba.state"
"$repo/corpus-admit" init "$state_ab"
"$repo/corpus-admit" init "$state_ba"
ab_first=$(WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-admit" admit "$state_ab" "$candidate")
ab_second=$(WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-admit" admit "$state_ab" "$alternate")
ba_first=$(WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-admit" admit "$state_ba" "$alternate")
ba_second=$(WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-admit" admit "$state_ba" "$candidate")
for result in "$ab_first" "$ba_second"; do case "$result" in *'claim=8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c proof=52178d03bbfc257c65ad3ecd942200d3bdc99d3adfb43bb4a3387f1850453282'*) ;; *) exit 1;; esac; done
for result in "$ab_second" "$ba_first"; do case "$result" in *'claim=8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c proof=f2e0eab969b5b7465d54c4d353caef276fa3f4196ec178676f2f1152279368d5'*) ;; *) exit 1;; esac; done
root_ab=$("$repo/corpus-admit" checkpoint "$state_ab")
root_ba=$("$repo/corpus-admit" checkpoint "$state_ba")
if [ "$root_ab" != 'sha256:2:a7ea9ad3a6c8c3dc50e304bbf48031d26ad98298216b325db26e5ec83e23a49e' ] || \
   [ "$root_ba" != 'sha256:2:d31b28d8d92efdb4814662cdc24317bad27f5f73a92c4341087bd7acd138ab13' ]; then
  printf 'unexpected ordered history roots: ab=%s ba=%s\n' "$root_ab" "$root_ba" >&2
  exit 1
fi
printf '%s\n' 'conformance: content identities are order-independent while Corpus Roots commit to ordered history'

alias_target="$build_dir/alias-target.state"
"$repo/corpus-admit" init "$alias_target"
cp "$alias_target" "$build_dir/alias.before"
ln -s "$alias_target" "$build_dir/symlink.state"
ln "$alias_target" "$build_dir/hardlink.state"
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-admit" admit "$build_dir/symlink.state" "$candidate" >/dev/null 2>&1 &
symlink_pid=$!
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-admit" admit "$build_dir/hardlink.state" "$candidate" >/dev/null 2>&1 &
hardlink_pid=$!
symlink_status=0; wait "$symlink_pid" || symlink_status=$?
hardlink_status=0; wait "$hardlink_pid" || hardlink_status=$?
if [ "$symlink_status" -eq 0 ] || [ "$hardlink_status" -eq 0 ] || ! cmp -s "$build_dir/alias.before" "$alias_target"; then
  printf '%s\n' 'concurrent aliased Certified Corpus State was admitted or mutated' >&2; exit 1
fi
printf '%s\n' 'conformance: symlink and hard-link state aliases reject without mutating live state'

mkdir -p "$build_dir/canonical-parent/inner"
parent_state="$build_dir/canonical-parent/inner/state"
"$repo/corpus-admit" init "$parent_state"
ln -s "$build_dir/canonical-parent/inner" "$build_dir/parent-link"
parent_alias="$build_dir/parent-link/../inner/state"
canonical_status=0
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-admit" admit "$parent_state" "$candidate" >"$build_dir/canonical-parent.out" 2>&1 &
canonical_pid=$!
alias_status=0
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-admit" admit "$parent_alias" "$alternate" >"$build_dir/canonical-alias.out" 2>&1 &
alias_pid=$!
wait "$canonical_pid" || canonical_status=$?
wait "$alias_pid" || alias_status=$?
parent_root=$("$repo/corpus-admit" checkpoint "$parent_state")
if [ "$canonical_status" -ne 0 ] || [ "$alias_status" -ne 0 ]; then
  printf 'symlink-parent/.. alias did not share canonical serialization: canonical=%s alias=%s\n' "$canonical_status" "$alias_status" >&2; exit 1
fi
case "$parent_root" in
  sha256:2:a7ea9ad3a6c8c3dc50e304bbf48031d26ad98298216b325db26e5ec83e23a49e|sha256:2:d31b28d8d92efdb4814662cdc24317bad27f5f73a92c4341087bd7acd138ab13) ;;
  *) printf 'symlink-parent/.. alias lost an update: %s\n' "$parent_root" >&2; exit 1;;
esac
if ! grep -q 'proof=52178d03bbfc257c65ad3ecd942200d3bdc99d3adfb43bb4a3387f1850453282' "$build_dir/canonical-parent.out" || \
   ! grep -q 'proof=f2e0eab969b5b7465d54c4d353caef276fa3f4196ec178676f2f1152279368d5' "$build_dir/canonical-alias.out"; then
  printf '%s\n' 'canonical alias concurrency did not retain both candidate identities' >&2; exit 1
fi
printf '%s\n' 'conformance: symlink-parent and dot-dot state aliases cannot bypass canonical locking'

frontier_state="$build_dir/frontier.state"
"$repo/corpus-admit" init "$frontier_state"
while IFS="	" read -r expected_size expected_checkpoint; do
  actual_size=$(wc -c <"$frontier_state" | tr -d ' ')
  actual_checkpoint=$("$repo/corpus-admit" checkpoint "$frontier_state")
  if [ "$actual_size" -ne "$expected_size" ] || [ "$actual_checkpoint" != "$expected_checkpoint" ]; then
    printf 'compact frontier vector mismatch: expected=%s/%s actual=%s/%s\n' "$expected_size" "$expected_checkpoint" "$actual_size" "$actual_checkpoint" >&2; exit 1
  fi
  [ "$(printf '%s' "$expected_checkpoint" | cut -d: -f2)" = 8 ] && break
  WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
    "$repo/corpus-admit" admit "$frontier_state" "$candidate" >/dev/null
done <"$repo/testdata/f0-05-frontier.tsv"
printf '%s\n' 'conformance: canonical state stores only the logarithmic RFC 9162 compact frontier'

large_state="$build_dir/large-frontier.state"
python3 "$repo/tests/generate-f0-05-large-frontier.py" "$large_state"
if [ "$(wc -c <"$large_state" | tr -d ' ')" -ne 2132 ] || \
   [ "$("$repo/corpus-admit" checkpoint "$large_state")" != 'sha256:9223372036854775807:adbb778a1026ca556873d9d9277c0deed01427c6482960face7f6289ad4407b2' ]; then
  printf '%s\n' 'large compact-frontier worked vector rejected' >&2; exit 1
fi
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-admit" admit "$large_state" "$candidate" >/dev/null
if [ "$(wc -c <"$large_state" | tr -d ' ')" -ne 86 ] || \
   [ "$("$repo/corpus-admit" checkpoint "$large_state")" != 'sha256:9223372036854775808:66dececf93baa73349f85a50e2600855032e0024bd648d51172b3be18a09d824' ]; then
  printf '%s\n' 'large-history append did work proportional to prior leaves' >&2; exit 1
fi
printf '%s\n' 'conformance: large-history admission reads and updates only O(log leaf-count) frontier state'
