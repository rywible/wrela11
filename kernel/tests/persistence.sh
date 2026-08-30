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
expected='ADMITTED claim=8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c proof=52178d03bbfc257c65ad3ecd942200d3bdc99d3adfb43bb4a3387f1850453282 checkpoint=sha256:1:59e2662fb8e717ed7c3744c645a3c25ec218bbdc61b33ca5dcf70eb0f8fe3adc'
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
[ "$("$repo/corpus-store" checkpoint "$store")" = 'sha256:1:59e2662fb8e717ed7c3744c645a3c25ec218bbdc61b33ca5dcf70eb0f8fe3adc' ]
printf '%s\n' 'conformance: each Required Checker independently persists canonical nodes and ordered Acceptance Journal state'

vectors="$build_dir/persistence-vectors"
python3 "$repo/tests/generate-f0-04-vectors.py" "$vectors"
warm_store="$build_dir/warm-corpus"
"$repo/corpus-store" init "$warm_store"
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-store" admit "$warm_store" "$golden" >/dev/null
base_warm=$(WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-store" validate "$warm_store" "$vectors/accept-reuse-accepted-claim.candidate")
[ "$base_warm" = 'ACCEPT claim=90411cacd11db377f4632b0fdec5e999c0eff966e67a127ec7541eddecfd2be3 proof=3117e12a22ed5a5c724ccfa01547de4c951b3e2a58bfc85dd3609dc904f87521 mode=warm dependency_reads=1 proof_replays=0 corpus_nodes_loaded=1' ]
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" \
  "$repo/corpus-store" admit "$warm_store" "$vectors/accept-reuse-accepted-claim.candidate" >/dev/null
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
  REPLAYED\ admissions=2\ identities=5\ checkpoint=*\ mode=cold\ proof_replays=2\ corpus_nodes_loaded=2) ;;
  *) printf 'corpus-aware cold replay was not observable: %s\n' "$warm_cold" >&2; exit 1 ;;
esac
[ "$("$repo/corpus-store" checkpoint "$warm_replay")" = "$("$repo/corpus-store" checkpoint "$warm_store")" ]
for checker in rust go; do
  diff -r "$warm_store/current/$checker/nodes" "$warm_replay/current/$checker/nodes"
  diff -r "$warm_store/current/$checker/proofs" "$warm_replay/current/$checker/proofs"
done
printf '%s\n' 'conformance: cold replay reconstructs corpus-aware admissions and their retained dependency evidence'

object_store="$build_dir/object-corpus"
"$repo/corpus-store" init "$object_store"
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-store" admit "$object_store" "$vectors/unique-foundation.proof" >/dev/null
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-store" admit "$object_store" "$vectors/accept-derived-object-after-certification.corpus" >/dev/null
for checker in rust go; do
  test -f "$object_store/current/$checker/nodes/6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032"
done
object_warm=$(WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-store" validate "$object_store" "$vectors/accept-derived-object-after-certification.candidate")
case "$object_warm" in
  'ACCEPT claim=2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa proof=273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c mode=warm dependency_reads=1 proof_replays=0 corpus_nodes_loaded=1') ;;
  *) printf 'persisted Derived Object was not reusable lazily: %s\n' "$object_warm" >&2; exit 1 ;;
esac
object_replay="$build_dir/object-replay"
object_cold=$(WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-store" replay "$object_store" "$object_replay")
case "$object_cold" in REPLAYED\ admissions=2\ identities=6\ checkpoint=*\ mode=cold\ proof_replays=2\ corpus_nodes_loaded=2) ;; *) printf 'Derived Object replay failed: %s\n' "$object_cold" >&2; exit 1;; esac
printf '%s\n' 'regression: canonical Claims and certified Derived Objects persist and remain lazily reusable'

unused_object_store="$build_dir/unused-object-corpus"
"$repo/corpus-store" init "$unused_object_store"
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-store" admit "$unused_object_store" "$vectors/unique-foundation.proof" >/dev/null
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-store" admit "$unused_object_store" "$vectors/accept-unused-certified-object.corpus" >/dev/null
for checker in rust go; do
  test ! -e "$unused_object_store/current/$checker/nodes/6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032"
