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

`corpus_status` reports the Checker Contract, Authoring Protocol, Semantic Root Manifest, and Search Overlay compatibility strata; the active fixture kernel release and Required Checker artifact identities; the Foundation Root; pinned Semantic Root; official Corpus Root and head generation; and the sorted supported-operation capabilities. Its additive `compatibilityTrace` associates each stratum with the exact immutable declaration or release manifest that selected it. The trace contains only public content identities and declaration kinds, never Tigris keys, bucket paths, or another storage-layout version.

The trace reports Semantic Root availability separately from endorsement. A root may be `constructible` or `hosted` while its endorsement remains `not_endorsed`. An `endorsed` result additionally names one Wrela version, the exact Semantic Root and Semantic Root Manifest version it selected, and the content identity of its retained Wrela release declaration. The fixture-owned declaration registry resolves every selector from exact retained bytes, rechecks its SHA-256 content identity, and derives the reported versions and roots from the declaration. Service construction rejects missing declarations, storage-location selectors, inconsistent release data, and selector/endorsement mismatches rather than guessing which identity was intended.

`corpus_inspect` reads one exact `claim`, `proof`, `derived_object`, or `certification_manifest` identity at an explicit snapshot generation. Its result includes the explicit identity domain, calculated content identity, a discriminated projection of the canonical content, complete canonical bytes in base64, declared dependencies, and establishing Proof information. Claim, Derived Object, and Proof projections expose typed terms, formulas, dependencies, Proof format, and every Proof step without requiring knowledge of the private Checker binary tags. The raw bytes remain a separate read-only inspection field; no operation in this slice accepts them as authoring input.

A Realization remains a Checker-native Claim rather than acquiring a new formal node kind or identity domain. The fixture projects its exact Solve Demand, Mechanism, Target Profile, environment, exact-behavior satisfaction, Realization Claim, and establishing Proof as typed, read-only inspection data. Its deterministic example is the degenerate identity case: the certified empty-set Derived Object supplies the permitted behavior, operational behavior, target/environment values, and trace, and the Realization Claim proves those exact behaviors equal.

A Derived Object certification remains the native exact Derived Object and uniqueness-Claim pair outside the object's formal identity. Separately, the published SDK fixture contains an addressable `certification_manifest` inspection record. That record uses the explicit digest domain `WRELA-CERTIFICATION-MANIFEST-ID-V1`; it is not a Checker-native Claim, Proof, or Derived Object identity. Its content binds the exact source identity, Semantic Root, Solve Demand, Target Profile, environment, Mechanism, Realization Claim, establishing Proof, and Corpus Root. Inspection exposes both the native certification pair and this publication record without moving either into the formal object's identity.

A Corpus Proof's node bytes are not a complete Checker invocation. Its inspection result therefore includes a typed `replay` envelope with the Checker Contract ID, process protocol version, expected accepted Claim and Proof identities, and the exact complete WRCI checking request. The full request is replay evidence only and is accepted identically by both immutable released Required Checkers; the isolated node bytes are rejected as an incomplete request.

`corpus_graph` traverses the exact relationships exposed by that snapshot. Every request supplies an exact root, `upstream` or `downstream` direction, and all four bounds: `maxDepth`, `maxNodes`, `maxEdges`, and `maxWork`. A work unit is one incident edge examined by the deterministic breadth-first traversal, including a frontier peek used to establish depth truncation. Public requests are capped at depth 16, 256 nodes, 512 edges, and 1,024 work units. Immutable snapshot-time record and adjacency indexes make identity lookup and traversal independent of unrelated snapshot size. A zero work budget returns the root and conservatively reports `max_work` without reading adjacency. The result echoes the requested bounds and reports whether `max_depth`, `max_nodes`, `max_edges`, or `max_work` truncated the stable result prefix, together with the observed depth, node count, edge count, and work.

Graph edges retain one canonical source-to-target orientation even for downstream traversal:

