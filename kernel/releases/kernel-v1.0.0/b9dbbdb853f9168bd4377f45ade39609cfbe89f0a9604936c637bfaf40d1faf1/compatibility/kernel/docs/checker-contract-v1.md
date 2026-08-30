# Checker Contract version 1

This document is the complete implementation-independent contract for the F0
primitive classical first-order, equality, and ZF Proof Tape. The words MUST, MUST
NOT, and REJECT are normative. A Checker implementation is not this contract.

## Canonical envelope

All integers are unsigned, big-endian, and fixed-width. A Proof file is:

| Field | Bytes | Required value |
| --- | ---: | --- |
| marker | 4 | ASCII `WRPF` (`57 52 50 46`) |
| version | 2 | `00 01` |
| node tag | 1 | Proof, `01` |
| payload length | 4 | exact number of remaining bytes |
| payload | declared length | Proof payload below |

Every nested node is `tag:u8 || payload_length:u32 || payload`. A Checker MUST
consume exactly the declared bytes. Truncation, trailing bytes, unknown tags,
wrong fixed payload lengths, length overflow, and non-canonical structure
REJECT. Canonical bytes are never repaired or normalized.

## Primitive terms and formulas

The only primitive term is a bound variable. Its `index` is a de Bruijn index:
zero denotes the nearest enclosing binder, one the next, and so on.

| Tag | Node | Payload |
| ---: | --- | --- |
| `01` | bound variable term | `index:u32` |
| `02` | membership formula | `left:term || right:term` |
| `03` | equality formula | `left:term || right:term` |
| `04` | falsity formula | empty |
| `05` | implication formula | `antecedent:formula || consequent:formula` |
| `06` | universal formula | `body:formula` |

These are all primitive forms. In a scope of depth `d`, every term index MUST
be less than `d`. The body of a universal is checked at `d + 1`. Overflow of
the scope depth REJECTS. Names, free variables, display text, implicit
connectives, and implicit normalization do not occur in canonical content.

### Lifting and substitution

`lift(F, amount, cutoff)` traverses `F`. At the current traversal binder depth,
each term index `k` is unchanged when `k < cutoff` and becomes `k + amount`
otherwise. Traversal into a universal increments `cutoff`. Arithmetic overflow
REJECTS.

`subst(F, t)` removes the outer variable zero from `F`. While traversing below
`b` universals, a term index `k` is transformed as follows:

- if `k = b`, replace it with `lift(t, b, 0)`;
- if `k > b`, replace it with `k - 1`;
- if `k < b`, leave it unchanged.

Traversal into a universal increments `b`, initially zero. These operations
are syntactic and exact. In particular, lifting the replacement beneath every
crossed binder is mandatory capture avoidance; a conclusion produced by naive
textual replacement REJECTS.

## Sequents and Proof payload

A judgment is written `d ; Gamma |- A`, where `d` is binder depth, `Gamma` is
an ordered context of assumptions, and `A` is the conclusion. Its canonical
step prefix is:

```text
depth:u32 || assumption_count:u32 || assumptions:formula* || conclusion:formula
```

Every assumption and conclusion MUST be well-scoped at `depth`. Context order
is significant. A Proof payload is:

```text
claim:formula || step_count:u32 || steps:node*
```

The claim MUST be closed. A step node's tag is its primitive rule and its
payload is the complete judgment prefix followed by the rule arguments below.
Every premise is a zero-based `premise_step:u32` strictly less than the current
step number. The final judgment MUST be `0 ; empty |- claim`.

## Primitive rules

Two frames are equal only when binder depths and ordered contexts are
structurally identical. Formula and term equality is structural equality of
their canonical forms.

| Tag | Rule | Arguments and exact validity condition |
| ---: | --- | --- |
| `01` | assumption | `assumption_index:u32`; `A` MUST equal `Gamma[index]`. |
| `02` | weakening | `premise || insertion_index:u32 || inserted:formula`; from `d; Gamma |- A`, produce `d; Gamma[0..i], inserted, Gamma[i..] |- A`, where `0 <= i <= len(Gamma)`. |
| `03` | contraction | `premise || assumption_index:u32`; from a context equal to the result context with a second adjacent copy of `Gamma[i]` inserted at `i+1`, produce the declared result judgment. |
| `04` | exchange | `premise || left_index:u32`; swap exactly the adjacent premise assumptions at `i` and `i+1`; depth and conclusion are unchanged. |
| `05` | falsity elimination | `premise`; from the same frame concluding falsity, conclude the declared `A`. |
| `06` | implication introduction | `premise`; to conclude `A -> B` from `d; Gamma, A |- B`, where `A` is appended at the end of the ordered context. |
| `07` | implication elimination | `major_premise || minor_premise`; from the same frame proving `A -> B` and `A`, conclude `B`. |
| `08` | classical | `premise`; from the same frame proving `(A -> falsity) -> falsity`, conclude `A`. This is the sole primitive classical rule. |
| `09` | universal introduction | `premise`; to conclude `d; Gamma |- forall B`, the premise MUST be `d+1; lift(Gamma,1,0) |- B`. This explicit context lift is the eigenvariable side condition. |
| `10` | universal elimination | `premise || term`; from the same frame proving `forall B`, where `term` is scoped at `d`, conclude exactly `subst(B, term)`. |
| `11` | equality reflexivity | `term`; conclude `term = term` in the declared frame. |
| `12` | equality symmetry | `premise`; from the same frame proving `s = t`, conclude `t = s`. |
| `13` | equality transitivity | `left_premise || right_premise`; from the same frame proving `r = s` and `s = t`, conclude `r = t`. The middle terms MUST be structurally equal. |
| `14` | equality substitution | `equality_premise || property_premise || template:formula`; `template` is scoped at `d+1`. From the same frame proving `s = t` and `subst(template,s)`, conclude exactly `subst(template,t)`. |

