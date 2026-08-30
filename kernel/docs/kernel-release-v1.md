# Kernel release public boundary

A Wrela kernel release is an immutable formal-authority implementation artifact. It contains two independently built Required Checker executables for each declared target, the exact Checker Contract and compatibility evidence, build identities, and complete replay evidence. It does not adopt itself into corpus-platform and does not move an official corpus head.

Formal authority remains the Checker Contract together with unanimous acceptance of the same canonical bytes by every Required Checker. No executable, bundle, manifest, or publisher grants formal status.

## Stable process boundary

Corpus-platform consumers invoke only the released executables as separate processes. They do not import Checker source, parsers, validation code, stores, or in-memory representations. Both processes receive equivalent coordinator-owned private views and the same exact canonical request bytes.

Process protocol version 1 is the stable compatibility surface. Its canonical invocation forms and byte-exact responses are normative in `compatibility/kernel/docs/checker-contract-v1.md`. The ordinary checking form begins with:

```text
CHECKER REQUEST_PATH
```

The released executables also implement the contract's versioned genesis, validation, proposal, preparation, warm-check, replay, and rebuild process operations. Paths are transport locators for coordinator-owned snapshots; paths, diagnostics, implementation files, and private view layouts are not request bytes or public compatibility identities. A consumer must compare each Required Checker's exit status and complete standard output, and may never select one implementation when the pair disagrees.

No library or implementation-private API is part of this release. The public identities are the release version and bundle digest, Checker Contract ID, Foundation Root, process protocol version, conformance-vector digest, executable digests, and declared toolchain identities in `manifest.json`.

## Verification and replay

Fetch by an explicit version and digest. There is no `latest` reference. From a fetched bundle, use the independent verifier from a trusted checkout or the digest-bound copy in the bundle:

```text
./verify-release BUNDLE VERSION sha256:DIGEST
./verify-release BUNDLE VERSION sha256:DIGEST --replay TARGET
```

Verification checks the immutable bundle address, every recorded file and executable digest, source revision, toolchain evidence, Checker Contract and Foundation identities, protocol version, and conformance vectors. Replay runs the complete Checker Contract, cold/warm corpus replay, malformed-input, accepted-vector, rejected-vector, adversarial, and regression suites through the released executables without rebuilding them.