- `declares_claim_dependency` and `declares_derived_object_dependency` point from content to a dependency committed by that source identity;
- `proof_establishes_claim` points from a Proof to the exact Claim it establishes. A Corpus Proof embeds that Claim and marks the edge as contributing to its identity; a bare establishing Proof is linked through its exact evidence context and does not;
- `derived_object_certified_by_uniqueness_claim` points from a Derived Object to the exact certification Claim but is explicitly not part of the object's identity.
- `manifest_binds_*` edges point from the digest-addressed Certification Manifest to its exact source, Semantic Root, Solve Demand, Target Profile, environment, Mechanism, Realization Claim, establishing Proof, and Corpus Root. Every binding contributes to the manifest identity, not to a Checker-native formal identity.

Both operations report `malformed_identity`, `unknown_identity`, `kind_mismatch`, and `generation_unavailable` as stable domain diagnostics. They use only identity-addressed fixture snapshots, never mutable catalog names or a Search Overlay, and do not mutate official state. Fixture state, its indexes, and every nested inspection value are deeply frozen. Each successful operation returns a separate defensive deeply immutable copy, so caller mutation cannot affect the fixture or a later response.

### Catalog Name Bindings

`corpus_bind_name` creates or revises a non-formal catalog Name Binding. Its input selects the exact official snapshot with `expectedCorpusRoot`, supplies `expectedRevision` (`null` for creation), and records:

- a `public` scope or a `project` scope with an exact project identifier;
- a stable lowercase ASCII path key;
- an optional well-formed Unicode display label;
- an exact `formal_object`, `claim`, or `proof` identity; and
- actor metadata taken from the authenticated request context rather than spoofable request JSON.

The fixture verifies the declared kind and identity against its deterministic official-snapshot records before writing. Each successful change creates an immutable binding record with a per-binding revision and catalog-wide revision, then conditionally replaces the fixture catalog head. Repeating the same requested binding returns `unchanged` without adding a revision. A stale revision returns `catalog_conflict` with the current binding and revision.

`corpus_resolve_name` takes one exact scope and key. It does not use prefixes, fuzzy matching, search state, another project, or public/project fallback. Omitting `revision` returns the current binding; supplying it resolves that exact retained historical revision. A miss returns `catalog_name_not_found`.

Catalog storage is disjoint from `FIXTURE_CORPUS_STATE`. Binding or resolving a name cannot change canonical content, Checker results, Certified Corpus State, the pinned Semantic Root, or the Corpus Root. Pinned semantic bindings remain immutable Semantic Root content; neither catalog operation exposes a way to create or revise them.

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

`createCorpusHttpServer` from `@wrela/corpus-platform/http` exposes generic `POST /operations/<operation>` routes. The JSON body carries `authoringProtocolVersion`, `input`, and the required `writePreconditions` for a write; the route supplies the operation name. Malformed routes and asynchronous handler failures are contained in a JSON envelope. `createLiteralMcpTools` from `@wrela/corpus-platform/mcp` returns literal tool descriptors with JSON input schemas and the same envelope in `structuredContent`; write descriptors require the corresponding preconditions, and `invokeLiteralMcpTool` is the generic dispatch seam. The MCP version schema accepts any string so unsupported versions reach the shared core diagnostic.

Core invocation also receives an `OperationRequestContext` through a separate argument that request JSON cannot spoof. Its minimal `authenticated` value contains only a subject, plus the source transport. CLI accepts that context directly; HTTP and MCP accept `resolveRequestContext` callbacks. These are authentication handoff seams only: this slice parses no bearer token, makes no authorization decision, and implements no #33 authentication policy.

## Operation extensions