done
printf '%s\n' 'regression: unused available Derived Objects do not enter Certified Corpus State'

replay_source="$build_dir/replay-source"
replay_dest="$build_dir/replay-dest"
"$repo/corpus-store" init "$replay_source"
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-store" admit "$replay_source" "$golden" >/dev/null
alternate="$build_dir/persistence-alternate.proof"
xxd -r -p "$repo/testdata/alternate-proof.hex" >"$alternate"
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-store" admit "$replay_source" "$alternate" >/dev/null
cold=$(WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-store" replay "$replay_source" "$replay_dest")
[ "$cold" = 'REPLAYED admissions=2 identities=4 checkpoint=sha256:2:a7ea9ad3a6c8c3dc50e304bbf48031d26ad98298216b325db26e5ec83e23a49e mode=cold proof_replays=2 corpus_nodes_loaded=2' ]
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
[ "$("$repo/corpus-store" checkpoint "$atomic")" = 'sha256:1:59e2662fb8e717ed7c3744c645a3c25ec218bbdc61b33ca5dcf70eb0f8fe3adc' ]
printf '%s\n' 'conformance: interruption before commit exposes the prior state and interruption after commit exposes the complete new state'

alias_parent="$build_dir/persistent-real-parent"
alternate="$build_dir/persistence-alternate.proof"
xxd -r -p "$repo/testdata/alternate-proof.hex" >"$alternate"
mkdir "$alias_parent"
ln -s "$alias_parent" "$build_dir/persistent-parent-link"
alias_store="$alias_parent/store"
alias_spelling="$build_dir/persistent-parent-link/../persistent-real-parent/store"
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-store" init "$alias_store"
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-store" admit "$alias_store" "$golden" >"$build_dir/alias-a" & alias_a=$!
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-store" admit "$alias_spelling" "$alternate" >"$build_dir/alias-b" & alias_b=$!
wait "$alias_a"; wait "$alias_b"
case "$("$repo/corpus-store" checkpoint "$alias_store")" in sha256:2:*) ;; *) printf '%s\n' 'canonical store aliases acquired independent locks' >&2; exit 1;; esac
ln "$alias_store/.lock" "$alias_store/.lock-alias"
if "$repo/corpus-store" checkpoint "$alias_store" >/dev/null 2>&1; then printf '%s\n' 'hard-linked persistent lock was accepted' >&2; exit 1; fi
rm "$alias_store/.lock-alias"
mv "$alias_store/.lock" "$alias_store/.lock-real"
ln -s .lock-real "$alias_store/.lock"
if "$repo/corpus-store" checkpoint "$alias_store" >/dev/null 2>&1; then printf '%s\n' 'symbolic persistent lock was accepted' >&2; exit 1; fi
rm "$alias_store/.lock"; mv "$alias_store/.lock-real" "$alias_store/.lock"
printf '%s\n' 'regression: resolved persistent-store aliases share one lock and non-unique lock inodes reject'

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
  python3 - "$broken" "$mutation" <<'PY'
import os, sys
root, mutation = sys.argv[1:]
for checker in ('rust', 'go'):
    view = os.path.join(root, 'current', checker)
    journal = os.path.join(view, 'journal')
    data = bytearray(open(journal, 'rb').read())
    first_end = 83 + int.from_bytes(data[79:83], 'big')
    if mutation == 'corrupt': data[first_end + 5] ^= 1
    elif mutation == 'truncated': data = data[:-1]
    elif mutation == 'reordered':
        second_end = first_end + 68 + int.from_bytes(data[first_end+64:first_end+68], 'big')
        data[15:second_end] = data[first_end:second_end] + data[15:first_end]
    elif mutation == 'stale':
        generations = sorted(name for name in os.listdir(root) if name.startswith('generation-'))
        prior = os.path.join(root, generations[-2], checker, 'state')
        open(os.path.join(view, 'state'), 'wb').write(open(prior, 'rb').read())
        continue
    open(journal, 'wb').write(data)
