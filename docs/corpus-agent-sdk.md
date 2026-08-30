# Corpus Agent SDK design

Status: confirmed design for the milestone that must complete before F0 ticket #9. This document does not change Checker Contract version 1, reopen completed ticket #8, or implement the SDK.

## Purpose

The Corpus Agent SDK is the supported interface through which coding agents discover, construct, check, admit, and inspect formal knowledge. An author must not need to encode canonical binary files, manipulate a Required Checker's private store, edit a Required Checker, or understand de Bruijn indices and binary tags to contribute useful checked knowledge.

The repository-owned TypeScript authoring module is the core interface. A structured protocol, CLI, hosted MCP server, and Codex skill are thin adapters over that module rather than independent implementations of formal construction.

The milestone succeeds when a fresh coding agent, given only the SDK documentation, Codex skill, MCP endpoint, and private token, can:

1. discover existing formal knowledge;
2. construct a useful Claim and Proof with the typed Authoring Model;
3. check and admit them through both Required Checkers without changing either Checker;
4. bind a friendly name to the admitted identity;
5. delete and rebuild the Search Overlay index; and
6. rediscover and inspect the admitted content after the rebuild.

The evaluation starts from a known pre-evaluation bucket snapshot and runs against a temporary copy-on-write fork so repeated evaluations exercise a first admission without polluting or being short-circuited by the official corpus.

## Authority model

The SDK does not create a new source of formal authority.

| Concern | Authority | Explicitly non-authoritative |
| --- | --- | --- |
| Formal validity | Checker Contract and unanimous acceptance by the Required Checkers | SDK, coordinator, MCP server, author, names, search index |
| Reusable accepted state | Certified Corpus State authenticated to its Corpus Root by each Required Checker | Tigris object names, caches, catalog records |
| Official publication and retention | Hosted coordinator operating the official head | Formal validity itself |
| Wrela language endorsement | Reviewed, versioned release declaration in `wrela/` selecting a Semantic Root | Merely hosting or naming a Semantic Root |
| Discovery | Durable catalog plus rebuildable Search Overlay index | Claim or Proof identity and truth |

Anyone may construct a Semantic Root. Only a reviewed Wrela release declaration endorses one as an official Wrela Semantic Root. Formal validity and permission to publish are separate: both Required Checkers decide the former; the hosted service's authorization policy decides the latter.

## Repository architecture

The repository becomes a single monorepo with four deliberately separated areas:

```text
kernel/             Checker Contract, independent Rust and Go Checkers, vectors
corpus-platform/    authoring, hosted corpus, protocol, client, MCP, deployment
wrela/              language semantics, compiler/search, releases, host tooling
integration/        cross-boundary and acceptance tests only
```

Root `CONTEXT.md`, `AGENTS.md`, and `docs/adr/` remain shared because this is one domain context. The root `AGENTS.md` maps each working area to its own check command. There is no aggregate root `./check` contract:

```text
kernel/check
corpus-platform/check
wrela/check
integration/check
```

CI selects checks by changed path and may run more than one for a cross-boundary change. `integration/` contains no production library.

Dependencies follow these directions:

- `kernel/` does not import `corpus-platform/` or `wrela/`. The two Checker implementations share only the written contract and conformance vectors, never parsers, validation code, stores, or internal representations.
- `corpus-platform/` consumes the public Checker process protocol and a pinned kernel release. It never imports Checker source or a private parser.
- `wrela/` consumes the public corpus client/protocol and exact released kernel identities. The platform never imports Wrela compiler or semantic internals.
- `integration/` may compose released surfaces from all three areas to test their boundaries.

The initial `corpus-platform/` shape is:

```text
corpus-platform/
  packages/protocol/
  packages/authoring/
  packages/client/
  apps/server/
  skills/corpus-agent/
  deploy/fly/
```

The authoring package is the deep module: typed inputs go in; deterministic canonical candidates, identities, and structured diagnostics come out. CLI, MCP, and Codex-specific code translate transport and presentation only.

### Kernel releases and change firewall

The kernel has its own releases inside the monorepo. A release contains the Rust and Go executables and digests, Checker Contract ID, Foundation Root, process protocol version, conformance-vector digest, and pinned build toolchains. `corpus-platform/kernel.lock` explicitly adopts one release; source proximity never causes an implicit upgrade.

Kernel changes are classified as implementation-only, Checker Contract, or Foundation changes. Ordinary pull requests that mix a kernel release with its platform adoption are blocked. The normal sequence is a reviewed kernel change and release followed by a separate platform lock update; an exceptional cross-boundary migration must declare itself and run all affected checks.