Operation contributions are discovered deterministically from files named `*.operation.ts`, `*.operation.js`, or `*.operation.mjs`. Each module exports one `operation` containing its name, description, JSON input schema, input guard, and core executor. The executor returns an explicit `OperationExecution`: either `{ kind: "success", result }` or `{ kind: "diagnostic", code, stage, diagnostic }`. The built-in discovery directory is `packages/authoring/src/operations/`; tests or another composition root may pass additional directories to `createFixtureCorpusOperations`.

Adding a contribution does not modify a shared switch or hand-maintained operation registry. The generic service, HTTP routing, capability reporting, and MCP tool projection consume the discovered descriptors automatically. Duplicate operation names fail service construction.

The optional `writeCompatibility` metadata is runtime-validated as an exact declaration before discovery, service construction, or MCP projection can expose an operation. It is either absent or contains exactly `searchOverlaySchema: "required" | "not_applicable"`; malformed JavaScript contributions are rejected rather than treated as reads.

## Write compatibility preconditions

A write contribution declares `writeCompatibility`; its presence marks the operation as a write and states whether the Search Overlay schema is relevant. Before validating operation input or invoking the executor, the shared operation service requires `writePreconditions` containing the expected Checker Contract ID, Foundation Root, Semantic Root Manifest version, and exact Semantic Root. A Search Overlay write also requires the expected Search Overlay schema. The request's existing `authoringProtocolVersion` is the Authoring Protocol precondition.

```json
{
  "authoringProtocolVersion": "1.0",
  "operation": "example_write",
  "writePreconditions": {
    "checkerContractId": "1432546f23540c788088e2c5a0bd6ba9adb6eaa72db0cd1200dbd3f2498e1b65",
    "foundationRoot": "522b9bd8f0461e1db27dfa301c299628676893e67afe9615b38275ceb16cd17e",
    "semanticRootManifestVersion": "1",
    "semanticRoot": "e9270d1ae9e62e7b9efe7c703b5d7e1494fe5e7fcd45bf3a44e977e99841ee93",
    "searchOverlaySchema": "1"
  },
  "input": {}
}
```

Missing declarations produce `invalid_write_preconditions`. Exact mismatches produce the distinct stable codes `checker_contract_mismatch`, `foundation_root_mismatch`, `semantic_root_manifest_version_mismatch`, `semantic_root_mismatch`, and, when relevant, `search_overlay_schema_mismatch`, each with the active value in `expected` and the request value in `actual`. No path silently migrates or rewrites the request. The live Corpus Root remains an observed checkpoint rather than a compatibility veto, preserving later recheck-on-live-state admission semantics.

The Authoring Protocol and Search Overlay selectors resolve to separate content-addressed declarations under `packages/protocol/declarations/`. Protocol v1 permits additive fields while retaining existing field meanings. Portable additions travel in the optional `extensions` object on the request or its write preconditions; v1 readers ignore entries they do not implement, and every adapter, including the closed MCP envelope schema, accepts that bag. A request that claims a new major is rejected until that major has its own declaration and implementation; this slice does not reinterpret v1 lowering or field meanings.

## Disposable Search Overlay

The fixture exposes `corpus_search`, `corpus_index_status`, `corpus_delete_index`, and `corpus_rebuild_index` through the same core, JSON CLI, HTTP, and MCP operation spine. A search request declares its matching mode and page size explicitly:

```json
{
  "authoringProtocolVersion": "1.0",
  "operation": "corpus_search",
  "input": {
    "mode": "token",
    "query": "claim",
    "limit": 10
  }
}
```

`exact` matches a complete schema-normalized identity, Name Binding key, or display label. `prefix` matches a prefix of one of those complete terms. Search Overlay schema 1 folds only ASCII `A` through `Z` to `a` through `z` and preserves every other UTF-16 code unit; it never delegates case conversion to the host Unicode table. `token` requires every schema-normalized ASCII alphanumeric token in the query to occur in the indexed identity, target kind, key, or display label. Results use one stable schema-owned order derived from the complete Name Binding scope and key, target kind, and target identity. Project identifiers remain present in indexed bindings and search results, so equally named public or project bindings never collapse. There is no score, embedding, external service, locale-sensitive collation, or nondeterministic ranking.