PY
  assert_store_rejects "$mutation Acceptance Journal" "$broken"
done
printf '%s\n' 'conformance: corrupt, truncated, reordered, and stale journal state rejects before dependency authorization'
for mutation in corrupt reordered; do
  if "$repo/corpus-store" admit "$build_dir/journal-$mutation" "$alternate" >/dev/null 2>&1; then
    printf 'store extended a %s journal\n' "$mutation" >&2; exit 1
  fi
done
printf '%s\n' 'regression: same-length changed or reordered journals reject before compact-frontier extension'
for mutation in corrupt reordered; do
  if "$repo/corpus-store" validate "$build_dir/journal-$mutation" "$vectors/accept-reuse-accepted-claim.candidate" >/dev/null 2>&1; then
    printf 'a %s journal authorized a dependency\n' "$mutation" >&2; exit 1
  fi
done
printf '%s\n' 'regression: changed and reordered relevant journal records reject before dependency authorization'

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

index_corrupt="$build_dir/index-corrupt"
cp -R "$warm_store" "$index_corrupt"
for checker in rust go; do
  index="$index_corrupt/current/$checker/indexes/fed40025d74a3174b4d1a13a70c7a75b6f67e75264e24e441c8c855a3eff31e1"
  python3 - "$index" <<'PY'
import sys
p=sys.argv[1]; data=bytearray(open(p,'rb').read()); data[-2] ^= 1; open(p,'wb').write(data)
PY
done
if "$repo/corpus-store" validate "$index_corrupt" "$vectors/accept-reuse-accepted-claim.candidate" >/dev/null 2>&1; then
  printf '%s\n' 'corrupt inclusion index authorized a dependency' >&2; exit 1
fi
printf '%s\n' 'regression: derived indexes and Merkle witnesses never authorize without a proof to the current root'

content_corrupt="$build_dir/content-corrupt"
cp -R "$object_store" "$content_corrupt"
for checker in rust go; do
  python3 - "$content_corrupt/current/$checker/nodes/6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032" <<'PY'
import sys
p=sys.argv[1]; data=bytearray(open(p,'rb').read()); data[-1]^=1; open(p,'wb').write(data)
PY
done
if "$repo/corpus-store" validate "$content_corrupt" "$vectors/accept-derived-object-after-certification.candidate" >/dev/null 2>&1; then
  printf '%s\n' 'address-mismatched canonical node authorized a dependency' >&2; exit 1
fi
printf '%s\n' 'regression: lazy dependency reads verify canonical content addresses before authorization'

rollback="$build_dir/stale-generation"
cp -R "$replay_source" "$rollback"
current_name=$(readlink "$rollback/current")
prior_name=$(find "$rollback" -maxdepth 1 -type d -name 'generation-*' -print | sort | tail -2 | head -1)
for checker in rust go; do
  rm -rf "$rollback/$current_name/$checker"
  cp -R "$prior_name/$checker" "$rollback/$current_name/$checker"
done
assert_store_rejects 'generation-N containing an older self-consistent state' "$rollback"
if "$repo/corpus-store" validate "$rollback" "$vectors/accept-reuse-accepted-claim.candidate" >/dev/null 2>&1; then printf '%s\n' 'stale generation authorized a dependency' >&2; exit 1; fi
printf '%s\n' 'regression: generation ordinal and root binding detects stale local rollback'

future="$build_dir/future-evidence"
cp -R "$warm_store" "$future"
python3 - "$future" <<'PY'
import hashlib, os, struct, sys
root=sys.argv[1]; current=os.readlink(os.path.join(root,'current')); generation=os.path.join(root,current)
def parse(data):
    count=int.from_bytes(data[7:15],'big'); at=15; out=[]
    for _ in range(count):
        n=int.from_bytes(data[at+64:at+68],'big'); end=at+68+n; out.append(bytes(data[at:end])); at=end
    return out
def leaf(entry):
    request=entry[68:]
    request_hash=hashlib.sha256(b'WRELA-CORPUS-REQUEST-V1\0'+request).digest()
    return hashlib.sha256(b'\0'+b'WRELA-CORPUS-ADMISSION-V1\0'+entry[:64]+request_hash).digest()
