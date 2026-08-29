#!/bin/sh
set -eu

repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
build_dir=$1
rust_checker=$2
go_checker=$3
store="$build_dir/persistent-corpus"
golden="$build_dir/persistence-golden.proof"
xxd -r -p "$repo/testdata/golden.hex" >"$golden"

WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-store" init "$store"
result=$(WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-store" admit "$store" "$golden")
expected='ADMITTED claim=8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c proof=52178d03bbfc257c65ad3ecd942200d3bdc99d3adfb43bb4a3387f1850453282 checkpoint=sha256:1:0f482b0a74d71ddbc68a7278737b26269374c8544eb3ad47c608850e9584bb07'
[ "$result" = "$expected" ]
for checker in rust go; do
  test -f "$store/current/$checker/journal"
  test -f "$store/current/$checker/nodes/8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c"
  test -f "$store/current/$checker/proofs/52178d03bbfc257c65ad3ecd942200d3bdc99d3adfb43bb4a3387f1850453282"
done
if [ "$store/current/rust/journal" -ef "$store/current/go/journal" ] || \
   [ "$store/current/rust/nodes/8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c" -ef "$store/current/go/nodes/8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c" ]; then
  printf '%s\n' 'Required Checker stores share canonical files' >&2; exit 1
fi
[ "$("$repo/corpus-store" checkpoint "$store")" = 'sha256:1:0f482b0a74d71ddbc68a7278737b26269374c8544eb3ad47c608850e9584bb07' ]
printf '%s\n' 'conformance: each Required Checker independently persists canonical nodes and ordered Acceptance Journal state'

vectors="$build_dir/persistence-vectors"
python3 "$repo/tests/generate-f0-04-vectors.py" "$vectors"
warm_store="$build_dir/warm-corpus"
"$repo/corpus-store" init "$warm_store"
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-store" admit "$warm_store" "$vectors/accept-reuse-accepted-claim.corpus" >/dev/null
warm=$(WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-store" validate "$warm_store" "$vectors/accept-changed-dependency-changes-claim-identity.candidate")
case "$warm" in
  'ACCEPT claim=20d7568179b98f146bbee4360ee4e2a20d16b7cc7daf718db8da8bb24de14c8a proof=d606d5aae0022402915f83bd83a42e0821ab12e0210a6f26e1d9f0e58fd94035 mode=warm dependency_reads=1 proof_replays=0 corpus_nodes_loaded=1') ;;
  *) printf 'warm lazy validation was not observable: %s\n' "$warm" >&2; exit 1 ;;
esac
printf '%s\n' 'conformance: warm restart validates a new dependent Proof by lazy stored dependency reads without replaying old Proof Tapes'
warm_replay="$build_dir/warm-replay"
warm_cold=$(WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-store" replay "$warm_store" "$warm_replay")
case "$warm_cold" in
  REPLAYED\ admissions=1\ identities=4\ checkpoint=*\ mode=cold\ proof_replays=2\ corpus_nodes_loaded=2) ;;
  *) printf 'corpus-aware cold replay was not observable: %s\n' "$warm_cold" >&2; exit 1 ;;
esac
[ "$("$repo/corpus-store" checkpoint "$warm_replay")" = "$("$repo/corpus-store" checkpoint "$warm_store")" ]
for checker in rust go; do
  diff -r "$warm_store/current/$checker/nodes" "$warm_replay/current/$checker/nodes"
  diff -r "$warm_store/current/$checker/proofs" "$warm_replay/current/$checker/proofs"
done
printf '%s\n' 'conformance: cold replay reconstructs corpus-aware admissions and their retained dependency evidence'

