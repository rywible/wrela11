# Corpus platform

`corpus-platform/` is the home of the Authoring Model, public corpus protocol, clients, hosted corpus service, MCP adapter, agent skill, and deployment configuration.

This module may consume only an explicitly adopted kernel release through the public Required Checker process protocol. It must not import Checker source, private parsers, validation logic, internal representations, or stores, and it must not import Wrela compiler or semantic internals.

## Public operation spine

The TypeScript package `@wrela/corpus-platform` owns operation validation, domain execution, and the versioned result envelope. The JSON CLI, HTTP endpoint, and literal MCP adapter only translate their transports and invoke that core.

Every request declares `authoringProtocolVersion`. The initial request shape is:

```json
{
  "authoringProtocolVersion": "1.0",
  "operation": "corpus_status",
  "input": {}
}
```

Every response is one `OperationEnvelope` with:

- `authoringProtocolVersion`, `operation`, `outcome`, `stage`, and `observedCorpusRoot` in both variants;
- `result` when `outcome.kind` is `success`; or
- a stable diagnostic code, structured path, expected/actual values when available, and non-normative explanation when `outcome.kind` is `diagnostic`.

The common request diagnostics are `invalid_request`, `unsupported_authoring_protocol`, `operation_not_supported`, and `invalid_operation_input`. An unexpected contributed-operation failure becomes the non-leaking `operation_failed` diagnostic at `operation_execution`; it never rejects the public invocation promise with the thrown error. A contributed operation may also return its own stable domain diagnostic and stage through the same envelope.

`corpus_status` reports the Checker Contract, Authoring Protocol, Semantic Root Manifest, and Search Overlay compatibility strata; the active fixture kernel release and Required Checker artifact identities; the Foundation Root; pinned Semantic Root; official Corpus Root and head generation; and the sorted supported-operation capabilities.

Core library use:

```ts
import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";

const operations = await createFixtureCorpusOperations();
const response = await operations.invoke({
  authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
  operation: "corpus_status",
  input: {},
});
```

The machine-readable CLI reads exactly one JSON value from standard input and writes exactly one JSON envelope to standard output:

```sh
printf '%s\n' '{"authoringProtocolVersion":"1.0","operation":"corpus_status","input":{}}' \
  | node apps/cli/src/main.ts
```

`runJsonCli` from `@wrela/corpus-platform/cli` is the injectable form used by the executable and by other composition roots.

`createCorpusHttpServer` from `@wrela/corpus-platform/http` exposes generic `POST /operations/<operation>` routes. The JSON body carries `authoringProtocolVersion` and `input`; the route supplies the operation name. Malformed routes and asynchronous handler failures are contained in a JSON envelope. `createLiteralMcpTools` from `@wrela/corpus-platform/mcp` returns literal tool descriptors with JSON input schemas and the same envelope in `structuredContent`; `invokeLiteralMcpTool` is its generic dispatch seam. The MCP version schema accepts any string so unsupported versions reach the shared core diagnostic.

Core invocation also receives an `OperationRequestContext` through a separate argument that request JSON cannot spoof. Its minimal `authenticated` value contains only a subject, plus the source transport. CLI accepts that context directly; HTTP and MCP accept `resolveRequestContext` callbacks. These are authentication handoff seams only: this slice parses no bearer token, makes no authorization decision, and implements no #33 authentication policy.

## Operation extensions

Operation contributions are discovered deterministically from files named `*.operation.ts`, `*.operation.js`, or `*.operation.mjs`. Each module exports one `operation` containing its name, description, JSON input schema, input guard, and core executor. The executor returns an explicit `OperationExecution`: either `{ kind: "success", result }` or `{ kind: "diagnostic", code, stage, diagnostic }`. The built-in discovery directory is `packages/authoring/src/operations/`; tests or another composition root may pass additional directories to `createFixtureCorpusOperations`.

Adding a contribution does not modify a shared switch or hand-maintained operation registry. The generic service, HTTP routing, capability reporting, and MCP tool projection consume the discovered descriptors automatically. Duplicate operation names fail service construction.

## Deterministic fixture

`FIXTURE_CORPUS_STATE` is the only state used by the current public operations. It pins the approved Checker Contract ID and Foundation Root plus the Checker Contract's empty Corpus Root. The kernel manifest, Required Checker artifact digests, and Semantic Root are explicitly fixture identities, not a released kernel adoption or Wrela release endorsement. The fixture performs no Corpus Admission, official corpus mutation, network call, hosted read, or local kernel-store operation.

The status operation still uses this fixture; it does not silently follow the
official head. Real kernel adoption, Fly deployment and authentication,
Authoring Model lowering, inspection, catalog, and search behavior belong to
their later milestone tickets and are absent here.

## Official publication storage

`createOfficialCorpusRepository` owns the official publication commit boundary.
It stores canonical records, Acceptance Journal generations, compact Certified
Corpus State, Required Checker view artifacts, and commit manifests as
SHA-256-addressed immutable objects. Repeating an immutable write uses
`If-None-Match: *`, verifies the already-stored bytes on a collision, and keeps
the same storage digest. Canonical-record references separately retain the
formal record kind, the Checker Contract's exact native identity, and the raw
storage digest. The repository verifies the public domain-separated identity
hash over the caller-supplied opaque bytes; it does not parse or encode
canonical records and does not perform Corpus Admission.

`initializeGenesis` installs generation zero idempotently from the Checker
Contract's exact empty `WRAJ` and `WRCS` worked vectors plus caller-supplied
opaque Rust and Go Checker-view artifacts. This does not adopt a kernel release:
the caller supplies the explicit kernel-lock and Semantic Root metadata that the
reader must verify.

`stageNextPublication` uploads every immutable object and its complete commit
manifest without changing the official publication. `publishStaged` first
re-reads and validates the complete staged snapshot, requires both the exact
expected head bytes and its ETag to still be current, then replaces the one
mutable official head with `If-Match`. A different winning head reports
`OfficialHeadConflictError`. An exact staged head observed after an uncertain
conditional-write response is an idempotent success.

`readOfficialSnapshot` exposes no snapshot until it has verified the head and
manifest schemas, every referenced SHA-256 storage digest and byte length,
canonical-record kind and native identity, current and prior generation
continuity, exact kernel-lock and Semantic Root metadata, and agreement between
the canonical `WRAJ`, compact `WRCS`, leaf count, and Corpus Root. WRAJ parsing
also enforces the Checker Contract's 16,777,216-byte journal limit,
1,048,576-byte retained-request limit, and minimum-entry count feasibility
before replay. Object keys are private storage layout, not a public protocol
surface.

The server-only `@wrela/corpus-platform/tigris` adapter uses the AWS S3 client
against Tigris and preserves ETags for conditional writes. Fly-managed
configuration is read only from `BUCKET_NAME`, `AWS_ENDPOINT_URL_S3`,
`AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and optional
`AWS_SESSION_TOKEN`. The default endpoint is `https://t3.storage.dev` and the
default region is `auto`. Configuration and storage errors never include
credential values. The repository uses no database or durable local filesystem
state.

Node.js 24 or newer is required for direct execution of the repository's erasable TypeScript sources.

From this directory, run:

```sh
./check
```
