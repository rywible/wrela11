# Checker Contract version 1

This document is the complete implementation-independent contract for the F0
primitive classical first-order and equality Proof Tape. The words MUST, MUST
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

Zero steps REJECTS. Exceeding any limit REJECTS before allocation based on the
offending count or length. Each step's judgment prefix is first traversed
without constructing a formula or context representation; its per-judgment and
cumulative byte limits are checked before that representation is allocated.
Input streams are read through a 1,048,577-byte bound, so an unbounded stream
is not consumed to completion.

## Content identities

SHA-256 is applied to these exact byte strings and rendered as 64 lowercase
hex digits:

- Claim identity: `SHA256(ASCII("WRELA-CLAIM-ID-V1") || 00 || claim_formula_node)`.
- Proof identity: `SHA256(ASCII("WRELA-PROOF-ID-V1") || 00 || complete_proof_file)`.

Claim identity is independent of Proof and admission order. Proof identity
commits to exact canonical Proof bytes. Names and diagnostics are not inputs.

## Canonical golden Proof

This uninterrupted hexadecimal Proof proves `forall x. x = x` using equality
reflexivity followed by universal introduction:

```text
575250460001010000007a06000000170300000012010000000400000000010000000400000000000000020b0000002800000001000000000300000012010000000400000000010000000400000000010000000400000000090000002800000000000000000600000017030000001201000000040000000001000000040000000000000000
```

- Claim: `8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c`
- Proof: `52178d03bbfc257c65ad3ecd942200d3bdc99d3adfb43bb4a3387f1850453282`

## Required Checker process protocol

Each Required Checker executable accepts exactly one Proof-file path.
Acceptance writes exactly `ACCEPT claim=<claim-id> proof=<proof-id>` plus LF to
standard output and exits zero. Rejection writes exactly `REJECT` plus LF and
exits nonzero. Diagnostics may be written to standard error and are
non-authoritative. Rust and Go Required Checkers consume the same Proof bytes
as separate processes and MUST agree on status and the complete output line.