The kernel, corpus platform, and Wrela language use independent version lines such as `kernel-v*`, `corpus-v*`, and `wrela-v*`. There is no monorepo-wide product version.

The default branch should require pull requests, prevent force-pushes and deletion, run the path-policy check, and route kernel changes through ownership rules. While there is only one maintainer, ownership is routing and visibility rather than a fictional second-person approval requirement; a distinct kernel-owner approval becomes mandatory when a second trusted maintainer exists.

## Hosted topology

Milestone 1 is cloud-dependent. It does not ship a local corpus replica, an offline Required Checker workflow, local Corpus Admission, or a persistent author workspace.

One private Fly.io application serves the structured API and streamable-HTTP MCP endpoint. Its image may bundle the pinned released Rust and Go executables, but it invokes them as separate child processes with separate private views. Fly-local disk is disposable scratch and cache, never the durable corpus.

One private, snapshot-enabled, single-region Tigris bucket is the durable store. No PostgreSQL or other coordination database is required. The service relies on immutable objects, strong reads of an individual object, and conditional `If-Match`/`If-None-Match` writes to a singleton head. The bucket is created with snapshots enabled so acceptance evaluation can use copy-on-write forks.

Milestone 1 uses one private bearer token whose holder may author and publish. Tigris credentials remain only on the server. OAuth, multiple principals, roles, signed heads, external witnesses, and client-side rollback pinning are deferred until a second principal or a stronger threat model makes them necessary. Operator rollback of the private bucket is outside the milestone threat model.

## Durable data model

The hosted store preserves the Checker Contract's exact canonical artifacts and adds only publication metadata. The logical records below are normative; physical Tigris key names are an internal storage choice and are not part of the public SDK protocol.

| Record | Mutability | Role |
| --- | --- | --- |
| Canonical Claim, Derived Object, and Proof bytes | Immutable, content-addressed | Formal content inspected and reused by identity |
| Canonical checking requests | Immutable, digest-addressed | Exact replay inputs; official requests contain zero WRCI Name Bindings |
| Acceptance Journal generation and compact `WRCS` frontier | Immutable | One complete ordered state identified by a Corpus Root |
| Rust and Go Checker-view generations | Immutable | Separately prepared and validated reusable views for the same state |
| Corpus commit manifest | Immutable | Binds prior and next roots, admission identities, request digests, both Checker results, and all published artifact references |
| `official/head` | Mutable only by CAS | Singleton pointer to one complete committed generation |
| Catalog binding/history records | Mutable only by per-record CAS; history retained | Non-formal names, provenance, and measurements |
| Search index generation | Immutable and disposable | Derived exact/prefix/token discovery data |
| `search/head` | Mutable only by CAS | Pointer to one complete index generation |

The official head contains, at minimum, its format version and generation, Checker Contract ID, Foundation Root, complete Corpus Root checkpoint and leaf count, and digest-verified references to the journal, compact state, commit manifest, and both Checker views. It points only to immutable objects. Catalog and search revisions are kept outside the formal head so their mutation cannot change the Corpus Root.

Admitted canonical content, journal generations, and commit manifests are retained permanently. The current and two preceding materialized Checker-view generations are retained; older views may be rebuilt from canonical content and the journal. Unreachable staging objects are garbage-collected after seven days. Catalog history is retained. Search indexes and Fly caches are disposable.

## Publication transaction

`official/head` is the single commit boundary:

1. Read and validate the live head and its ETag.
2. Give each Required Checker the same exact candidate request and equivalent private prior view.
3. Require byte-for-byte agreement on acceptance, Claim ID, Proof ID, proposed Corpus Root, and compact state.
4. Have each Checker independently prepare and validate its next immutable view.
5. Upload the immutable canonical artifacts, journal generation, views, and commit manifest.
6. Replace `official/head` with `If-Match: <observed-etag>`.

A crash before step 6 leaves only unreachable staging; a successful step 6 publishes the complete generation. A failed conditional write means another writer committed first. The loser discards its proposed publication, rereads the new head, rechecks against that live state, and retries. The service never chooses one Checker's output and never exposes a half-published generation.

This creates one official linear Acceptance Journal even when agents begin concurrently from the same Corpus Root. Commit order is the order of successful head replacements; it is deterministic once published, but the design does not pretend network scheduling has a deterministic winner.

## Authoring Model

The TypeScript Authoring Model provides typed builders for primitive formulas, Claims, Derived Objects, Proof steps, and declared dependencies. Authors use named binders, request-local handles, and exact identities for already accepted dependencies. The implementation owns binder resolution, scope checking, de Bruijn conversion, canonical field order, binary tags and widths, hashing preimages, and deterministic lowering.

