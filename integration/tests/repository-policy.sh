#!/bin/sh
set -eu

module=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
repo=$(CDPATH= cd -- "$module/.." && pwd)
fixtures="$module/testdata/repository-policy"
policy="$repo/tools/repository-policy"
scratch=$(mktemp -d "${TMPDIR:-/tmp}/wrela-repository-policy.XXXXXX")
trap 'rm -rf "$scratch"' EXIT HUP INT TERM

actual=$(
  "$policy" --dependencies "$fixtures/allowed-dependencies.json"
)
expected='dependency allowed edge=corpus-platform->kernel scope=production surface=release
dependency allowed edge=wrela->kernel scope=production surface=release
dependency allowed edge=wrela->corpus-platform scope=production surface=public
dependency allowed edge=integration->kernel scope=test surface=release
dependency allowed edge=integration->corpus-platform scope=test surface=public
dependency allowed edge=integration->wrela scope=release-gate surface=public
result allowed'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'allowed dependency policy output differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'policy: approved released/public dependency edges are allowed'

set +e
actual=$(
  "$policy" --dependencies "$fixtures/forbidden-dependencies.json" 2>&1
)
status=$?
set -e
[ "$status" -eq 1 ] || {
  printf '%s\n' "forbidden dependency policy exited $status, expected 1" >&2
  exit 1
}
expected='dependency forbidden edge=kernel->corpus-platform scope=production surface=source reason=kernel-is-independent
dependency forbidden edge=kernel->wrela scope=production surface=source reason=kernel-is-independent
dependency forbidden edge=kernel->integration scope=production surface=source reason=kernel-is-independent
dependency forbidden edge=corpus-platform->kernel scope=production surface=source reason=release-surface-required
dependency forbidden edge=corpus-platform->wrela scope=production surface=source reason=dependency-direction-not-approved
dependency forbidden edge=corpus-platform->integration scope=production surface=public reason=integration-is-test-orchestration-only
dependency forbidden edge=wrela->kernel scope=production surface=source reason=release-surface-required
dependency forbidden edge=wrela->integration scope=production surface=public reason=integration-is-test-orchestration-only
dependency forbidden edge=integration->kernel scope=test surface=source reason=release-surface-required
dependency forbidden edge=integration->wrela scope=production surface=public reason=integration-is-test-orchestration-only
result forbidden'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'forbidden dependency policy output differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'policy: forbidden dependency diagnostics name each exact edge'

actual=$(
  "$policy" \
    --dependencies "$fixtures/no-dependencies.json" \
    --changed-path wrela/src/search.ts \
    --changed-path integration/tests/release-gate.sh \
    --changed-path kernel/checkers/rust/main.rs \
    --changed-path corpus-platform/packages/client/package.json
)
expected='change path=kernel/checkers/rust/main.rs module=kernel class=kernel-implementation authority-sensitive=yes
change path=corpus-platform/packages/client/package.json module=corpus-platform class=corpus-platform authority-sensitive=no
change path=wrela/src/search.ts module=wrela class=wrela authority-sensitive=no
change path=integration/tests/release-gate.sh module=integration class=integration authority-sensitive=no
check module=kernel command=kernel/check
check module=corpus-platform command=corpus-platform/check
check module=wrela command=wrela/check
check module=integration command=integration/check
result allowed'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'changed-path policy output differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'policy: changed paths select each module-owned check'

actual=$(
  "$policy" \
    --dependencies "$fixtures/no-dependencies.json" \
    --changed-path kernel/releases/kernel-v1/manifest.json
)
expected='change path=kernel/releases/kernel-v1/manifest.json module=kernel class=kernel-release authority-sensitive=yes
check module=kernel command=kernel/check
result allowed'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'kernel-release classification differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

actual=$(
  "$policy" \
    --dependencies "$fixtures/no-dependencies.json" \
    --changed-path corpus-platform/kernel.lock
)
expected='change path=corpus-platform/kernel.lock module=corpus-platform class=platform-kernel-adoption authority-sensitive=no
check module=corpus-platform command=corpus-platform/check
result allowed'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'platform kernel-lock classification differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