derived_store="$build_dir/derived-store"
"$repo/corpus-store" init "$derived_store"
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-store" admit "$derived_store" "$vectors/accept-derived-object-after-certification.corpus" >/dev/null
derived_warm=$(WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-store" validate "$derived_store" "$vectors/accept-derived-object-after-certification.candidate")
[ "$derived_warm" = 'ACCEPT claim=2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa proof=273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c mode=warm dependency_reads=2 proof_replays=0 corpus_nodes_loaded=2' ]
derived_replay="$build_dir/derived-replay"
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-store" replay "$derived_store" "$derived_replay" >/dev/null
[ "$("$repo/corpus-store" checkpoint "$derived_replay")" = "$("$repo/corpus-store" checkpoint "$derived_store")" ]
printf '%s\n' 'conformance: certified Derived Objects persist, reuse lazily, and cold-replay without becoming journal authority'

replay_source="$build_dir/replay-source"
replay_dest="$build_dir/replay-dest"
"$repo/corpus-store" init "$replay_source"
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-store" admit "$replay_source" "$golden" >/dev/null
alternate="$build_dir/persistence-alternate.proof"
xxd -r -p "$repo/testdata/alternate-proof.hex" >"$alternate"
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-store" admit "$replay_source" "$alternate" >/dev/null
cold=$(WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-store" replay "$replay_source" "$replay_dest")
[ "$cold" = 'REPLAYED admissions=2 identities=3 checkpoint=sha256:2:65af7c9ceafd0a9d2fd29fa02ef4785f793f8f8db32781732f60c53f75df8a87 mode=cold proof_replays=2 corpus_nodes_loaded=2' ]
[ "$("$repo/corpus-store" checkpoint "$replay_dest")" = "$("$repo/corpus-store" checkpoint "$replay_source")" ]
for checker in rust go; do
  diff -r "$replay_source/current/$checker/nodes" "$replay_dest/current/$checker/nodes"
  diff -r "$replay_source/current/$checker/proofs" "$replay_dest/current/$checker/proofs"
done
printf '%s\n' 'conformance: clean independent cold replay reproduces every content identity and ordered Corpus Root'

atomic="$build_dir/atomic-store"
"$repo/corpus-store" init "$atomic"
before=$("$repo/corpus-store" checkpoint "$atomic")
status=0
WRELA_STORE_INTERRUPT=before WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-store" admit "$atomic" "$golden" >/dev/null 2>&1 || status=$?
[ "$status" -ne 0 ] && [ "$("$repo/corpus-store" checkpoint "$atomic")" = "$before" ]
status=0
WRELA_STORE_INTERRUPT=after WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-store" admit "$atomic" "$golden" >/dev/null 2>&1 || status=$?
[ "$status" -ne 0 ]
[ "$("$repo/corpus-store" checkpoint "$atomic")" = 'sha256:1:0f482b0a74d71ddbc68a7278737b26269374c8544eb3ad47c608850e9584bb07' ]
printf '%s\n' 'conformance: interruption before commit exposes the prior state and interruption after commit exposes the complete new state'

assert_store_rejects() {
  label=$1
  store=$2
  if "$repo/corpus-store" checkpoint "$store" >/dev/null 2>&1; then
    printf 'store accepted %s\n' "$label" >&2; exit 1
  fi
}
for mutation in corrupt truncated reordered stale; do
  broken="$build_dir/journal-$mutation"
  cp -R "$replay_source" "$broken"
  rm "$broken/current"
  ln -s generation-00000000000000000002 "$broken/current"
  python3 - "$broken" "$mutation" <<'PY'
import os, sys
root, mutation = sys.argv[1:]
for checker in ('rust', 'go'):
    view = os.path.join(root, 'current', checker)
    journal = os.path.join(view, 'journal')
    data = bytearray(open(journal, 'rb').read())
    if mutation == 'corrupt': data[20] ^= 1
    elif mutation == 'truncated': data = data[:-1]
    elif mutation == 'reordered': data[15:79], data[79:143] = data[79:143], data[15:79]
    elif mutation == 'stale':
        prior = os.path.join(root, 'generation-00000000000000000001', checker, 'state')
        open(os.path.join(view, 'state'), 'wb').write(open(prior, 'rb').read())
        continue
    open(journal, 'wb').write(data)
PY
  assert_store_rejects "$mutation Acceptance Journal" "$broken"
done
printf '%s\n' 'conformance: corrupt, truncated, reordered, and stale journal state rejects before dependency authorization'

auth_corrupt="$build_dir/auth-corrupt"
cp -R "$warm_store" "$auth_corrupt"
python3 - "$auth_corrupt" <<'PY'
import os, sys
for checker in ('rust', 'go'):
    path = os.path.join(sys.argv[1], 'current', checker, 'journal')
    data = bytearray(open(path, 'rb').read()); data[-1] ^= 1
    open(path, 'wb').write(data)
PY
if WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
   "$repo/corpus-store" validate "$auth_corrupt" "$vectors/accept-changed-dependency-changes-claim-identity.candidate" >/dev/null 2>&1; then
  printf '%s\n' 'corrupt journal authorized a stored dependency' >&2; exit 1
fi
printf '%s\n' 'conformance: both Required Checkers authenticate persisted Claim reuse against the exact journal root'

rebuild="$build_dir/rebuild-store"
cp -R "$replay_source" "$rebuild"
rm "$rebuild/current"
ln -s generation-00000000000000000002 "$rebuild/current"
for checker in rust go; do
  rm "$rebuild/current/$checker/state"
  mkdir "$rebuild/current/$checker/cache"
  printf stale >"$rebuild/current/$checker/cache/index"
done
rebuilt=$("$repo/corpus-store" rebuild "$rebuild")
[ "$rebuilt" = 'REBUILT checkpoint=sha256:2:65af7c9ceafd0a9d2fd29fa02ef4785f793f8f8db32781732f60c53f75df8a87 caches=discarded' ]
[ "$("$repo/corpus-store" checkpoint "$rebuild")" = "$("$repo/corpus-store" checkpoint "$replay_source")" ]
printf '%s\n' 'conformance: indexes, offsets, Merkle tiles, compact frontier, and caches are deletable and rebuildable without identity or root changes'
