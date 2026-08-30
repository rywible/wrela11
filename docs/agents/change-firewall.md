# Change firewall

Run the executable repository policy for any cross-module dependency, kernel authority, kernel release, platform kernel-lock adoption, CI routing, or ownership change:

```sh
./tools/repository-policy \
  --repository . \
  --dependencies policy/dependencies.json \
  --changed-path <changed-path>
```

Pass each changed path with another `--changed-path`, or pass a NUL-delimited file from `git diff --name-only -z` with `--changed-paths-file`. The command reports the classification and the module-owned checks to run. A cross-boundary change runs every reported command; there is no root aggregate check.

## Dependency declarations

Record every cross-module edge in `policy/dependencies.json` with `from`, `to`, `scope`, and `surface`. `scope` is `production`, `test`, or `release-gate`; `surface` is `source`, `public`, or `release`.

The policy does not trust declarations alone. It performs a bounded, deterministic inspection of JavaScript/TypeScript, Python, Go, and Rust source references, `package.json` dependencies, and Cargo path dependencies. Every discovered cross-module edge must have a matching declaration; undeclared edges fail with the exact origin path. Inspection also fails closed when a source or manifest bound is exceeded or a relevant manifest is malformed.

For package manifests, a provider declares its reviewed surface with `wrelaRepositoryPolicy.surface`; an omitted surface is `source`. Consumer `dependencies`, `optionalDependencies`, and `peerDependencies` are production scope, `devDependencies` are test scope, and `wrelaReleaseGateDependencies` are release-gate scope. `file:`/`link:` package dependencies and Cargo path dependencies are always source edges.

| From | Allowed target and surface |
| --- | --- |
| `kernel` | None |
| `corpus-platform` | `kernel` through `release` |
| `wrela` | `kernel` through `release`; `corpus-platform` through `public` |
| `integration` | `kernel` through `release`; `corpus-platform` or `wrela` through `public`, with `test` or `release-gate` scope |

No module may depend on `integration`. Cross-module `source` edges are forbidden. Integration uses a positive file policy: only `tests/`, `testdata/`, `release-evidence/`, `release-gates/`, `orchestration/`, safe data-only `config/`, `README.md`, `check`, and explicitly test-only root tooling/configuration are admitted. Arbitrary runtime or service code and production root manifests are forbidden. Integration composes released/public surfaces only for tests and release gates. Diagnostics name the exact rejected edge or path.

## Change classifications

| Changed path | Classification | Required check |
| --- | --- | --- |
| Checker Contract docs, F0 generators other than F0-03, and contract testdata | `kernel-contract`, authority-sensitive | `kernel/check` |
| Foundation docs/material, F0-03 generator, and F0-03 testdata | `kernel-foundation`, authority-sensitive | `kernel/check` |
| `kernel/releases/**` | `kernel-release`, authority-sensitive | `kernel/check` |
| other `kernel/**` | `kernel-implementation`, authority-sensitive | `kernel/check` |
| `corpus-platform/kernel.lock` | `platform-kernel-adoption` | `corpus-platform/check` |
| `corpus-platform/**` | `corpus-platform` | `corpus-platform/check` |
| `wrela/**` | `wrela` | `wrela/check` |
| `integration/**` | `integration` | `integration/check` |
| shared root paths | `shared-guidance` | all four module checks |

An ordinary change containing both `kernel-release` and `platform-kernel-adoption` is rejected. An exceptional pull request must:

1. add exactly one `policy/exceptions/*.json` declaration that names its pull-request number, exact kernel release prefix, `corpus-platform/kernel.lock`, and rationale;
2. carry the `exceptional-kernel-migration` label; and
3. pass both module-owned checks and the required change-firewall check.

Adding or removing the label reruns the workflow. The declaration lets the protected-branch push created by merging that already-validated pull request reproduce the authorization without a transient label event. An unlabeled pull request is still rejected, and the protected default branch prevents a direct mixed push.

## Default-branch protection

`policy/github/main-protection.json` is the repository-owned declaration for `main`: pull-request-only changes, strict `Change firewall required` status, administrator enforcement, and no force-push or deletion. It intentionally requires zero approving reviews so a solo maintainer can merge after the policy gates pass; it does not invent a second approver.

Verify the live setting without changing it:

```sh
./tools/github-branch-protection verify \
  --config policy/github/main-protection.json
```

Preview the exact GitHub API update:

```sh
./tools/github-branch-protection apply \
  --config policy/github/main-protection.json \
  --dry-run
```

After reviewing that payload, an authorized maintainer can apply it explicitly:

```sh
./tools/github-branch-protection apply \
  --config policy/github/main-protection.json \
  --confirm rywible/wrela11:main
```