set +e
actual=$(
  "$policy" \
    --dependencies "$fixtures/no-dependencies.json" \
    --changed-path corpus-platform/kernel.lock \
    --changed-path kernel/releases/kernel-v1/manifest.json 2>&1
)
status=$?
set -e
[ "$status" -eq 1 ] || {
  printf '%s\n' "mixed release/adoption policy exited $status, expected 1" >&2
  exit 1
}
expected='change path=kernel/releases/kernel-v1/manifest.json module=kernel class=kernel-release authority-sensitive=yes
change path=corpus-platform/kernel.lock module=corpus-platform class=platform-kernel-adoption authority-sensitive=no
policy forbidden code=kernel-release-and-platform-adoption-must-be-separate edge=kernel-release->platform-kernel-adoption
check module=kernel command=kernel/check
check module=corpus-platform command=corpus-platform/check
result forbidden'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'mixed release/adoption diagnostic differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

set +e
actual=$(
  "$policy" \
    --dependencies "$fixtures/no-dependencies.json" \
    --exceptional-cross-boundary-migration \
    --pull-request-number 42 \
    --changed-path corpus-platform/kernel.lock \
    --changed-path kernel/releases/kernel-v1/manifest.json 2>&1
)
status=$?
set -e
[ "$status" -eq 1 ] || {
  printf '%s\n' "undeclared exceptional migration exited $status, expected 1" >&2
  exit 1
}
expected='change path=kernel/releases/kernel-v1/manifest.json module=kernel class=kernel-release authority-sensitive=yes
change path=corpus-platform/kernel.lock module=corpus-platform class=platform-kernel-adoption authority-sensitive=no
policy forbidden code=exceptional-cross-boundary-migration-declaration-required edge=kernel-release->platform-kernel-adoption
check module=kernel command=kernel/check
check module=corpus-platform command=corpus-platform/check
result forbidden'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'undeclared exceptional migration output differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

actual=$(
  "$policy" \
    --dependencies "$fixtures/no-dependencies.json" \
    --changed-path kernel/foundation/zf.manifest \
    --changed-path kernel/docs/checker-contract-v1.md
)
expected='change path=kernel/docs/checker-contract-v1.md module=kernel class=kernel-contract authority-sensitive=yes
change path=kernel/foundation/zf.manifest module=kernel class=kernel-foundation authority-sensitive=yes
check module=kernel command=kernel/check
result allowed'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'kernel authority classification differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'policy: kernel release, authority, and platform adoption changes stay distinct'

set +e
actual=$(
  "$policy" \
    --repository "$fixtures/repos/integration-production" \
    --dependencies "$fixtures/no-dependencies.json" 2>&1
)
status=$?
set -e
[ "$status" -eq 1 ] || {
  printf '%s\n' "integration production policy exited $status, expected 1" >&2
  exit 1
}
expected='policy forbidden code=integration-production-implementation path=integration/src/service.ts reason=path-not-test-or-release-orchestration
result forbidden'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'integration production diagnostic differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'policy: integration cannot expose a production implementation'

set +e
actual=$(
  "$policy" --dependencies "$fixtures/invalid-dependencies.json" 2>&1
)
status=$?
set -e
[ "$status" -eq 2 ] || {
  printf '%s\n' "invalid dependency manifest exited $status, expected 2" >&2
  exit 1
}
expected='policy invalid code=dependency-manifest-schema path=version expected=1 actual=2
result invalid'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'dependency manifest schema diagnostic differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'policy: invalid dependency manifests fail deterministically'

set +e
actual=$(
  "$policy" --dependencies "$fixtures/invalid-edge.json" 2>&1
)
status=$?
set -e
[ "$status" -eq 2 ] || {
  printf '%s\n' "invalid dependency edge exited $status, expected 2" >&2
  exit 1
}
expected='policy invalid code=dependency-manifest-schema path=dependencies[0].to expected=module actual=database
result invalid'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'dependency edge schema diagnostic differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'policy: dependency edges use the four declared modules'