## Exact ZF foundation

The Foundation contains ZF without the Axiom of Choice. Its seven
non-schema axioms are Extensionality, Empty Set, Pairing, Union, Power Set,
Infinity, and Foundation. Separation and Replacement are schemas, not labels
that grant authority to a supplied formula. Choice and every other axiom are
absent. Adding one requires a new Checker Contract and Foundation Root.

The following notation is only a compact, non-authoritative rendering of the
primitive formula encoding. `not A` means `A -> falsity`, `A and B` means
`not (A -> not B)`, `A or B` means `not A -> B`, `A iff B` means
`(A -> B) and (B -> A)`, and `exists x. A` means
`not forall x. not A`. Each displayed variable is encoded by the de Bruijn
index determined by its binder.

1. Extensionality: `forall a,b. (forall x. x in a iff x in b) -> a = b`.
2. Empty Set: `exists a. forall x. not x in a`.
3. Pairing: `forall a,b. exists c. forall x. x in c iff (x = a or x = b)`.
4. Union: `forall a. exists u. forall x. x in u iff exists y. (y in a and x in y)`.
5. Power Set: `forall a. exists p. forall x. x in p iff forall y. (y in x -> y in a)`.
6. Infinity: `exists i. ((exists e. e in i and forall z. not z in e) and forall x. (x in i -> exists y. y in i and forall z. z in y iff (z in x or z = x)))`.
7. Foundation: `forall a. ((exists x. x in a) -> exists b. b in a and forall c. (c in a -> not c in b))`.

The leaf rule tags `15` through `21`, in that order, have no arguments. They
accept only a depth-zero, empty-context judgment whose conclusion is the exact
canonical formula above. A formula with an axiom's tag but a different shape
REJECTS.

Tag `22` is Separation. Its arguments are
`parameter_count:u32 || template:formula`. The template is scoped at
`parameter_count+1`; index zero is the selected element and the remaining
indices are exactly the declared parameters. The conclusion MUST be the exact
capture-avoiding encoding of:

```text
forall parameters...,a. exists b. forall x.
  x in b iff (x in a and template(x, parameters...))
```

Tag `23` is Replacement. Its arguments have the same field shape, but the
template is scoped at `parameter_count+2`; index zero is `y`, index one is
`x`, and the remaining indices are exactly the declared parameters. The
conclusion MUST be the exact capture-avoiding encoding of:

```text
forall parameters...,a.
  (forall x. x in a -> exists y.
     (template(x,y,parameters...) and
      forall z. template(x,z,parameters...) -> z = y))
  -> exists b. forall y.
       y in b iff exists x. (x in a and template(x,y,parameters...))
```

Both schema rules require depth zero and an empty context. The Checker parses
the template at exactly its declared scope, simultaneously substitutes the
designated slots while lifting beneath every crossed universal, constructs the
required conclusion, and compares structurally. Undeclared free variables,
wrong parameter counts, capture, textual substitution, alternate binding,
trailing arguments, and merely axiom-like labels REJECT.
`parameter_count` MUST be at most 32; this is checked before allocating its
slot map.

In the uniqueness universal, `z` is de Bruijn index zero and `y` is index one,
so its equality node is exactly `equal(var(0),var(1))`. Index two is `x`;
`equal(var(0),var(2))` would assert `z = x` and MUST REJECT.

This inventory is complete for version 1. Bad premise kinds or indices, a
different declared conclusion, undeclared context changes, out-of-scope terms,
incorrect lifts, and capture-producing substitutions REJECT.

## Processing and resource rules

A Checker MUST read steps once in increasing order and retain only already
checked judgments. It MUST NOT perform proof search, backtracking, forward
reference resolution, human-name lookup, alpha conversion, or implicit
normalization.

The following inclusive limits are part of version 1:

| Resource | Maximum accepted value |
| --- | ---: |
| complete Proof file | 1,048,576 bytes |
| formula nodes on one root-to-leaf path | 64 |
| assumptions in one context | 256 |
| Proof Tape steps | 65,536 |
| canonical bytes in one judgment prefix | 65,536 |
| sum of canonical judgment-prefix lengths across a tape | 524,288 |
| complete durable Acceptance Journal | 16,777,216 bytes |

Zero steps REJECTS. Exceeding any limit REJECTS before allocation based on the
offending count or length. Each step's judgment prefix is first traversed
without constructing a formula or context representation; its per-judgment and
cumulative byte limits are checked before that representation is allocated.
Input streams are read through a 1,048,577-byte bound, so an unbounded stream
is not consumed to completion.

Every durable Acceptance Journal path MUST resolve to a regular file and is
size-checked against 16,777,216 bytes before reading or allocating its content.
It is then read through a 16,777,217-byte bound. After that bounded read, the
opened file and path are inspected again. File type, device/inode identity,
size, mode, modification time, and change time MUST equal the pre-read values;
any change REJECTS. A stream, device, directory, symbolic link, replacement,
concurrent rewrite, growth, or larger regular file therefore REJECTS without
waiting for end-of-stream. Before iterating journal
entries, `leaf_count` MUST be no greater than
`floor((journal_bytes - 15) / 68)`, the number of minimum-size entries that can
remain. Creating an admission that would cross the journal limit REJECTS before
publication and leaves the prior generation unchanged.

