#!/bin/sh
set -eu

repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
build_dir=$1
rust_checker=${WRELA_RUST_CHECKER:-"$build_dir/wrela-check-rust"}
go_checker=${WRELA_GO_CHECKER:-"$build_dir/wrela-check-go"}
vector_dir="$build_dir/f0-02-vectors"
python3 "$repo/tests/generate-f0-02-vectors.py" "$vector_dir"
foundation_vector_dir="$build_dir/f0-03-vectors"
python3 "$repo/tests/generate-f0-03-vectors.py" "$foundation_vector_dir"
reuse_vector_dir="$build_dir/f0-04-vectors"
python3 "$repo/tests/generate-f0-04-vectors.py" "$reuse_vector_dir"
rule_pair_dir="$build_dir/rule-mode-pairs-vectors"
python3 "$repo/tests/generate-rule-mode-pairs.py" "$vector_dir" "$rule_pair_dir"

assert_acceptance_agreement() {
  proof=$1
  expected_result=$2
  label=$3
  rust_status=0
  rust_output=$("$rust_checker" "$proof") || rust_status=$?
  go_status=0
  go_output=$("$go_checker" "$proof") || go_status=$?
  if [ "$rust_status" -ne "$go_status" ] || [ "$rust_output" != "$go_output" ]; then
    printf 'checker divergence for %s: rust={status=%s result=%s} go={status=%s result=%s}\n' \
      "$label" "$rust_status" "$rust_output" "$go_status" "$go_output" >&2
    exit 1
  fi
  if [ "$rust_status" -ne 0 ] || [ "$rust_output" != "$expected_result" ]; then
    printf 'both checkers returned an unexpected result for %s: status=%s result=%s\n' \
      "$label" "$rust_status" "$rust_output" >&2
    exit 1
  fi
}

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

golden="$build_dir/golden.proof"
xxd -r -p "$repo/testdata/golden.hex" > "$golden"
golden_expected='ACCEPT claim=8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c proof=52178d03bbfc257c65ad3ecd942200d3bdc99d3adfb43bb4a3387f1850453282'
assert_acceptance_agreement "$golden" "$golden_expected" 'canonical golden Proof'

alternate="$build_dir/alternate.proof"
xxd -r -p "$repo/testdata/alternate-proof.hex" > "$alternate"
alternate_expected='ACCEPT claim=8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c proof=f2e0eab969b5b7465d54c4d353caef276fa3f4196ec178676f2f1152279368d5'
assert_acceptance_agreement "$alternate" "$alternate_expected" 'distinct Proof of canonical Claim'

printf '%s\n' 'conformance: canonical and distinct Proof identities agree'

mutation_controls=0
while IFS="	" read -r disposition label vector expected; do
  case "$disposition" in
    accept)
      assert_acceptance_agreement "$vector" "$expected" "$label"
      case "$label" in mutation-control-*) mutation_controls=$((mutation_controls + 1)) ;; esac
      ;;
    reject)
      assert_rejects "$rust_checker" "$vector" "$label"
      assert_rejects "$go_checker" "$vector" "$label"
      ;;
    *) printf 'unknown vector disposition: %s\n' "$disposition" >&2; exit 1 ;;
  esac
done < "$vector_dir/manifest.tsv"

if [ "$mutation_controls" -ne 14 ]; then
  printf 'expected 14 accepting rule-mutation controls, found %s\n' "$mutation_controls" >&2
  exit 1
fi

printf '%s\n' 'conformance: every primitive rule accepts and rejects identically'
printf '%s\n' 'conformance: 14 accepting mutation controls keep rule rejections sensitive'
printf '%s\n' 'conformance: extreme exchange index rejects without panic or divergence'
printf '%s\n' 'conformance: per-judgment and cumulative resource regressions reject identically'
printf '%s\n' 'conformance: scoping, substitution, context, and resource vectors agree'

while IFS="	" read -r disposition label vector expected; do
  case "$disposition" in
    accept) assert_acceptance_agreement "$vector" "$expected" "$label" ;;
    reject)
      assert_rejects "$rust_checker" "$vector" "$label"
      assert_rejects "$go_checker" "$vector" "$label"
      ;;
    *) printf 'unknown foundation vector disposition: %s\n' "$disposition" >&2; exit 1 ;;
  esac
done < "$foundation_vector_dir/manifest.tsv"

