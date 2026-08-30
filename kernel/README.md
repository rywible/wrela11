# Kernel

`kernel/` owns Wrela's formal-authority implementation: the Checker Contract, the independent Rust and pure-Go Required Checkers, canonical conformance vectors, local Certified Corpus State operations, and complete replay evidence.

The kernel does not depend on `corpus-platform/`, `wrela/`, or `integration/` production code. The two Required Checkers share only the written Checker Contract and conformance vectors, not parsers, validation logic, stores, or in-memory representations. Kernel releases and the other modules' adoption of them remain separate changes.

From this directory, run:

```sh
./check
```

That command builds both Required Checkers independently and runs the complete formal-authority replay and regression suite.

## Independently verified release

The first post-cutover kernel release is `kernel-v1.0.0`, published at the immutable local address:

```text
version: kernel-v1.0.0
digest:  sha256:b9dbbdb853f9168bd4377f45ade39609cfbe89f0a9604936c637bfaf40d1faf1
path:    releases/kernel-v1.0.0/b9dbbdb853f9168bd4377f45ade39609cfbe89f0a9604936c637bfaf40d1faf1
```

It contains independently built Rust and CGO-disabled Go Required Checkers for local `darwin-arm64` use and the Fly.io `linux-arm64` deployment target. The manifest binds exact executable and source digests, build commands and toolchain identities, Checker Contract ID, Foundation Root, process protocol v1, conformance-vector evidence, and complete replay evidence from both targets.

Fetch and verify by explicit version and digest; there is no mutable `latest` reference:

```sh
./release fetch \
  --registry releases \
  --version kernel-v1.0.0 \
  --digest sha256:b9dbbdb853f9168bd4377f45ade39609cfbe89f0a9604936c637bfaf40d1faf1 \
  --destination /an/empty/destination

./verify-release \
  releases/kernel-v1.0.0/b9dbbdb853f9168bd4377f45ade39609cfbe89f0a9604936c637bfaf40d1faf1 \
  kernel-v1.0.0 \
  sha256:b9dbbdb853f9168bd4377f45ade39609cfbe89f0a9604936c637bfaf40d1faf1
```

Pass `--replay darwin-arm64` or `--replay linux-arm64` to the verifier on a matching host to rerun the complete suite through the released artifacts without rebuilding them. The stable executable/process surface and non-API boundary are documented in `docs/kernel-release-v1.md` and in the bundle's `README.md`.

Publishing the bundle does not adopt it. The integration release boundary verifies that `corpus-platform/kernel.lock`, the logical `corpus-platform/official/head`, and arbitrary platform bytes remain untouched without incorporating platform state into the kernel release identity.