actual=$(
  "$policy" \
    --dependencies "$fixtures/no-dependencies.json" \
    --changed-path AGENTS.md
)
expected='change path=AGENTS.md module=shared class=shared-guidance authority-sensitive=no
check module=kernel command=kernel/check
check module=corpus-platform command=corpus-platform/check
check module=wrela command=wrela/check
check module=integration command=integration/check
result allowed'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'shared guidance classification differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'policy: shared guidance selects every module-owned check'

printf 'corpus-platform/apps/server.ts\0kernel/checkers/go/main.go\0' > "$scratch/changed-paths"
actual=$(
  "$policy" \
    --dependencies "$fixtures/no-dependencies.json" \
    --changed-paths-file "$scratch/changed-paths" \
    --github-output "$scratch/github-output"
)
expected='change path=kernel/checkers/go/main.go module=kernel class=kernel-implementation authority-sensitive=yes
change path=corpus-platform/apps/server.ts module=corpus-platform class=corpus-platform authority-sensitive=no
check module=kernel command=kernel/check
check module=corpus-platform command=corpus-platform/check
result allowed'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'CI path-file classification differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}
actual=$(sed -n '1,20p' "$scratch/github-output")
expected='matrix={"module":["kernel","corpus-platform"]}
has_checks=true
authority_sensitive=true
kernel_release=false
platform_kernel_adoption=false'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'CI policy outputs differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'policy: CI receives the module matrix and authority classification'

set +e
actual=$(
  "$policy" \
    --repository "$fixtures/repos/undeclared-forbidden" \
    --dependencies "$fixtures/no-dependencies.json" 2>&1
)
status=$?
set -e
[ "$status" -eq 1 ] || {
  printf '%s\n' "undeclared forbidden reference exited $status, expected 1" >&2
  exit 1
}
expected='dependency forbidden edge=kernel->corpus-platform scope=production surface=source reason=undeclared-and-forbidden-cross-module-reference origin=kernel/src/main.ts
result forbidden'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'undeclared forbidden dependency diagnostic differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'Regression Case: undeclared forbidden source imports are discovered'

set +e
actual=$(
  "$policy" \
    --repository "$fixtures/repos/undeclared-allowed" \
    --dependencies "$fixtures/no-dependencies.json" 2>&1
)
status=$?
set -e
[ "$status" -eq 1 ] || {
  printf '%s\n' "undeclared allowed reference exited $status, expected 1" >&2
  exit 1
}
expected='dependency forbidden edge=wrela->corpus-platform scope=production surface=public reason=undeclared-cross-module-reference origin=wrela/package.json
result forbidden'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'undeclared otherwise-allowed dependency diagnostic differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'Regression Case: otherwise-allowed dependencies must be declared'

actual=$(
  "$policy" \
    --repository "$fixtures/repos/declared-surfaces" \
    --dependencies "$fixtures/allowed-dependencies.json"
)
expected='dependency allowed edge=corpus-platform->kernel scope=production surface=release
dependency allowed edge=wrela->kernel scope=production surface=release
dependency allowed edge=wrela->corpus-platform scope=production surface=public
dependency allowed edge=integration->kernel scope=test surface=release
dependency allowed edge=integration->corpus-platform scope=test surface=public
dependency allowed edge=integration->wrela scope=release-gate surface=public
result allowed'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'declared released/public dependencies differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'Regression Case: declared released and public dependencies pass inspection'

set +e
actual=$(
  "$policy" \
    --repository "$fixtures/repos/integration-bypasses" \
    --dependencies "$fixtures/no-dependencies.json" 2>&1
)
status=$?
set -e
[ "$status" -eq 1 ] || {
  printf '%s\n' "integration bypass policy exited $status, expected 1" >&2
  exit 1
}
expected='policy forbidden code=integration-production-implementation path=integration/package.json reason=root-production-manifest
policy forbidden code=integration-production-implementation path=integration/runtime/service.ts reason=path-not-test-or-release-orchestration
policy forbidden code=integration-production-implementation path=integration/service.ts reason=path-not-test-or-release-orchestration
result forbidden'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'integration positive policy diagnostics differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'Regression Case: integration runtime and production manifests are rejected'

