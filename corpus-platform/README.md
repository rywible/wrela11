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

`createCorpusHttpServer` from `@wrela/corpus-platform/http` exposes generic `POST /operations/<operation>` routes. The JSON body carries `authoringProtocolVersion` and `input`; the route supplies the operation name. `createLiteralMcpTools` from `@wrela/corpus-platform/mcp` returns literal tool descriptors with JSON input schemas and the same envelope in `structuredContent`.

## Operation extensions

Operation contributions are discovered deterministically from files named `*.operation.ts`, `*.operation.js`, or `*.operation.mjs`. Each module exports one `operation` containing its name, description, JSON input schema, input guard, and core executor. The built-in discovery directory is `packages/authoring/src/operations/`; tests or another composition root may pass additional directories to `createFixtureCorpusOperations`.

Adding a contribution does not modify a shared switch or hand-maintained operation registry. The generic service, HTTP routing, capability reporting, and MCP tool projection consume the discovered descriptors automatically. Duplicate operation names fail service construction.

## Deterministic fixture

`FIXTURE_CORPUS_STATE` is the only state used by this slice. It pins the approved Checker Contract ID and Foundation Root plus the Checker Contract's empty Corpus Root. The kernel manifest, Required Checker artifact digests, and Semantic Root are explicitly fixture identities, not a released kernel adoption or Wrela release endorsement. The fixture performs no Corpus Admission, official corpus mutation, network call, hosted read, or local kernel-store operation.

Real kernel adoption, Tigris publication, Fly deployment and authentication, Authoring Model lowering, inspection, catalog, and search behavior belong to their later milestone tickets and are absent here.

Node.js 24 or newer is required for direct execution of the repository's erasable TypeScript sources.

From this directory, run:

```sh
./check
```
