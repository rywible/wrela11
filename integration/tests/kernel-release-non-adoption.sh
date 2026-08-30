#!/bin/sh
set -eu

module=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
workspace=$(CDPATH= cd -- "$module/.." && pwd)
version=kernel-v1.0.0
digest=217dead4b4c7465bd24fdc50b8ba821ba03093b890f8ea5de4e6ea297d593d04
bundle="$workspace/kernel/releases/$version/$digest"

[ -d "$bundle" ]
[ ! -e "$workspace/kernel/releases/latest" ]
[ ! -e "$workspace/corpus-platform/kernel.lock" ]
[ ! -e "$workspace/corpus-platform/official/head" ]

"$workspace/kernel/verify-release" "$bundle" "$version" "sha256:$digest" >/dev/null

python3 - "$bundle/publication-evidence.json" <<'PY'
import json
import pathlib
import sys

evidence = json.loads(pathlib.Path(sys.argv[1]).read_text())
guards = {item["name"]: item for item in evidence["guards"]}
lock = guards["corpus-platform kernel lock"]
head = guards["official corpus head"]
platform = guards["corpus-platform module"]
assert lock["path"] == "corpus-platform/kernel.lock"
assert head["path"] == "corpus-platform/official/head"
assert lock["before"] == lock["after"] == {"kind": "absent"}
assert head["before"] == head["after"] == {"kind": "absent"}
assert platform["before"] == platform["after"]
assert all(item["unchanged"] is True for item in guards.values())
PY

printf '%s\n' 'integration: publishing an immutable kernel release changes neither the platform lock nor official corpus head'