printf '%s\n' 'conformance: exact ZF axioms and schema instances agree'
printf '%s\n' 'conformance: Foundation Root manifest is immutable and identical'
printf '%s\n' 'conformance: Replacement requires z=y and rejects z=x'
printf '%s\n' 'conformance: nested schema binders reject naive capture'
printf '%s\n' 'conformance: structurally valid axiom-set manifest changes reject'

count_guard_cases=0
corpus_rule_controls=0
corpus_rule_mutants=0
corpus_reuse_controls=0
corpus_reuse_mutants=0
tag24_object_controls=0
tag24_object_mutants=0
while IFS="	" read -r disposition label vector expected; do
  case "$disposition" in
    accept)
      assert_acceptance_agreement "$vector" "$expected" "$label"
      case "$label" in corpus-rule-??) corpus_rule_controls=$((corpus_rule_controls + 1)) ;; esac
      case "$label" in corpus-rule-24-reuse-control) corpus_reuse_controls=$((corpus_reuse_controls + 1)) ;; esac
      case "$label" in corpus-rule-24-derived-object-claim) tag24_object_controls=$((tag24_object_controls + 1)) ;; esac
      ;;
    reject)
      assert_rejects "$rust_checker" "$vector" "$label"
      assert_rejects "$go_checker" "$vector" "$label"
      case "$label" in count-guard-*) count_guard_cases=$((count_guard_cases + 1)) ;; esac
      case "$label" in
        corpus-rule-24-mutation) corpus_reuse_mutants=$((corpus_reuse_mutants + 1)) ;;
        corpus-rule-??-mutation) corpus_rule_mutants=$((corpus_rule_mutants + 1)) ;;
      esac
      case "$label" in corpus-rule-24-derived-object-*) tag24_object_mutants=$((tag24_object_mutants + 1)) ;; esac
      ;;
    *) printf 'unknown reuse vector disposition: %s\n' "$disposition" >&2; exit 1 ;;
  esac
done < "$reuse_vector_dir/manifest.tsv"

if [ "$count_guard_cases" -ne 6 ]; then
  printf 'expected six corpus count-guard regressions, found %s\n' "$count_guard_cases" >&2
  exit 1
fi
if [ "$corpus_rule_controls" -ne 14 ] || [ "$corpus_rule_mutants" -ne 14 ]; then
  printf 'expected 14 corpus rule controls and mutants, found controls=%s mutants=%s\n' \
    "$corpus_rule_controls" "$corpus_rule_mutants" >&2
  exit 1
fi
if [ "$corpus_reuse_controls" -ne 1 ] || [ "$corpus_reuse_mutants" -ne 1 ]; then
  printf 'expected one tag-24 reuse control and mutant, found controls=%s mutants=%s\n' \
    "$corpus_reuse_controls" "$corpus_reuse_mutants" >&2
  exit 1
fi
if [ "$tag24_object_controls" -ne 1 ] || [ "$tag24_object_mutants" -ne 6 ]; then
  printf 'expected one Derived Object tag-24 control and six mutants, found controls=%s mutants=%s\n' \
    "$tag24_object_controls" "$tag24_object_mutants" >&2
  exit 1
fi

printf '%s\n' 'conformance: accepted Claims are reusable by canonical dependency identity'
printf '%s\n' 'conformance: Derived Objects require their exact accepted existence-and-uniqueness Claim'
printf '%s\n' 'conformance: raw Claims and unproved uniqueness Claims cannot enter the available view'
printf '%s\n' 'conformance: dependency cycles, kinds, availability, and declarations reject'
printf '%s\n' 'conformance: corpus dependency counts and judgment budgets reject before allocation'
printf '%s\n' 'conformance: names do not affect Formal Object, Claim, or Proof identity'
printf '%s\n' 'conformance: every corpus-aware rule 01-14 and 24 accepts with a mutation-sensitive rejection pair'
printf '%s\n' 'conformance: tag 24 reuses object-bearing Claims only with exact explicit object dependencies'
printf '%s\n' 'conformance: corpus rule premises, inserted formulas, terms, and templates cannot smuggle object dependencies'