actual=$(
  "$policy" \
    --repository "$fixtures/repos/exceptional-migration" \
    --dependencies "$fixtures/no-dependencies.json" \
    --exceptional-cross-boundary-migration \
    --pull-request-number 42 \
    --changed-path "kernel/releases/kernel-v1.0.0/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/manifest.json" \
    --changed-path corpus-platform/kernel.lock \
    --changed-path policy/exceptions/pr-42.json
)
expected='change path=kernel/releases/kernel-v1.0.0/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/manifest.json module=kernel class=kernel-release authority-sensitive=yes
change path=corpus-platform/kernel.lock module=corpus-platform class=platform-kernel-adoption authority-sensitive=no
change path=policy/exceptions/pr-42.json module=shared class=shared-guidance authority-sensitive=no
policy allowed code=exceptional-cross-boundary-migration-declared declaration=policy/exceptions/pr-42.json pull-request=42
check module=kernel command=kernel/check
check module=corpus-platform command=corpus-platform/check
check module=wrela command=wrela/check
check module=integration command=integration/check
result allowed'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'labeled exceptional migration output differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'Regression Case: a labeled migration requires an exact persisted declaration'

set +e
actual=$(
  "$policy" \
    --repository "$fixtures/repos/exceptional-migration" \
    --dependencies "$fixtures/no-dependencies.json" \
    --pull-request-number 42 \
    --changed-path "kernel/releases/kernel-v1.0.0/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/manifest.json" \
    --changed-path corpus-platform/kernel.lock \
    --changed-path policy/exceptions/pr-42.json 2>&1
)
status=$?
set -e
[ "$status" -eq 1 ] || {
  printf '%s\n' "unlabeled migration exited $status, expected 1" >&2
  exit 1
}
expected='change path=kernel/releases/kernel-v1.0.0/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/manifest.json module=kernel class=kernel-release authority-sensitive=yes
change path=corpus-platform/kernel.lock module=corpus-platform class=platform-kernel-adoption authority-sensitive=no
change path=policy/exceptions/pr-42.json module=shared class=shared-guidance authority-sensitive=no
policy forbidden code=exceptional-cross-boundary-migration-label-required declaration=policy/exceptions/pr-42.json pull-request=42
check module=kernel command=kernel/check
check module=corpus-platform command=corpus-platform/check
check module=wrela command=wrela/check
check module=integration command=integration/check
result forbidden'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'unlabeled exceptional migration output differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'Regression Case: removing the migration label revokes PR authorization'

actual=$(
  "$policy" \
    --repository "$fixtures/repos/exceptional-migration" \
    --dependencies "$fixtures/no-dependencies.json" \
    --changed-path "kernel/releases/kernel-v1.0.0/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/manifest.json" \
    --changed-path corpus-platform/kernel.lock \
    --changed-path policy/exceptions/pr-42.json
)
expected='change path=kernel/releases/kernel-v1.0.0/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/manifest.json module=kernel class=kernel-release authority-sensitive=yes
change path=corpus-platform/kernel.lock module=corpus-platform class=platform-kernel-adoption authority-sensitive=no
change path=policy/exceptions/pr-42.json module=shared class=shared-guidance authority-sensitive=no
policy allowed code=persisted-exceptional-cross-boundary-migration declaration=policy/exceptions/pr-42.json pull-request=42
check module=kernel command=kernel/check
check module=corpus-platform command=corpus-platform/check
check module=wrela command=wrela/check
check module=integration command=integration/check
result allowed'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'post-merge exceptional migration output differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'Regression Case: a protected-branch push reuses the persisted PR declaration'