Each successful search identifies the active index generation, source Corpus Root, catalog revision, and Search Overlay schema. Pages report the requested limit, total and returned counts, and an optional opaque cursor. A cursor carries a fixed-size SHA-256 digest of the normalized query's canonical JSON string, plus the exact immutable generation, mode, and next offset. Every emitted cursor therefore remains inside the public cursor bound and cannot be replayed against another query or result set.

The published synchronous bounds are part of the recorded build configuration:

- 1,000 Formal Corpus records and 32,000 catalog bindings per build;
- 256 UTF-8 bytes per formal identity or project identifier and 512 each per catalog key or display label;
- 32 bindings, 16,384 pre-normalization source bytes, 128 tokens, and 64 UTF-8 bytes per token in one search document;
- 4,194,304 pre-normalization source bytes in one generation;
- 256 UTF-8 bytes per query, 1,024 UTF-8 bytes per cursor, and 50 results per page; and
- three compare-and-swap attempts for a conflicting delete or rebuild.

The builder enforces source-string and aggregate source-byte bounds before normalization or token extraction. Every generation is complete immutable JSON content derived only from its source snapshot, schema, and recorded configuration. Its SHA-256 content digest is also its generation identity. A rebuild reads its candidate head before capturing the source snapshot, uploads immutable content before publication, and swaps the search head conditionally; a conflict retries from a newly ordered head/source pair. The store verifies generation identity before retention. Rebuilding an unchanged source therefore produces byte-identical content and the same generation even though the mutable head revision advances.

`corpus_delete_index` atomically clears only the active search-head pointer. General search then returns `index_unavailable`; `corpus_index_status` reports no active index. The `SearchOverlaySource` boundary owns durable exact `inspectExact` and `resolveExactName` reads separately, so deleting or rebuilding the projection cannot mutate or hide the Formal Corpus or catalog. Fixture operation composition gives search, bind, and resolve the same catalog store: a rebuild captures one catalog revision and its complete current bindings, while exact resolution continues against that catalog after deletion. Immutable generations left unreachable by a head change are safe for later disposal.

## Deterministic fixture

`FIXTURE_CORPUS_STATE` pins the approved Checker Contract ID and Foundation Root plus one reviewed official admission. The inspection fixture exposes that admission's exact formal identities as structured canonical content, includes the complete accepted WRCI replay request, and publishes a separately digest-addressed Certification Manifest record. Search projects only native Claim, Proof, and Derived Object records from the inspection snapshot whose generation and Corpus Root exactly match the official head. A Realization therefore remains its native Claim. The non-native Certification Manifest stays exactly inspectable publication metadata but is excluded from formal discovery. Catalog `formal_object` bindings map back to the native `derived_object` search target; every other exact catalog kind is preserved. The fixture imports only reviewed identities, certification, and checkpoints; it does not reproduce a canonical encoder or Corpus Root calculation. The separate fixture catalog holds only immutable Name Binding history and its mutable head. Its content-addressed kernel release manifest and Required Checker artifact digests remain fixture identities rather than a platform kernel adoption. The Semantic Root is endorsed only for the versioned `wrela-fixture-v1` test release through its retained Wrela declaration; that is distinct from production deployment or official corpus hosting. Runtime fixture use performs no Corpus Admission, official corpus mutation, network call, hosted read, or local kernel-store operation.

The status and inspection operations use the deterministic formal fixture. The
separate catalog fixture holds immutable Name Binding history behind a mutable
head, and the Search Overlay fixture is a disposable projection behind its own
mutable head. None silently follows the hosted official head. Real kernel
adoption, Fly authentication, Authoring Model lowering, and durable hosted
composition of inspection, catalog, and search remain owned by later milestone
tickets. The official publication repository below is independent of all three
fixtures.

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