A Checker recognizes no types, typed values, Wrela syntax, Semantic Core
constructs, target instructions, mechanisms, or domain-specific decision
procedures. Such content has no primitive tag and REJECTS if presented as
Checker input.

## Canonical Foundation manifest

The immutable Foundation manifest uses the ordinary envelope shape with marker
`WRFM`, version `00 01`, node tag `01`, and an exact remaining-byte length. Its
payload is:

```text
contract_version:u16 = 0001
term_tag_count:u8 = 01 || term_tags: 01
formula_tag_count:u8 = 05 || formula_tags: 02..06
logical_equality_rule_count:u8 = 0e || rule_tags: 01..0e
non_schema_axiom_count:u8 = 07
  || (axiom_rule_tag:u8 || canonical_axiom_formula) * 7
schema_rule_count:u8 = 02 || schema_rule_tags: 16 17
```

The axiom entries are ordered exactly as the list above. There are no optional
fields, names, labels, or extensions. A Required Checker constructs this
manifest independently and accepts only byte-for-byte equality. The Foundation
Root is lowercase hexadecimal:

```text
SHA256(ASCII("WRELA-FOUNDATION-ROOT-V1") || 00 || complete_manifest)
= 522b9bd8f0461e1db27dfa301c299628676893e67afe9615b38275ceb16cd17e
```

Adding, removing, reordering, or altering any entry therefore REJECTS under
this contract. A future accepted manifest necessarily belongs to another
contract and has a distinct root.

## Foundation worked identities

These fixed values are independently reviewed contract examples, not values a
conformance generator may update from its own constructors:

| Leaf/schema | Claim identity | Proof identity |
| --- | --- | --- |
| Extensionality | `471eb554678a7beefefc316e0f87f0b81dd30e887033fd0ddbc76a9247307ecc` | `a71d626e6a092272d2258296b561a5fd69baa0de7813910d2dd9a3c7fd9a7f5a` |
| Empty Set | `bac4fc5e027099568f1c51d8893921bb3566682836bdf96a1a041e4f0695ec2b` | `96f6849111ff7dc7aa0a0592dc6d94d279b4d5ff5e7840d85567df8bd307a828` |
| Pairing | `6d067a4ab19c2e2e8e9bcfaf55aee88f6dcb852539a6ac791180198ab2220f9a` | `7457f3d55621429a2a5823b94795cd0c8943f576c9dadda9f14e909c7918d8d2` |
| Union | `8f02b7b168fe52dac9ad6dcaf38fa0b966b3be1dee63b2e96ad6bfc83bf779e1` | `4435c56a5998926ca90d3de7c9fd46d17d59db118718133847f5d3c76e7ee395` |
| Power Set | `d786f6337001881e673a710d26c4638ec010dca6708c04c3e126b02eb8fd67c8` | `4ad2329407541487c07e015adbfce64ecbfedace4bde3f89b22f9d50b44da394` |
| Infinity | `87989027544dbdd5dc0cf5fb0c8ba4967d8f1db2af5a097302dc26a11e3613c0` | `2c7f7d9d6e8360911a9830d8262bc9754103d7565d91513971946486cca071ef` |
| Foundation | `0e92a084f19eede03907a51e319314251ce6779090c2b42e267be307e7295465` | `c4fad9f15e49a670e38bea4d771386625b9c90634d56282ff24a8953907226f6` |
| Separation, `x in p` | `31a12113c2b890abeb9e4eb60776f3674d71b3a84d1f3414f4795632fd94e89d` | `1e1c86bcb597c15bed3cb745da5553714193a8e4f300eb8fdf93e4f5c13eaf0c` |
| Replacement, `y = x` | `5d89d6300ebfa1a9b7e327a407dc559a59c3137f89b1f2b4b4194b21f59d3af0` | `1165e4b5fe19c688fdb161bd7d2909fc4133973f642c76fc177f9d318e44b93d` |

The Replacement row's authoritative uninterrupted canonical bytes are the
literal `testdata/f0-03-replacement-z-equals-y.hex` fixture. Its template is
`equal(var(0),var(1))`; the generated functionality consequent contains
`equal(var(0),var(1))` for `z = y`. The paired conformance regression changes
only that consequent to `equal(var(0),var(2))` (`z = x`) and REJECTS.

## Content identities

SHA-256 is applied to these exact byte strings and rendered as 64 lowercase
hex digits:

- Claim identity: `SHA256(ASCII("WRELA-CLAIM-ID-V1") || 00 || claim_formula_node)`.
- Proof identity: `SHA256(ASCII("WRELA-PROOF-ID-V1") || 00 || complete_proof_file)`.

Claim identity is independent of Proof and admission order. Proof identity
commits to exact canonical Proof bytes. Names and diagnostics are not inputs.

For corpus-aware nodes below, the same domains apply to the complete canonical
Claim and Proof nodes rather than to an enclosing checking input. A Derived
Object identity is
`SHA256(ASCII("WRELA-FORMAL-OBJECT-ID-V1") || 00 || complete_derived_object_node)`.

## Certified Corpus State and unanimous admission

Certified Corpus State has marker `WRCS`, version `00 01`, node tag `01`, and
the ordinary exact remaining-byte length. Its payload is:

```text
hash_algorithm:u8 = 01
leaf_count:u64
merkle_root:32
frontier_count:u8
frontier:(level:u8 || subtree_root:32) * frontier_count
```

