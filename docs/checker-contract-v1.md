# Checker Contract nucleus, version 1

This document is the implementation-independent contract for the first Wrela
Proof. The words MUST, MUST NOT, and REJECT are normative.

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
REJECT. The maximum accepted file size is 1 MiB, nesting depth is 64, and Proof
Tape length is 65,536 steps; exceeding a limit REJECTS before an allocation
based on the offending value.

## Formula and term nodes

Bound variables use de Bruijn indices. An index MUST be less than the number of
enclosing binders at its point of use.

| Tag | Node | Payload |
| ---: | --- | --- |
| `01` | bound variable term | `index:u32` |
| `02` | membership formula | `left:term || right:term` |
| `03` | equality formula | `left:term || right:term` |
| `04` | falsity formula | empty |
| `05` | implication formula | `antecedent:formula || consequent:formula` |
| `06` | universal formula | `body:formula` (checked one binder deeper) |

These are the complete primitive formula forms for version 1. Version 1 has no
other term form. Names and display text never occur in canonical content.

## Proof payload and Proof Tape

The payload is `claim:formula || step_count:u32 || steps`. Each step is a nested
node whose tag is its rule. Steps are checked once, in order, and may cite only
an earlier zero-based step. The final step judgment MUST be byte-for-byte the
claim formula, and the claim MUST be closed.

| Rule tag | Name | Payload and judgment |
| ---: | --- | --- |
| `01` | equality reflexivity | `context_depth:u32 || term`; the term must be well-scoped at that depth and the judgment is `term = term` |
| `02` | universal right | `premise_step:u32`; the cited judgment must have been checked at context depth one and the result is its universal closure at depth zero |

For version 1, equality reflexivity is valid only with context depth one and
universal right is valid only when it cites an equality-reflexivity step. This
small nucleus proves the closed theorem `forall x. x = x`; it does not claim to
be the final F0 calculus or Foundation Root.

## Content identities

SHA-256 is applied to these exact byte strings and rendered as 64 lowercase hex
digits:

- Claim identity: `SHA256(ASCII("WRELA-CLAIM-ID-V1") || 00 || claim_formula_node)`.
- Proof identity: `SHA256(ASCII("WRELA-PROOF-ID-V1") || 00 || complete_proof_file)`.

Claim identity is independent of a Proof and of admission order. Proof identity
commits to the exact canonical Proof bytes. Human-facing names and diagnostics
are not identity inputs.

## Canonical golden Proof

The first canonical Proof file is this single uninterrupted hexadecimal byte
sequence:

```text
575250460001010000003b0600000017030000001201000000040000000001000000040000000000000002010000000d00000001010000000400000000020000000400000000
```

It proves `forall x. x = x` and has these required identities:

- Claim: `8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c`
- Proof: `789e7db9105fe574cae59db77c226693668fc6784f4ceb89ab86e3f3c36ae978`

## Required Checker process protocol

Each executable accepts exactly one Proof-file path. Acceptance writes exactly
`ACCEPT claim=<claim-id> proof=<proof-id>` plus LF to standard output and exits
zero. Rejection writes exactly `REJECT` plus LF to standard output and exits
nonzero. Diagnostics may be written to standard error and are non-authoritative.
