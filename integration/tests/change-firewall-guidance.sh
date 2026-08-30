#!/bin/sh
set -eu

module=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
repo=$(CDPATH= cd -- "$module/.." && pwd)

require_text() {
  file=$1
  text=$2
  grep -F -- "$text" "$file" >/dev/null || {
    printf '%s: missing %s\n' "$file" "$text" >&2
    exit 1
  }
}

require_text "$repo/AGENTS.md" 'docs/agents/change-firewall.md'
require_text "$repo/docs/agents/change-firewall.md" 'kernel/check'
require_text "$repo/docs/agents/change-firewall.md" 'corpus-platform/check'
require_text "$repo/docs/agents/change-firewall.md" 'wrela/check'
require_text "$repo/docs/agents/change-firewall.md" 'integration/check'
require_text "$repo/.github/workflows/change-firewall.yml" './tools/repository-policy'
require_text "$repo/.github/workflows/change-firewall.yml" 'matrix.module'
require_text "$repo/.github/CODEOWNERS" '/kernel/ @rywible'

actual=$(
  "$repo/tools/repository-policy" \
    --repository "$repo" \
    --dependencies "$repo/policy/dependencies.json"
)
[ "$actual" = 'result allowed' ] || {
  printf '%s\n' 'repository dependency policy is not clean' >&2
  printf '%s\n' "$actual" >&2
  exit 1
}

printf '%s\n' 'policy: root guidance, ownership, and CI use the executable firewall'