The MCP authoring surface has no raw-canonical-byte escape hatch. Canonical bytes remain downloadable for inspection and replay, but submitting them directly is an expert kernel/process operation outside the supported agent-authoring interface.

Deterministic lowering is a protocol guarantee: semantically identical Authoring Model input under the same Authoring Protocol version produces the same canonical nodes and identities regardless of object insertion order. A breaking change to lowering requires a new Authoring Protocol major version; it never silently reinterprets an existing canonical identity.

## Candidate Bundles

A Candidate Bundle is one self-contained acyclic request containing one or more candidate Claims, Derived Objects, and Proofs. Internal references use local handles; references to existing corpus content use exact kind and identity. Friendly names are resolved before construction and are never formal dependencies.

The bundle envelope declares the Authoring Protocol version, expected Checker Contract ID, and expected Foundation Root. Admission also carries an idempotency key. Catalog names, provenance, measurements, and search metadata are separate operations and never enter the canonical checking request.

The service rejects duplicate handles, cycles, unresolved references, wrong dependency kinds, and unused declared dependencies. It computes all identities, fixes one deterministic dependency order, and returns the lowered plan for inspection.

`corpus_check` is stateless: it lowers and checks the entire plan against live Certified Corpus State, returns results, and retains no candidate or failed work. `corpus_admit` receives the complete bundle again, rechecks it against the then-live head, and proposes publication. There is no server-side Draft Set, workspace ID, or incremental save operation.

Admission first verifies that the complete dependency-ordered plan can succeed. It then publishes individual admissions in dependency order. The bundle is not an atomic multi-Claim transaction: an infrastructure failure may leave a valid committed prefix. A retry with the same idempotency key discovers that prefix and resumes without duplication. Formal rejection publishes none of the prechecked plan; an infrastructure failure after one or more commits reports the exact committed prefix.

## Concurrency, idempotency, and deduplication

Every admission is evaluated against the live official corpus. An observed Corpus Root is returned for diagnostics but is not a default pinned-base precondition; Certified Corpus State is monotonic within one Checker Contract and Foundation Root, so a stale candidate is automatically rechecked after intervening admissions.

The deduplication identity is `(Checker Contract ID, Foundation Root, Claim ID, Proof ID)`. Re-admitting that exact tuple returns the prior admission and current head without appending another journal leaf. A distinct Proof of the same Claim remains a distinct admissible contribution and is subject to ordinary publication policy.

An idempotency key identifies one logical `corpus_admit` request. Reusing it with the same normalized Candidate Bundle returns or resumes the original result; reusing it with a different bundle is a conflict. Deduplication and idempotency are service behavior, not inputs to formal identity.

Concurrent friendly-name updates are independent of formal admission. Each binding uses compare-and-swap; a collision reports the current binding and revision rather than rolling back an otherwise valid admission.

Checker rejection commits nothing. Checker disagreement, mismatched roots, malformed process output, a crash, or a timeout is Checker Divergence or an infrastructure failure, commits nothing for that admission, and returns both Checker results in structured diagnostics.

## Public interfaces

All adapters use the same versioned structured protocol and return the same outcome and diagnostic shapes. The CLI supports machine-readable JSON without scraping human prose. The hosted MCP server uses streamable HTTPS. The repository-owned Codex skill teaches an agent the intended discovery-author-check-admit-inspect sequence and calls the real MCP tools; it does not reproduce encoders in prompt text.

Milestone 1 exposes these MCP operations:

- `corpus_status`
- `corpus_search`
- `corpus_resolve_name`
- `corpus_inspect`
- `corpus_graph`
- `corpus_check`
- `corpus_admit`
- `corpus_bind_name`
- `corpus_index_status`
- `corpus_delete_index`
- `corpus_rebuild_index`

Reads and stateless checks may run concurrently. Admissions serialize only at the official-head compare-and-swap. All milestone operations are synchronous and bounded to fit an ordinary Codex tool call; work that cannot meet the published bound must become a later job API rather than holding an MCP call indefinitely.

`corpus_inspect` renders canonical structure, declared dependencies, raw canonical bytes, identities, establishing Proofs, admission information, and available catalog metadata. `corpus_graph` traverses exact dependency edges with bounded depth and result size. Neither invents edges from names or search ranking.

## Diagnostics and Semantic Traces

Every response has a stable outcome code, protocol version, stage, structured path into the Authoring Model, local handle when applicable, observed Corpus Root, and expected versus actual identity/version fields. Proof failures may identify a Proof Tape step. Dual checking reports separate Rust and Go results even when they agree; divergence never collapses into a generic rejection.

Human text is explanatory and may improve without a protocol break. Agents branch on stable codes and fields, not message strings.