Hash algorithm `01` is SHA-256 with the RFC 9162 Merkle Tree Hash shape. The
empty tree root is `SHA256(empty)`. A request digest is
`SHA256(ASCII("WRELA-CORPUS-REQUEST-V1") || 00 || exact_checking_request)`.
An admission record is `ASCII("WRELA-CORPUS-ADMISSION-V1") || 00 ||
claim_identity || proof_identity || request_digest`.
A leaf is `SHA256(00 || admission_record)`. An interior node is
`SHA256(01 || left_root || right_root)`, recursively splitting a non-singleton
tree at the largest power of two strictly smaller than its leaf count. The
Corpus Root checkpoint renders as
`sha256:<leaf-count-in-canonical-decimal>:<lowercase-root-hex>`. The algorithm
tag, leaf count, and root are all mandatory; none may be inferred or omitted.

The `WRCS` frontier is the compact derived checkpoint used for Corpus Admission
proposals and warm updates; it is paired with, but is not a substitute for, the
durable Acceptance Journal specified below.
It contains one perfect-subtree root for each set bit in `leaf_count`, ordered
by strictly increasing bit position; `frontier_count` MUST equal the population
count of `leaf_count`. Folding from low to high combines each older, larger
subtree on the left of the accumulated newer suffix. Appending a leaf carries
through consecutive occupied low levels using the interior-node hash and stores
the result at the first unoccupied level. Thus compact state is at most 2,165
bytes and frontier update work and state input are O(log `leaf_count`), never
proportional to prior admissions.

The stored root MUST recompute exactly from the frontier. Any truncation,
trailing bytes, unknown hash algorithm, count/frontier inconsistency, duplicate
or unordered level, level absent from the count, or root mismatch makes the
state invalid. The journal committed by the frontier is ordered. Claim and
Proof identities remain functions only of canonical content, so admission order
does not affect them; changing journal order changes its Corpus Root.

For a Corpus Admission proposal, each Required Checker receives its own path to
an identical canonical candidate snapshot, its own path to an identical prior
Certified Corpus State snapshot, and the exact same prior Corpus Root
checkpoint. It MUST validate the state and supplied checkpoint,
validate the candidate Proof, calculate the candidate Claim and Proof
identities, append that exact identity pair and the digest of the exact candidate
request to the admission record in memory, and independently calculate the
proposed next checkpoint. It MUST NOT modify Certified Corpus State. Success
writes exactly:

```text
PROPOSE claim=<claim-id> proof=<proof-id> checkpoint=<next-corpus-root>
```

plus LF and exits zero. Rejection retains the ordinary `REJECT` response.

Under one state lock, the coordinator reads and validates each live input
exactly once, then invokes the Rust and Go Required Checkers as separate
processes using separate coordinator-owned, private, read-only snapshots with
identical candidate bytes, prior state bytes, and prior Corpus Root. Each
Checker's snapshots are created just in time inside a fresh unpredictable
private directory, checked, and removed before the next Checker's directory is
created. A Checker never receives a live candidate or live state path and cannot
predict or disrupt the other Checker's snapshot location. Snapshot creation,
inspection, and cleanup failures are controlled admission failures; snapshot
identity, mode, link count, and bytes are checked after each invocation, and
tampering rejects without exposing a traceback or changing live state.
Checker standard output is captured and compared as exact bytes before any
ASCII decoding or protocol parsing, so distinct invalid byte strings diverge.

The live proposal state is one unaliased regular file. The coordinator resolves
the complete existing parent chain and canonical target exactly once, then uses
that resolved target consistently for its non-symlink, unaliased regular lock,
read, identity checks, and atomic replacement. Paths through symlinked ancestors
or `..` therefore share one serialization target. A final-component symbolic
link, multiple hard links, a non-regular file, or identity change while opening
rejects. Concurrent admissions cannot race through path aliases.

The coordinator may atomically replace the prior state only when both processes
exit zero and their complete canonical responses agree byte-for-byte, and only
after the
agreed count and root are confirmed against the exact state bytes it will
write. Live prior-state identity and bytes MUST be rechecked before the atomic
replacement. A rejection by both is failure. Any disagreement in exit
status or response—including rejection by one, crash, timeout, malformed
response, Claim or Proof identity mismatch, or proposed-root mismatch—is
Checker Divergence. Every failure before replacement leaves the prior state
byte-for-byte unchanged. The coordinator never selects one Required Checker as
authoritative.

The fixed worked checkpoints are:

