# Immutable kernel release registry

Each bundle lives only at `VERSION/BUNDLE_SHA256`. Consumers must supply both identities to `../release fetch`; this registry has no `latest` alias and publishing never changes `corpus-platform/kernel.lock` or an official corpus head.

Published releases:

- `kernel-v1.0.0` — `sha256:b9dbbdb853f9168bd4377f45ade39609cfbe89f0a9604936c637bfaf40d1faf1`