actual=$(
  "$policy" \
    --dependencies "$fixtures/no-dependencies.json" \
    --changed-path kernel/tests/generate-f0-02-vectors.py \
    --changed-path kernel/testdata/f0-03-replacement-z-equals-y.hex \
    --changed-path kernel/testdata/golden.hex \
    --changed-path kernel/tests/generate-f0-05-large-frontier.py
)
expected='change path=kernel/testdata/f0-03-replacement-z-equals-y.hex module=kernel class=kernel-foundation authority-sensitive=yes
change path=kernel/testdata/golden.hex module=kernel class=kernel-contract authority-sensitive=yes
change path=kernel/tests/generate-f0-02-vectors.py module=kernel class=kernel-contract authority-sensitive=yes
change path=kernel/tests/generate-f0-05-large-frontier.py module=kernel class=kernel-contract authority-sensitive=yes
check module=kernel command=kernel/check
result allowed'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'existing kernel formal-impact classification differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'Regression Case: existing contract and Foundation material is classified by formal impact'

set +e
actual=$(
  "$policy" \
    --repository "$fixtures/repos/language-source-bypasses" \
    --dependencies "$fixtures/no-dependencies.json" 2>&1
)
status=$?
set -e
[ "$status" -eq 1 ] || {
  printf '%s\n' "Go/Rust source bypass policy exited $status, expected 1" >&2
  exit 1
}
expected='dependency forbidden edge=kernel->corpus-platform scope=production surface=source reason=undeclared-and-forbidden-cross-module-reference origin=kernel/src/main.go
dependency forbidden edge=corpus-platform->wrela scope=production surface=source reason=undeclared-and-forbidden-cross-module-reference origin=corpus-platform/src/lib.rs
result forbidden'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'Go/Rust source dependency diagnostics differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'Regression Case: Go and Rust cross-module source escapes are discovered'

set +e
actual=$(
  "$policy" \
    --repository "$fixtures/repos/manifest-source-bypass" \
    --dependencies "$fixtures/no-dependencies.json" 2>&1
)
status=$?
set -e
[ "$status" -eq 1 ] || {
  printf '%s\n' "Cargo source bypass policy exited $status, expected 1" >&2
  exit 1
}
expected='dependency forbidden edge=kernel->corpus-platform scope=production surface=source reason=undeclared-and-forbidden-cross-module-reference origin=kernel/Cargo.toml
result forbidden'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'Cargo path dependency diagnostic differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'Regression Case: Cargo path dependencies are discovered from manifests'

set +e
actual=$(
  "$policy" \
    --repository "$fixtures/repos/malformed-manifest" \
    --dependencies "$fixtures/no-dependencies.json" 2>&1
)
status=$?
set -e
[ "$status" -eq 2 ] || {
  printf '%s\n' "malformed inspected manifest exited $status, expected 2" >&2
  exit 1
}
expected='policy invalid code=repository-inspection path=wrela/package.json expected=valid-package-json actual=JSONDecodeError
result invalid'
[ "$actual" = "$expected" ] || {
  printf '%s\n' 'malformed inspected manifest diagnostic differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'Regression Case: malformed inspected manifests fail closed'

set +e
actual=$(
  "$policy" \
    --repository "$fixtures/repos/mts-source-bypass" \
    --dependencies "$fixtures/no-dependencies.json" 2>&1
)
status=$?
set -e
[ "$status" -eq 1 ] || {
  printf '%s\n' ".mts source bypass policy exited $status, expected 1" >&2
  exit 1
}
expected='dependency forbidden edge=kernel->corpus-platform scope=production surface=source reason=undeclared-and-forbidden-cross-module-reference origin=kernel/src/main.mts
result forbidden'
[ "$actual" = "$expected" ] || {
  printf '%s\n' '.mts source dependency diagnostic differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'Regression Case: .mts cross-module imports are discovered'

set +e
actual=$(
  "$policy" \
    --repository "$fixtures/repos/cts-source-bypass" \
    --dependencies "$fixtures/no-dependencies.json" 2>&1
)
status=$?
set -e
[ "$status" -eq 1 ] || {
  printf '%s\n' ".cts source bypass policy exited $status, expected 1" >&2
  exit 1
}
expected='dependency forbidden edge=corpus-platform->kernel scope=production surface=source reason=undeclared-and-forbidden-cross-module-reference origin=corpus-platform/src/main.cts
result forbidden'
[ "$actual" = "$expected" ] || {
  printf '%s\n' '.cts source dependency diagnostic differed' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'Regression Case: .cts cross-module imports are discovered'