rule_pair_count=0
while IFS="	" read -r disposition label vector expected; do
  case "$disposition" in
    accept) assert_acceptance_agreement "$vector" "$expected" "object-free corpus pair: $label" ;;
    reject)
      assert_rejects "$rust_checker" "$vector" "object-free corpus pair: $label"
      assert_rejects "$go_checker" "$vector" "object-free corpus pair: $label"
      ;;
    *) printf 'unknown rule-mode pair disposition: %s\n' "$disposition" >&2; exit 1 ;;
  esac
  rule_pair_count=$((rule_pair_count + 1))
done < "$rule_pair_dir/manifest.tsv"
[ "$rule_pair_count" -eq 43 ]
printf '%s\n' 'conformance: all object-free rule controls and mutants have identical bare and corpus judgments'

for vector in truncated trailing malformed unknown-tag invalid-proof; do
  rejected="$build_dir/reject-$vector.proof"
  xxd -r -p "$repo/testdata/reject-$vector.hex" > "$rejected"
  assert_rejects "$rust_checker" "$rejected" "$vector"
  assert_rejects "$go_checker" "$rejected" "$vector"
done

printf '%s\n' 'conformance: hostile Proof bytes rejected identically'

oversized="$build_dir/oversized.proof"
dd if=/dev/zero of="$oversized" bs=1048577 count=1 2>/dev/null
assert_rejects "$rust_checker" "$oversized" 'oversized regular input'
assert_rejects "$go_checker" "$oversized" 'oversized regular input'

assert_stream_rejected_boundedly() {
  checker=$1
  label=$2
  fifo="$build_dir/$label.fifo"
  writer_status="$build_dir/$label.writer-status"
  mkfifo "$fifo"
  (
    set +e
    dd if=/dev/zero bs=1048576 count=4 >"$fifo" 2>/dev/null
    printf '%s\n' "$?" >"$writer_status"
  ) &
  writer_pid=$!
  assert_rejects "$checker" "$fifo" 'oversized streaming input'
  wait "$writer_pid"
  rm -f "$fifo"
  status=$(cat "$writer_status")
  if [ "$status" -eq 0 ]; then
    printf '%s consumed the complete oversized stream\n' "$checker" >&2
    exit 1
  fi
}

assert_stream_rejected_boundedly "$rust_checker" rust
assert_stream_rejected_boundedly "$go_checker" go

printf '%s\n' 'conformance: oversized regular and streaming inputs rejected boundedly'

case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) ;;
  *)
    assert_non_utf8_path_rejects() {
      checker=$1
      python3 - "$checker" "$build_dir" <<'PY'
import os
import subprocess
import sys

checker = os.fsencode(sys.argv[1])
directory = os.fsencode(sys.argv[2])
proof = directory + b"/non-utf8-\xff.proof"
result = subprocess.run([checker, proof], capture_output=True)
if result.returncode == 0 or result.stdout != b"REJECT\n":
    sys.stderr.write(
        f"{sys.argv[1]} did not reject a non-UTF-8 path cleanly: "
        f"status={result.returncode} stdout={result.stdout!r}\n"
    )
    raise SystemExit(1)
PY
    }
    assert_non_utf8_path_rejects "$rust_checker"
    assert_non_utf8_path_rejects "$go_checker"
    printf '%s\n' 'conformance: non-UTF-8 proof path rejects through the process protocol'
    ;;
esac

if [ "${WRELA_SKIP_DIVERGENCE_REGRESSION:-0}" -ne 1 ]; then
  divergence_output="$build_dir/divergence-output"
  if WRELA_GO_CHECKER="$repo/tests/divergent-checker.sh" \
     WRELA_SKIP_DIVERGENCE_REGRESSION=1 \
     "$0" "$build_dir" >"$divergence_output" 2>&1; then
    printf '%s\n' 'conformance accepted divergent checker identities' >&2
    exit 1
  fi
  divergence=$(cat "$divergence_output")
  if ! printf '%s\n' "$divergence" | grep -Eq \
    '^checker divergence for .+: rust=\{status=[0-9]+ result=.*\} go=\{status=[0-9]+ result=.*\}$'; then
    printf 'conformance hid checker disagreement: %s\n' "$divergence" >&2
    exit 1
  fi
  printf '%s\n' 'conformance: checker divergence names both results'
fi

"$repo/tests/admission.sh" "$build_dir" "$rust_checker" "$go_checker"
"$repo/tests/persistence.sh" "$build_dir" "$rust_checker" "$go_checker"