| Acceptance Journal | Corpus Root |
| --- | --- |
| empty | `sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| canonical golden Proof | `sha256:1:59e2662fb8e717ed7c3744c645a3c25ec218bbdc61b33ca5dcf70eb0f8fe3adc` |
| golden, alternate | `sha256:2:a7ea9ad3a6c8c3dc50e304bbf48031d26ad98298216b325db26e5ec83e23a49e` |
| alternate, golden | `sha256:2:d31b28d8d92efdb4814662cdc24317bad27f5f73a92c4341087bd7acd138ab13` |

### Durable Acceptance Journal and Checker stores

The durable Acceptance Journal has marker `WRAJ`, version `00 01`, node tag
`01`, followed by `leaf_count:u64` and exactly `leaf_count` entries. Each entry
is `claim_identity:32 || proof_identity:32 || request_length:u32 ||
exact_checking_request`. The request is retained so replay validates what was
admitted rather than trusting an identity log or final-state evidence. The
entry at position `i` is the admission record at Merkle leaf `i`; replaying
these authenticated entries through the compact-frontier algorithm above MUST produce
the exact stored `WRCS` count, frontier, and root. Thus the authenticated leaf,
not any deletable index hash, commits the exact request bytes. A count mismatch,
truncated entry, extra byte, changed request, changed identity, reordered entry,
or replay/root mismatch is corrupt or stale state and MUST NOT authorize
dependency reuse.

Each Required Checker has a separate durable view containing:

- the canonical Acceptance Journal and its derived compact `WRCS` frontier;
- exact canonical Claim and Derived Object nodes addressed by their calculated
  identities; and
- exact canonical Proof nodes addressed by their calculated identities.

The Rust and Go processes separately parse, validate, prepare, persist, replay,
and rebuild those views. They share no persistence parser or mutation/index
implementation and no mutable journal, node file, Proof file, lookup index,
offset table, Merkle tile, or cache. The coordinator may lock, invoke, compare,
and publish, but it does not construct a Checker view. It requires identical
full Claim identity, Proof identity, next checkpoint, and frontier result, then
asks each Checker to prepare its own staged view. Before publication both views
are validated and MUST agree. A missing node, an address/content hash mismatch,
an identity absent from the journal's accepted closure, or view disagreement
REJECTS before a stored dependency is used.

The coordinator publishes the pair of complete Checker views through one
atomic generation pointer. Before that pointer replacement, readers see only
the prior complete generation; after it, readers see the complete new
generation. Canonical nodes, Proofs, requests, both journal copies, and all
derived files and directories are fsynced before publication. The generation
name binds the journal leaf count and root, and each Checker records that ordinal
and checkpoint; a newer-named directory containing an older self-consistent pair
therefore rejects. A prepared but unpublished generation grants no authority.
Failure after publication does not roll back or conceal the complete new
generation. This pointer is the Corpus Admission commit boundary. Rollback of
the entire store to an older byte-for-byte snapshot cannot be distinguished
locally without an external monotonic or authenticated anchor; that stronger
defense is outside this local-store contract.

On a warm restart, each Checker validates the published generation binding and
the dependency inclusion paths against its current Merkle root, random-reads the
exact journal records named by those paths, and reads only the canonical
dependency nodes. An index or cache never grants authority without a path to
that root. Previously accepted Proof Tapes are not replayed and unrelated corpus
nodes are not loaded. A clean cold replay instead begins at genesis and processes
exact journal requests in order. Every Proof sees only Claims and certified
Derived Objects reconstructed by earlier entries; later or final-state evidence
is unavailable. Each Required Checker recalculates every identity and checkpoint
independently. The two modes MUST converge on identical canonical identities and
the exact same final Corpus Root.

Acceptance records, request copies, indexes, journal offsets, Merkle tiles,
compact frontiers, and caches are derived acceleration data. They may be deleted
and rebuilt from the canonical Acceptance Journal plus canonical nodes and
Proofs, which are the only local authority. Replay and rebuild create new fsynced
staged Checker views and publish one atomic pointer; neither mutates a live
generation. Replay and rebuild receive the exact expected source checkpoint;
each Checker MUST reject unless chronological reconstruction yields that same
checkpoint and frontier, and the coordinator compares it again before publish.
Rebuild MUST recalculate and compare all addresses and MUST NOT
change a Formal Object, Claim, Proof, journal entry, or Corpus Root. The
`corpus-store` black-box interface exposes `init`, `admit`,
`checkpoint`, `validate`, `replay`, and `rebuild`; its results distinguish
`mode=cold` from `mode=warm` and report dependency reads, loaded corpus nodes,
and prior Proof replays. These counters are observable operational evidence,
not formal authority.

The coordinator/Checker store protocol has distinct operations for genesis,
full-view validation, proposal, independent preparation, authenticated warm
validation, replay, and rebuild. A store path names one Checker's private view.
The ordinary proof-size and corpus limits still apply. Outputs are compared
byte-for-byte across Required Checkers before the coordinator interprets them.
The coordinator resolves the complete store target once: symlink-parent and
`..` spellings share one lock, while a final symlink, non-directory target, or
non-unique hard-linked lock inode rejects.

## Reusable corpus content

The corpus-aware checking input has marker `WRCI`, version `00 01`, node tag
`01`, and the ordinary exact remaining-byte length. It is a checking request,
not a Formal Corpus node. Each Required Checker independently validates every
establishing Proof in its staged available-node view before the candidate may
reuse that content. Successful process results establish validity for this
request but do not perform durable Corpus Admission or persistence.

Its payload is:

```text
available_count:u32
  || available_entry * available_count
certification_count:u32
  || (derived_object_identity:32 || uniqueness_claim_identity:32) * certification_count
name_binding_count:u32
  || (name_length:u32 || UTF-8 name || target_kind:u8 || target_identity:32) * name_binding_count
