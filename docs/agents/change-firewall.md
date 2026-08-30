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

| From | Allowed target and surface |
| --- | --- |
| `kernel` | None |
| `corpus-platform` | `kernel` through `release` |
| `wrela` | `kernel` through `release`; `corpus-platform` through `public` |
| `integration` | `kernel` through `release`; `corpus-platform` or `wrela` through `public`, with `test` or `release-gate` scope |

No module may depend on `integration`. Cross-module `source` edges are forbidden. `integration/apps`, `integration/lib`, `integration/packages`, and `integration/src` are forbidden production paths; integration composes released/public surfaces only for tests and release gates. Diagnostics name the exact rejected edge.

## Change classifications

| Changed path | Classification | Required check |
| --- | --- | --- |
| `kernel/**` | `kernel-implementation`, authority-sensitive | `kernel/check` |
| `kernel/docs/checker-contract-*` | `kernel-contract`, authority-sensitive | `kernel/check` |
| `kernel/foundation/**` | `kernel-foundation`, authority-sensitive | `kernel/check` |
| `kernel/releases/**` | `kernel-release`, authority-sensitive | `kernel/check` |
| `corpus-platform/kernel.lock` | `platform-kernel-adoption` | `corpus-platform/check` |
| `corpus-platform/**` | `corpus-platform` | `corpus-platform/check` |
| `wrela/**` | `wrela` | `wrela/check` |
| `integration/**` | `integration` | `integration/check` |
| shared root paths | `shared-guidance` | all four module checks |

An ordinary change containing both `kernel-release` and `platform-kernel-adoption` is rejected. A maintainer-declared exceptional migration uses `--exceptional-cross-boundary-migration`, runs both reported checks, and is selected in CI only by the `exceptional-kernel-migration` pull-request label.