A Semantic Trace is not a checker diagnostic log. It is a structured, non-authoritative projection of a Certification Manifest's exact path from source bytes through Surface Syntax, Semantic Core, Relation or Solve Demand, Claim, Proof, Mechanism, and Realization. Generic Claim checking does not fabricate a Semantic Trace. The Wrela certification pipeline creates it; the SDK stores and inspects it.

## Name Bindings and Search Overlay

Mutable catalog Name Bindings have `project` or `public` scope. `public` means Wrela-wide visibility, not necessarily unauthenticated internet access. Keys are stable lowercase ASCII paths such as `wrela11/nat/successor`; an optional Unicode display label is presentation only. A binding records target kind, exact target identity, scope, revision, and retained history.

Pinned semantic bindings remain immutable content inside a Semantic Root and are not mutable catalog aliases. Candidate Bundles cannot depend on a mutable name: an agent resolves a name to an exact identity first and submits that identity.

The durable catalog is the non-formal source for names, provenance, and measurements. The disposable Search Overlay index records the Corpus Root, catalog revision, and Search Overlay schema from which it was built. Milestone 1 search is deterministic exact, prefix, and token search with stable ordering; it does not use embeddings.

Deleting an index preserves the Formal Corpus and catalog. Direct identity inspection and exact name resolution continue to work while general search returns `index_unavailable`. Rebuild creates a complete new immutable index and atomically replaces `search/head`; readers see either the old complete index or the new complete index, never a partial build.

## Compatibility strata

Four identities or versions evolve independently:

1. Checker Contract ID — canonical formal bytes and validity rules.
2. Authoring Protocol version — typed inputs, deterministic lowering, transport, and diagnostics.
3. Semantic Root Manifest version — the structure used by Wrela releases to select language meaning.
4. Search Overlay schema — disposable catalog projection and query behavior.

Every write declares the versions and exact formal roots it expects. A mismatch is explicit and never triggers implicit migration. Within one released major Authoring Protocol version, additions are backward compatible and existing field meanings do not change. Cross-transport additions use the request or write-precondition `extensions` object so closed host schemas can accept fields intended for later v1 readers. A breaking shape or meaning change requires a new major version. Tigris object layout is not a fifth public compatibility surface.

## Acceptance and failure scenarios

The implementation must demonstrate at least these black-box scenarios:

- Two agents start at the same Corpus Root with different valid bundles. One head CAS wins; the other is rechecked and admitted afterward, producing one linear journal containing both.
- Two agents submit the same Claim and Proof. Exactly one journal leaf exists and both receive the same prior admission identity.
- Two agents submit different Proofs of one Claim. Both may be published as distinct contributions.
- A stale bundle refers only to still-accepted exact dependencies. It is rechecked against the new head and admitted without a manual clone or rebase.
- An admission loses the head CAS after uploading immutable artifacts. Those artifacts remain unreachable staging and do not affect readers.
- A multi-item bundle loses service availability after a valid prefix. Retry resumes from the committed prefix and reports the final complete result.
- The Checkers disagree on bytes, identity, or next root. The head does not move and diagnostics preserve both outcomes.
- Two authors race to bind one catalog key. One CAS wins; the loser sees an explicit binding conflict without changing formal state.
- The search index is deleted. Direct identity and name lookup remain available, general search reports unavailability, rebuild restores deterministic results, and the Corpus Root is unchanged.
- The evaluation bucket fork is destroyed after a successful fresh-agent run; the official bucket is unchanged.

## Milestone exclusions

Milestone 1 deliberately excludes:

- local corpus clones, offline checking or admission, and replica merge;
- persistent server-side author workspaces, draft storage, or failed-candidate retention;
- atomic publication of an entire multi-Claim Candidate Bundle;
- OAuth, multiple roles, public signup, per-author signatures, and a public transparency witness;
- signed Corpus Roots, client rollback protection, and protection from a malicious bucket operator;
- embeddings, nondeterministic ranking, and non-rebuildable search state;
- changing the Checker Contract, adding domain-specific Checker rules, or sharing implementation code between Required Checkers; and
- revising the mathematical scope of F0 tickets #9–#20.

## Delivery ordering

The complete Corpus Agent SDK milestone, including its hosted acceptance evaluation, blocks F0 ticket #9. Ticket #8 remains closed. Tickets #9–#20 keep their mathematical and F0 responsibilities but are revised to use the supported SDK, hosted official corpus, and structured inspection surfaces instead of creating private encoders, editing Checkers, or depending on a local corpus-store workflow.

The SDK work belongs to a separate milestone/spec issue with its own implementation sub-issues. Those sub-issues are derived only after the SDK spec issue is approved; they do not replace or renumber the existing F0 sequence.