def append(count, frontier, item):
    level=0
    while count & (1<<level): item=hashlib.sha256(b'\1'+frontier.pop(level)+item).digest(); level+=1
    frontier[level]=item; return count+1
entries=parse(open(os.path.join(generation,'rust','journal'),'rb').read())[::-1]
frontier={}; count=0
for entry in entries: count=append(count,frontier,leaf(entry))
digest=None
for level in sorted(frontier): digest=frontier[level] if digest is None else hashlib.sha256(b'\1'+frontier[level]+digest).digest()
journal=b'WRAJ\0\1\1'+count.to_bytes(8,'big')+b''.join(entries)
payload=b'\1'+count.to_bytes(8,'big')+digest+bytes([len(frontier)])+b''.join(bytes([k])+frontier[k] for k in sorted(frontier))
state=b'WRCS\0\1\1'+len(payload).to_bytes(4,'big')+payload
checkpoint=f'sha256:{count}:{digest.hex()}'
for checker in ('rust','go'):
    view=os.path.join(generation,checker); open(os.path.join(view,'journal'),'wb').write(journal); open(os.path.join(view,'state'),'wb').write(state); open(os.path.join(view,'generation'),'w').write(f'{count}:{checkpoint}\n')
new=f'generation-{count:020d}-{digest.hex()}'; os.rename(generation,os.path.join(root,new)); os.unlink(os.path.join(root,'current')); os.symlink(new,os.path.join(root,'current'))
PY
if "$repo/corpus-store" replay "$future" "$build_dir/future-replay" >/dev/null 2>&1; then
  printf '%s\n' 'cold replay used future evidence' >&2; exit 1
fi
printf '%s\n' 'regression: cold replay validates each entry against only its earlier admitted dependencies'

rebuild="$build_dir/rebuild-store"
cp -R "$object_store" "$rebuild"
rebuild_checkpoint=$("$repo/corpus-store" checkpoint "$rebuild")
for checker in rust go; do
  test -f "$rebuild/current/$checker/authorizations/6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032"
  test -f "$rebuild/current/$checker/certifications/6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032"
  rm "$rebuild/current/$checker/state"
  for derived in records requests authorizations certifications indexes offsets tiles cache; do
    rm -rf "$rebuild/current/$checker/$derived"
  done
done
rebuilt=$("$repo/corpus-store" rebuild "$rebuild")
[ "$rebuilt" = "REBUILT checkpoint=$rebuild_checkpoint caches=discarded" ]
[ "$("$repo/corpus-store" checkpoint "$rebuild")" = "$rebuild_checkpoint" ]
WRELA_RUST_CHECKER="$rust_checker" WRELA_GO_CHECKER="$go_checker" "$repo/corpus-store" validate "$rebuild" "$vectors/accept-derived-object-after-certification.candidate" >/dev/null
printf '%s\n' 'conformance: records, requests, authorizations, certifications, indexes, offsets, Merkle tiles, frontier, and caches rebuild from canonical authority'

pinned_rebuild="$build_dir/pinned-rebuild"
cp -R "$replay_source" "$pinned_rebuild"
python3 - "$pinned_rebuild" <<'PY'
import os,sys
for checker in ('rust','go'):
    p=os.path.join(sys.argv[1],'current',checker,'journal');data=bytearray(open(p,'rb').read())
    first=83+int.from_bytes(data[79:83],'big'); second=first+68+int.from_bytes(data[first+64:first+68],'big')
    data[15:second]=data[first:second]+data[15:first];open(p,'wb').write(data)