candidate_proof_node
```

An `available_entry` is `declared_identity:32 || available_node`, followed for
a Claim by one establishing-evidence node. Evidence tag `33` contains a
complete canonical bare `WRPF` and is permitted only for a dependency-free
Claim whose formula is that Proof's conclusion. Evidence tag `32` is a Corpus
Proof and MUST establish the exact Claim node, including dependencies, against
only earlier validated entries. Derived Object entries carry no evidence node;
their evidence is the validated exact uniqueness Claim named by their
certification entry. Unknown, missing, malformed, formula-mismatched, or
dependency-mismatched evidence REJECTS. Correct hashes never substitute for
Proof evidence.

Available, certification, name, and node dependency counts greater than 4,096
REJECT. Before allocating from a count, a Checker MUST also prove the remaining
payload can contain the count's minimum fixed-width entries. In particular, a
node dependency count is checked against `remaining_bytes / 33` before any
count-derived allocation. Declared identities MUST equal the identity
calculated from their node and MUST be unique. Every reference MUST resolve to
an available node of the declared kind. The dependency graph MUST be acyclic.
Cycles REJECT before content-identity validation so a hostile mutually
referential view still rejects deterministically. Entries MUST appear in
dependency order; later entries cannot establish earlier ones.

A dependency reference is `kind:u8 || identity:32`, where kind `01` is Claim
and kind `02` is Derived Object. Lists are strictly increasing by all 33 bytes;
duplicates and alternate orderings REJECT. Canonical nodes are:

```text
Claim (tag 30): dependency_count:u32 || dependencies* || closed_formula
Derived Object (tag 31): dependency_count:u32 || dependencies* || characterization
Corpus Proof (tag 32): claim_node || step_count:u32 || steps*
```

The Derived Object characterization is scoped at depth one: variable zero is
the prospective object. Its identity commits to the exact characterization
and every declared dependency, but not to a Proof or Name Binding. A Claim
identity likewise commits to its exact formula and declared dependencies.

Term tag `07` is a compact Derived Object reference with an exact 32-byte
Formal Object identity payload. It is not a new foundational term constructor:
it is available only inside a corpus-aware conservative extension. Every
object reference appearing in a Claim or Derived Object MUST occur exactly
once in that node's declared object dependencies. A missing object, wrong
kind, or undeclared object REJECTS.

For characterization `P(x)`, the certification Claim is the exact primitive
encoding of `exists x. (P(x) and forall y. (P(y) -> y = x))`. The exact
characterization bytes re-embedded beneath the `y` binder have their open slot
zero denote `y`. A certification entry is usable only when both referenced
nodes are available, their dependency lists are identical, the Claim formula
equals that exact construction, and the Claim's establishing Proof has already
validated in the same request.
No label, similar characterization, existence-only Claim, or unavailable
Claim certifies an object.

Corpus Proof steps with rule tags `01` through `14` have exactly the canonical
arguments and validity conditions in **Primitive rules**, interpreted over the
extended terms and formulas of this section. Structural equality remains exact
canonical structure: a tag-`07` term equals only the same 32-byte Derived Object
identity. Lifting and capture-avoiding substitution traverse extended formulas
exactly as specified above, with one additional term case: a tag-`07` Derived
Object reference is unchanged by both operations. Universal introduction still
lifts every formula in the ordered context; universal elimination may substitute
either a scoped bound-variable term or a certified tag-`07` term; and equality
substitution applies the same capture-avoiding operation to an extended template.
No corpus-aware rule performs unfolding, conversion, proof search, or a
domain-specific decision procedure.

All premise indices remain strictly earlier than the current step. Frames,
ordered contexts, insertion positions, adjacent contraction/exchange positions,
declared conclusions, intermediate judgments, and the final judgment retain the
exact rules above. Rules `15` through `23` are not Corpus Proof rules: foundation
leaves and schemas enter reusable corpus content only through validated
establishing evidence, never by being relabeled inside a Corpus Proof.

Corpus Proof rule tag `24` is accepted only at depth zero with an empty
context. Its sole argument is a 32-byte Claim identity, and it concludes
exactly that available Claim's formula. The reference MUST be declared as a
Claim dependency of the candidate Claim. Every declared Claim dependency MUST
be used by a tag-24 step; undeclared dependency assumptions and unused
declarations REJECT. Bare `WRPF` tapes retain the complete foundation rule
inventory above.

Before a Corpus Proof rule is accepted, every tag-`07` reference in its declared
judgment (all premises already retained, every context formula, and the
conclusion) and every rule argument that contains a formula or term (the tag-`02`
inserted formula, tag-`10` substitution term, tag-`11` reflexivity term, and
tag-`14` template) MUST resolve to an available certified Derived Object and
MUST be among the candidate Claim's declared object dependencies. This audit is
exhaustive over every formula- or term-valued rule argument; the other primitive
rule arguments are only premise or context indices. The object dependency set of
the candidate Claim is still exactly the set appearing in its closed formula; an
auxiliary premise or argument cannot smuggle in another object. Missing,
unavailable, wrong-kind, or undeclared references REJECT. Claim dependencies
remain governed solely by tag `24`; primitive logical inference cannot silently
consume an accepted Claim. Tag `24` reuses the exact accepted formula, including
all of its tag-`07` references, but the candidate Claim MUST independently
declare those object dependencies and make the same objects available and
certified; the reused Claim dependency alone does not import them implicitly.

Every Corpus Proof step uses the same 65,536-byte per-judgment-prefix and
524,288-byte cumulative judgment-prefix limits as a bare Proof. Each prefix is
scanned and both limits are enforced before constructing its formula context
or object-reference set. The ordinary context, formula-depth, tape-length, and
complete-input limits also apply.

Name Bindings are checked only for valid UTF-8 and an available target of the
declared kind. Their bytes and count are outside every Formal Object, Claim,
and Proof node, so changing, adding, removing, or reordering them cannot change
any of those identities.

## Persistent reuse authority boundary

`WRPI` is reserved and is not an accepted version-1 external request marker.
An ordinary invocation, non-store proposal, or caller-supplied snapshot whose
first four bytes are `WRPI` MUST REJECT. In particular, self-consistent `WRCS`
and `WRAJ` bytes do not establish that a retained request checked, that its
declared identities are correct, or that a Claim became accepted.

Warm persistent reuse occurs only through `--store-warm` over the Required
Checker's own view inside the currently published local generation. The view
path MUST resolve to the implementation's `rust` or `go` directory, its parent
MUST be a `generation-*` directory, and the store's `current` symbolic link
MUST resolve to that exact parent. The Checker then validates the generation
ordinal and checkpoint binding, authenticates each referenced journal record
and canonical node to the current Merkle root, recalculates its content address,
and checks the candidate Corpus Proof against only those dependencies. It does
not accept raw state/journal paths or a caller-selected standalone view.

This is an operational local-generation trust boundary, not a signature or a
portable proof that arbitrary files came from Wrela. The store root, generation
pointer, and published views must remain under the local store operator's
filesystem control. A transported, restored, or otherwise untrusted view MUST
enter through cold replay from the canonical Acceptance Journal and canonical
nodes into a fresh staged generation. Only successful independent replay by
both Required Checkers followed by coordinator publication makes that state
eligible for later warm reuse. Internal materialization may use any private
representation after these checks; no such representation is a public request
or an identity preimage.

## Rejection classes

Version 1 has the following exhaustive externally observable rejection classes.
The Checker response for all of them is the same canonical `REJECT` line so
diagnostics cannot become authority.

| Class | Includes |
| --- | --- |
| invocation | wrong operation, argument count, non-UTF-8 scalar argument, inaccessible path |
| resource | complete input, formula depth, context, tape, judgment, cumulative judgment, dependency/count, or schema-parameter limit exceeded |
| canonical | wrong marker/version/tag/length/fixed width/order; truncation; trailing bytes; duplicate representation; malformed UTF-8 Name Binding |
| scope | invalid de Bruijn index, scope overflow, incorrect lift/substitution, capture, or schema variable-condition failure |
| derivation | zero/future/missing premise, wrong frame/conclusion/rule arguments, unused/undeclared dependency, or wrong final judgment |
| foundation | changed axiom, schema, rule inventory, manifest, or attempted additional foundation such as Choice |
| dependency | missing/wrong-kind/unproved/cyclic/noncanonical dependency, invalid establishing evidence, or uncertified Derived Object |
| prior-state | malformed or stale checkpoint/state/journal, request mutation, identity mismatch, replay mismatch, or unauthenticated stored content |

A Checker rejection exits nonzero and writes exactly `52 45 4a 45 43 54 0a`
(`REJECT` plus LF) to standard output. It MAY write non-authoritative diagnostic
bytes to standard error. The coordinator separately classifies transport or
implementation outcomes as `rejection`, `process failure` (launch failure,
signal/crash, or timeout), or `protocol failure` (noncanonical response). Equal
rejections from both Required Checkers are a controlled failure. Any difference
in exit status or complete standard-output bytes is `Checker Divergence`. No
failure class changes live Certified Corpus State.

## Protocol byte grammar

The Required Checker process protocol is version 1 because every canonical
request begins with its four-byte marker followed by `version:u16 = 00 01` and
`node_tag:u8 = 01`; no unversioned request bytes exist and reserved `WRPI`
bytes always reject. A path argument is only
a local transport locator for a coordinator-owned read-only snapshot. The
canonical request is the exact bounded byte string read from that snapshot,
not the path spelling, file metadata, command line, environment, or diagnostic
stream.

All successful standard-output responses are ASCII, contain fields in the
listed order with one U+0020 between tokens, end in exactly one LF byte, and
contain no other bytes. Hex is lowercase and exactly 64 digits. An unsigned
decimal is `0` or a digit `1` through `9` followed by zero or more digits; leading
zeroes are forbidden. A checkpoint is
`sha256:<canonical-u64-decimal>:<lowercase-64-hex>`.

```text
ACCEPT claim=<hex64> proof=<hex64>\n
FOUNDATION root=<hex64>\n
PROPOSE claim=<hex64> proof=<hex64> checkpoint=<checkpoint>\n
PROPOSE claim=<hex64> proof=<hex64> checkpoint=<checkpoint> frontier=<lowercase-even-hex>\n
PREPARED claim=<hex64> proof=<hex64> checkpoint=<checkpoint> frontier=<lowercase-even-hex>\n
ACCEPT claim=<hex64> proof=<hex64> mode=warm dependency_reads=<decimal>
  proof_replays=0 corpus_nodes_loaded=<decimal>\n
