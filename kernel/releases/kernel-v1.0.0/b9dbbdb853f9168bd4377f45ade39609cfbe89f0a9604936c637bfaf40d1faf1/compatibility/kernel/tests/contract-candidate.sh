#!/bin/sh
set -eu

repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
build_dir=$1
rust_checker=$2
go_checker=$3

record="$repo/docs/checker-contract-v1-candidate.txt"
test -f "$record"
spec_sha=$(shasum -a 256 "$repo/docs/checker-contract-v1.md" | awk '{print $1}')
recorded_spec=$(sed -n 's/^normative-spec-sha256: //p' "$record")
[ "$recorded_spec" = "$spec_sha" ]

foundation=$(sed -n 's/^foundation-root: //p' "$record")
[ "$foundation" = '522b9bd8f0461e1db27dfa301c299628676893e67afe9615b38275ceb16cd17e' ]

identity=$(sed -n 's/^checker-contract-identity: //p' "$record")
calculated=$(python3 - "$record" <<'PY'
import hashlib, pathlib, sys
lines = pathlib.Path(sys.argv[1]).read_bytes().splitlines(keepends=True)
preimage = b''.join(line for line in lines if not line.startswith(b'checker-contract-identity: '))
print(hashlib.sha256(b'WRELA-CHECKER-CONTRACT-ID-V1\0' + preimage).hexdigest())
PY
)
[ "$identity" = "$calculated" ]

for required in \
  'Persistent reuse authority boundary' \
  'Rejection classes' \
  'Protocol byte grammar' \
  'Contract identity and pre-release replay'; do
  grep -q "^## $required$" "$repo/docs/checker-contract-v1.md"
done

python3 "$repo/tests/review-regressions.py" "$build_dir" "$rust_checker" "$go_checker"

adversarial=$(python3 "$repo/tests/adversarial-checkers.py" "$build_dir" "$rust_checker" "$go_checker")
expected_seed=$(sed -n 's/^adversarial-seed: //p' "$record")
expected_cases=$(sed -n 's/^adversarial-cases: //p' "$record")
expected_corpus=$(sed -n 's/^adversarial-corpus-sha256: //p' "$record")
[ "$adversarial" = "adversarial: seed=$expected_seed cases=$expected_cases corpus-sha256=$expected_corpus" ]
printf '%s\n' "$adversarial"
python3 "$repo/tests/audit-contract-coverage.py" "$build_dir" "$rust_checker" "$go_checker"
printf '%s\n' 'regression: forged WRPI and caller-selected warm views cannot grant authority'
printf '%s\n' 'regression: stable journal reads and canonical store ordinals are enforced at every process path'
printf '%s\n' 'conformance: shared corpus covers every accepted envelope/node/rule and specified rejection class in both Checkers'
printf '%s\n' "conformance: Checker Contract candidate identity=$identity Foundation Root=$foundation"