PY
before_rebuild=$(find "$pinned_rebuild/current" -type f -exec shasum -a 256 {} \; | sort)
status=0
"$repo/corpus-store" rebuild "$pinned_rebuild" >/dev/null 2>&1 || status=$?
[ "$status" -ne 0 ]
after_rebuild=$(find "$pinned_rebuild/current" -type f -exec shasum -a 256 {} \; | sort)
[ "$before_rebuild" = "$after_rebuild" ]
[ "$(readlink "$pinned_rebuild/current")" = "$(readlink "$replay_source/current")" ]
[ "$(find "$pinned_rebuild" -maxdepth 1 -type d -name 'generation-*' | wc -l | tr -d ' ')" = "$(find "$replay_source" -maxdepth 1 -type d -name 'generation-*' | wc -l | tr -d ' ')" ]
printf '%s\n' 'regression: rebuild is pinned to the published source checkpoint and cannot publish a different valid root'

request_bound="$build_dir/request-bound"
cp -R "$warm_store" "$request_bound"
python3 - "$request_bound" <<'PY'
import hashlib,os,sys
for checker in ('rust','go'):
    view=os.path.join(sys.argv[1],'current',checker); journal=os.path.join(view,'journal');data=bytearray(open(journal,'rb').read())
    first=83+int.from_bytes(data[79:83],'big'); data[-1]^=1; open(journal,'wb').write(data)
    request=bytes(data[first+68:]); cached=hashlib.sha256(request).hexdigest()
    indexes=os.path.join(view,'indexes')
    for name in os.listdir(indexes):
        p=os.path.join(indexes,name)
        if not os.path.isfile(p): continue
        lines=open(p).read().splitlines(); parts=lines[0].split()
        if len(parts)==6 and parts[0]=='1': parts[5]=cached; open(p,'w').write(' '.join(parts)+'\n'+'\n'.join(lines[1:])+('\n' if len(lines)>1 else ''))
PY
if "$repo/corpus-store" validate "$request_bound" "$vectors/accept-changed-dependency-changes-claim-identity.candidate" >/dev/null 2>&1; then
  printf '%s\n' 'coordinated request/index corruption authorized a dependency' >&2; exit 1
fi
printf '%s\n' 'regression: Merkle leaves authenticate exact admitted request bytes independently of derived index hashes'

atomic_rebuild="$build_dir/atomic-rebuild"
cp -R "$object_store" "$atomic_rebuild"
old_pointer=$(readlink "$atomic_rebuild/current")
status=0
WRELA_STORE_INTERRUPT=before "$repo/corpus-store" rebuild "$atomic_rebuild" >/dev/null 2>&1 || status=$?
[ "$status" -ne 0 ] && [ "$(readlink "$atomic_rebuild/current")" = "$old_pointer" ] && [ "$("$repo/corpus-store" checkpoint "$atomic_rebuild")" = "$rebuild_checkpoint" ]
status=0
WRELA_STORE_INTERRUPT=after "$repo/corpus-store" rebuild "$atomic_rebuild" >/dev/null 2>&1 || status=$?
[ "$status" -ne 0 ] && [ "$("$repo/corpus-store" checkpoint "$atomic_rebuild")" = "$rebuild_checkpoint" ]
for checker in rust go; do test -f "$atomic_rebuild/current/$checker/indexes/6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032"; done
reader_log="$build_dir/rebuild-readers"
(i=0; while [ "$i" -lt 12 ]; do "$repo/corpus-store" checkpoint "$atomic_rebuild" >>"$reader_log"; i=$((i+1)); done) & readers=$!
"$repo/corpus-store" rebuild "$atomic_rebuild" >/dev/null
wait "$readers"
[ "$(sort -u "$reader_log")" = "$rebuild_checkpoint" ]

replay_before="$build_dir/replay-before-interrupt"
status=0
WRELA_STORE_INTERRUPT=before "$repo/corpus-store" replay "$object_store" "$replay_before" >/dev/null 2>&1 || status=$?
[ "$status" -ne 0 ] && [ ! -e "$replay_before/current" ]
replay_after="$build_dir/replay-after-interrupt"
status=0
WRELA_STORE_INTERRUPT=after "$repo/corpus-store" replay "$object_store" "$replay_after" >/dev/null 2>&1 || status=$?
[ "$status" -ne 0 ] && [ "$("$repo/corpus-store" checkpoint "$replay_after")" = "$rebuild_checkpoint" ]
printf '%s\n' 'regression: replay-style rebuild publishes only complete independently fsynced Checker generations'
