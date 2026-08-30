# Immutable kernel release registry

Each bundle lives only at `VERSION/BUNDLE_SHA256`. Consumers must supply both identities to `../release fetch`; this registry has no `latest` alias and publishing never changes `corpus-platform/kernel.lock` or an official corpus head.

Published releases:

- `kernel-v1.0.0` — `sha256:217dead4b4c7465bd24fdc50b8ba821ba03093b890f8ea5de4e6ea297d593d04`