REPLAYED admissions=<decimal> identities=<decimal> checkpoint=<checkpoint>
  mode=cold proof_replays=<decimal> corpus_nodes_loaded=<decimal>\n
REBUILT checkpoint=<checkpoint> caches=discarded\n
REJECT\n
<checkpoint>\n
```

The line wrapping above is typographic: each response is one line. The final
`<checkpoint>` form is the complete success response for both `--store-init`
and `--store-validate`; it contains no field name or additional token. Every
listed success response exits zero. `REJECT` exits nonzero. The
non-store proposal form consumes `--propose CANDIDATE STATE PRIOR`, where the
three authoritative byte inputs are the exact candidate bytes, exact canonical
`WRCS` bytes, and exact ASCII checkpoint bytes. The state count/root MUST equal
`PRIOR`. The store proposal consumes an exact candidate, a validated prior
view, and the same exact prior checkpoint. A successful proposal appends in
memory the leaf defined in **Certified Corpus State and unanimous admission**;
it returns count `prior_count + 1`, the independently calculated root, and, for
the store form, the complete proposed `WRCS` bytes as `frontier` hex. Proposal
never writes the prior state or view. Preparation MUST reproduce those exact
bytes before it may stage a new view.

The success form is selected only by operation as follows:

| Operation | Exact success form above |
| --- | --- |
| ordinary `WRPF` or `WRCI` request | `ACCEPT claim=... proof=...` |
| canonical `WRFM` request | `FOUNDATION root=...` |
| `--propose` | `PROPOSE` without `frontier` |
| `--store-init` | bare `<checkpoint>` |
| `--store-validate` | bare `<checkpoint>` |
| `--store-propose` | `PROPOSE` with `frontier` |
| `--store-prepare` | `PREPARED` with `frontier` |
| `--store-warm` | `ACCEPT` with all warm counters |
| `--store-replay` | `REPLAYED` with all cold counters |
| `--store-rebuild` | `REBUILT` |

No operation may emit another operation's success form. Required Checkers and
the coordinator compare the complete bytes including LF and exit status.

The private operation argument counts and order are fixed as follows; any
other shape is an `invocation` rejection:

```text
CHECKER REQUEST_PATH
CHECKER --propose CANDIDATE_PATH STATE_PATH PRIOR_CHECKPOINT
CHECKER --store-init DESTINATION_VIEW 0
CHECKER --store-validate VIEW ORDINAL
CHECKER --store-propose VIEW CANDIDATE_PATH PRIOR_CHECKPOINT
CHECKER --store-prepare PRIOR_VIEW CANDIDATE_PATH PRIOR_CHECKPOINT NEXT_CHECKPOINT DESTINATION_VIEW NEXT_ORDINAL
CHECKER --store-warm VIEW CANDIDATE_PATH ORDINAL EXPECTED_CHECKPOINT
CHECKER --store-replay SOURCE_VIEW DESTINATION_VIEW ORDINAL EXPECTED_CHECKPOINT
CHECKER --store-rebuild SOURCE_VIEW DESTINATION_VIEW ORDINAL EXPECTED_CHECKPOINT
```

Every scalar argument is canonical ASCII. A single central parser is used for
all `ORDINAL` and `NEXT_ORDINAL` arguments in `--store-init`,
`--store-validate`, `--store-prepare`, `--store-warm`, `--store-replay`, and
`--store-rebuild`. It accepts only `0` or `[1-9][0-9]*` fitting `u64`; a plus or
minus sign, leading zero, whitespace, empty string, non-ASCII byte, or overflow
REJECTS before the operation reads, creates, or mutates a view. Snapshot
creation, timeout, locking,
fsync, and publication are coordinator responsibilities and are not Checker
request bytes.

## Contract identity and pre-release replay

The candidate record `docs/checker-contract-v1-candidate.txt` contains the
SHA-256 digest of this exact normative UTF-8 file, the Foundation Root, the
shared conformance-corpus version, and the candidate Checker Contract identity.
The identity preimage is
`ASCII("WRELA-CHECKER-CONTRACT-ID-V1") || 00 || candidate_record_without_the_checker-contract-identity_line`.
Thus changing any normative contract byte requires updating the recorded spec
digest and necessarily produces a new Checker Contract identity.

`./check` validates that binding and then performs the complete shared
pre-release replay through both Required Checker processes: every primitive
rule, every ZF leaf and schema path, canonical encodings and identity fixtures,
dependencies and Derived Objects, process/coordinator failures, journal and
Merkle transitions, persistence replay/rebuild, all deterministic resource
boundaries, and the fixed-seed adversarial corpus. A contract change cannot pass
the sole release command with the old identity or without that full replay.
Before publication all candidate state is disposable. After publication an
identity is immutable and never reinterpreted.

The worked vectors use the empty-set characterization. Their independently
fixed identities are:

| Content | Identity |
| --- | --- |
| Reused base Claim | `fed40025d74a3174b4d1a13a70c7a75b6f67e75264e24e441c8c855a3eff31e1` |
| Empty-set exact existence-and-uniqueness Claim | `100c7f340a44f7c889c70e43d340305e94446b70a34233214d949011396d3c0f` |
| Empty-set Derived Object | `6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032` |
| Non-reflexive Derived Object theorem `(E = E) -> (E = E)` | `df469946f2633781ea02dedd7d57b57f348c41e4fec0449766cb5f91440c2785` |

## Canonical golden Proof

This uninterrupted hexadecimal Proof proves `forall x. x = x` using equality
reflexivity followed by universal introduction:

```text
575250460001010000007a06000000170300000012010000000400000000010000000400000000000000020b0000002800000001000000000300000012010000000400000000010000000400000000010000000400000000090000002800000000000000000600000017030000001201000000040000000001000000040000000000000000
```

- Claim: `8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c`
- Proof: `52178d03bbfc257c65ad3ecd942200d3bdc99d3adfb43bb4a3387f1850453282`

## Required Checker process protocol

Each Required Checker executable accepts either one canonical-input path or the
admission form `--propose CANDIDATE STATE PRIOR-CORPUS-ROOT`. A Proof acceptance
writes exactly `ACCEPT claim=<claim-id> proof=<proof-id>` plus LF to standard
output and exits zero. A canonical Foundation manifest writes exactly
`FOUNDATION root=<foundation-root>` plus LF and exits zero. Admission uses the
exact `PROPOSE` response specified above. Rejection writes exactly `REJECT` plus
LF and exits nonzero. Diagnostics may be written to standard error and are
non-authoritative. Rust and Go Required Checkers consume the same canonical
bytes as separate processes and MUST agree on status and the complete output
line.

For durable operation, each executable additionally implements private
`--store-init`, `--store-validate`, `--store-propose`, `--store-prepare`,
`--store-warm`, `--store-replay`, and `--store-rebuild` operations. Proposal
receives the exact prior checkpoint. Preparation receives that checkpoint, the
unanimously proposed next checkpoint, and a fresh destination view. Warm
validation receives the generation ordinal and expected published checkpoint.
Replay and rebuild receive a source view, a fresh destination, and the exact
ordinal. These operations either emit their operation's one canonical line and
exit zero or emit `REJECT` and exit nonzero.
