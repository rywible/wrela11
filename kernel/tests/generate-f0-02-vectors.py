#!/usr/bin/env python3
"""Generate deterministic black-box Checker Contract conformance vectors."""

import hashlib
import pathlib
import struct
import sys


def u32(value):
    return struct.pack(">I", value)


def node(tag, payload=b""):
    return bytes([tag]) + u32(len(payload)) + payload


def var(index):
    return node(1, u32(index))


def member(left, right):
    return node(2, left + right)


def equal(left, right):
    return node(3, left + right)


FALSE = node(4)


def implies(left, right):
    return node(5, left + right)


def forall(body):
    return node(6, body)


def judgment(depth, context, conclusion):
    return u32(depth) + u32(len(context)) + b"".join(context) + conclusion


def step(rule, depth, context, conclusion, arguments=b""):
    return node(rule, judgment(depth, context, conclusion) + arguments)


def proof(claim, steps):
    payload = claim + u32(len(steps)) + b"".join(steps)
    return b"WRPF\x00\x01\x01" + u32(len(payload)) + payload


def proof_with_count(claim, count, encoded_steps=b""):
    payload = claim + u32(count) + encoded_steps
    return b"WRPF\x00\x01\x01" + u32(len(payload)) + payload


CLOSED_EQ = forall(equal(var(0), var(0)))
CLOSED_MEM = forall(member(var(0), var(0)))
NOT_CLOSED_EQ = implies(CLOSED_EQ, FALSE)
NOT_NOT_CLOSED_EQ = implies(NOT_CLOSED_EQ, FALSE)
CAPTURE_TEMPLATE = forall(equal(var(1), var(0)))
CAPTURE_LEFT = forall(equal(var(1), var(0)))
CAPTURE_RIGHT = forall(equal(var(2), var(0)))
CAPTURE_CONTEXT = [equal(var(0), var(1)), CAPTURE_LEFT]


def golden_tail(offset=0):
    return [
        step(11, 1, [], equal(var(0), var(0)), var(0)),
        step(9, 0, [], CLOSED_EQ, u32(offset)),
    ]


def with_golden(prefix):
    return proof(CLOSED_EQ, prefix + golden_tail(len(prefix)))


positive = {
    "assumption": with_golden([step(1, 0, [CLOSED_EQ], CLOSED_EQ, u32(0))]),
    "weakening": with_golden([
        step(1, 0, [CLOSED_EQ], CLOSED_EQ, u32(0)),
        step(2, 0, [CLOSED_MEM, CLOSED_EQ], CLOSED_EQ, u32(0) + u32(0) + CLOSED_MEM),
    ]),
    "contraction": with_golden([
        step(1, 0, [CLOSED_EQ, CLOSED_EQ], CLOSED_EQ, u32(0)),
        step(3, 0, [CLOSED_EQ], CLOSED_EQ, u32(0) + u32(0)),
    ]),
    "exchange": with_golden([
        step(1, 0, [CLOSED_EQ, CLOSED_MEM], CLOSED_EQ, u32(0)),
        step(4, 0, [CLOSED_MEM, CLOSED_EQ], CLOSED_EQ, u32(0) + u32(0)),
    ]),
    "falsity-elimination": with_golden([
        step(1, 0, [FALSE], FALSE, u32(0)),
        step(5, 0, [FALSE], CLOSED_EQ, u32(0)),
    ]),
    "implication-introduction": with_golden([
        step(1, 0, [CLOSED_EQ], CLOSED_EQ, u32(0)),
        step(6, 0, [], implies(CLOSED_EQ, CLOSED_EQ), u32(0)),
    ]),
    "implication-elimination": proof(CLOSED_EQ, [
        *golden_tail(),
        step(1, 0, [CLOSED_EQ], CLOSED_EQ, u32(0)),
        step(6, 0, [], implies(CLOSED_EQ, CLOSED_EQ), u32(2)),
        step(7, 0, [], CLOSED_EQ, u32(3) + u32(1)),
    ]),
    "classical": with_golden([
        step(1, 0, [NOT_NOT_CLOSED_EQ], NOT_NOT_CLOSED_EQ, u32(0)),
        step(8, 0, [NOT_NOT_CLOSED_EQ], CLOSED_EQ, u32(0)),
    ]),
    "universal-introduction": proof(CLOSED_EQ, golden_tail()),
    "universal-elimination": with_golden([
        step(11, 2, [], equal(var(0), var(0)), var(0)),
        step(9, 1, [], forall(equal(var(0), var(0))), u32(0)),
        step(10, 1, [], equal(var(0), var(0)), u32(1) + var(0)),
    ]),
    "equality-reflexivity": proof(CLOSED_EQ, golden_tail()),
    "equality-symmetry": with_golden([
        step(1, 2, [equal(var(0), var(1))], equal(var(0), var(1)), u32(0)),
        step(12, 2, [equal(var(0), var(1))], equal(var(1), var(0)), u32(0)),
    ]),
    "equality-transitivity": with_golden([
        step(1, 2, [equal(var(0), var(1)), equal(var(1), var(0))], equal(var(0), var(1)), u32(0)),
        step(1, 2, [equal(var(0), var(1)), equal(var(1), var(0))], equal(var(1), var(0)), u32(1)),
        step(13, 2, [equal(var(0), var(1)), equal(var(1), var(0))], equal(var(0), var(0)), u32(0) + u32(1)),
    ]),
    "equality-substitution": with_golden([
        step(1, 2, CAPTURE_CONTEXT, equal(var(0), var(1)), u32(0)),
        step(1, 2, CAPTURE_CONTEXT, CAPTURE_LEFT, u32(1)),
        step(14, 2, CAPTURE_CONTEXT, CAPTURE_RIGHT, u32(0) + u32(1) + CAPTURE_TEMPLATE),
    ]),
}

# Exact inclusive resource boundaries must accept; rejection-only vectors do
# not detect an implementation that is one unit too strict.
depth_at_limit = equal(var(0), var(0))
for _ in range(63):
    depth_at_limit = forall(depth_at_limit)
positive["formula-depth-at-limit"] = with_golden([
    step(1, 0, [depth_at_limit], depth_at_limit, u32(0)),
])


def balanced_false_formula(leaves):
    if leaves == 1:
        return FALSE
    left = leaves // 2
    return implies(balanced_false_formula(left), balanced_false_formula(leaves - left))


large_context_formula = forall(balanced_false_formula(6423))
assert len(large_context_formula) == 64_230
maximum_context = [FALSE] * 255 + [large_context_formula]
maximum_judgment_step = step(11, 1, maximum_context, equal(var(0), var(0)), var(0))
assert len(judgment(1, maximum_context, equal(var(0), var(0)))) == 65_536
positive["context-and-judgment-at-limit"] = with_golden([maximum_judgment_step])

minimum_assumption = step(1, 0, [FALSE], FALSE, u32(0))
minimum_reflexivity = step(11, 1, [], equal(var(0), var(0)), var(0))
cumulative_prefix = [minimum_assumption] * 29_101 + [minimum_reflexivity] * 13
assert 29_101 * 18 + 13 * 31 + 31 + 36 == 524_288
positive["cumulative-judgment-at-limit"] = with_golden(cumulative_prefix)
assert len(positive["cumulative-judgment-at-limit"]) <= 1_048_576


# Each rule mutation is paired with a process-level accepting control. The pair
# shares valid setup and a valid closed golden tail. Consequently, relaxing the
# named rule check is the only way its mutant can change from REJECT to ACCEPT;
# the generic final-judgment gate cannot hide an insensitive vector.
rule_mutations = {
    "assumption-bad-conclusion": (
        with_golden([step(1, 0, [CLOSED_EQ], CLOSED_EQ, u32(0))]),
        with_golden([step(1, 0, [CLOSED_EQ], CLOSED_MEM, u32(0))]),
    ),
    "weakening-invalid-context": (
        with_golden([
            step(1, 0, [CLOSED_EQ], CLOSED_EQ, u32(0)),
            step(2, 0, [CLOSED_MEM, CLOSED_EQ], CLOSED_EQ, u32(0) + u32(0) + CLOSED_MEM),
        ]),
        with_golden([
            step(1, 0, [CLOSED_EQ], CLOSED_EQ, u32(0)),
            step(2, 0, [CLOSED_EQ], CLOSED_EQ, u32(0) + u32(0) + CLOSED_MEM),
        ]),
    ),
    "contraction-invalid-context": (
        with_golden([
            step(1, 0, [CLOSED_EQ, CLOSED_EQ], CLOSED_EQ, u32(0)),
            step(3, 0, [CLOSED_EQ], CLOSED_EQ, u32(0) + u32(0)),
        ]),
        with_golden([
            step(1, 0, [CLOSED_EQ, CLOSED_EQ], CLOSED_EQ, u32(0)),
            step(3, 0, [CLOSED_EQ, CLOSED_MEM], CLOSED_EQ, u32(0) + u32(0)),
        ]),
    ),
    "exchange-invalid-context": (
        with_golden([
            step(1, 0, [CLOSED_EQ, CLOSED_MEM], CLOSED_EQ, u32(0)),
            step(4, 0, [CLOSED_MEM, CLOSED_EQ], CLOSED_EQ, u32(0) + u32(0)),
        ]),
        with_golden([
            step(1, 0, [CLOSED_EQ, CLOSED_MEM], CLOSED_EQ, u32(0)),
            step(4, 0, [CLOSED_EQ, CLOSED_MEM], CLOSED_EQ, u32(0) + u32(0)),
        ]),
    ),
    "falsity-elimination-bad-premise": (
        with_golden([
            step(1, 0, [FALSE, CLOSED_EQ], FALSE, u32(0)),
            step(1, 0, [FALSE, CLOSED_EQ], CLOSED_EQ, u32(1)),
            step(5, 0, [FALSE, CLOSED_EQ], CLOSED_MEM, u32(0)),
        ]),
        with_golden([
            step(1, 0, [FALSE, CLOSED_EQ], FALSE, u32(0)),
            step(1, 0, [FALSE, CLOSED_EQ], CLOSED_EQ, u32(1)),
            step(5, 0, [FALSE, CLOSED_EQ], CLOSED_MEM, u32(1)),
        ]),
    ),
    "implication-introduction-bad-context": (
        with_golden([
            step(1, 0, [CLOSED_EQ], CLOSED_EQ, u32(0)),
            step(6, 0, [], implies(CLOSED_EQ, CLOSED_EQ), u32(0)),
        ]),
        with_golden([
            step(1, 0, [CLOSED_EQ], CLOSED_EQ, u32(0)),
            step(6, 0, [CLOSED_EQ], implies(CLOSED_EQ, CLOSED_EQ), u32(0)),
        ]),
    ),
    "implication-elimination-bad-conclusion": (
        with_golden([
            *golden_tail(),
            step(1, 0, [CLOSED_EQ], CLOSED_EQ, u32(0)),
            step(6, 0, [], implies(CLOSED_EQ, CLOSED_EQ), u32(2)),
            step(7, 0, [], CLOSED_EQ, u32(3) + u32(1)),
        ]),
        with_golden([
            *golden_tail(),
            step(1, 0, [CLOSED_EQ], CLOSED_EQ, u32(0)),
            step(6, 0, [], implies(CLOSED_EQ, CLOSED_EQ), u32(2)),
            step(7, 0, [], CLOSED_MEM, u32(3) + u32(1)),
        ]),
    ),
    "classical-bad-premise": (
        with_golden([
            step(1, 0, [NOT_NOT_CLOSED_EQ, CLOSED_EQ], NOT_NOT_CLOSED_EQ, u32(0)),
            step(1, 0, [NOT_NOT_CLOSED_EQ, CLOSED_EQ], CLOSED_EQ, u32(1)),
            step(8, 0, [NOT_NOT_CLOSED_EQ, CLOSED_EQ], CLOSED_EQ, u32(0)),
        ]),
        with_golden([
            step(1, 0, [NOT_NOT_CLOSED_EQ, CLOSED_EQ], NOT_NOT_CLOSED_EQ, u32(0)),
            step(1, 0, [NOT_NOT_CLOSED_EQ, CLOSED_EQ], CLOSED_EQ, u32(1)),
            step(8, 0, [NOT_NOT_CLOSED_EQ, CLOSED_EQ], CLOSED_EQ, u32(1)),
        ]),
    ),
    "universal-introduction-invalid-lifted-context": (
        with_golden([
            step(11, 1, [CLOSED_EQ], equal(var(0), var(0)), var(0)),
            step(9, 0, [CLOSED_EQ], CLOSED_EQ, u32(0)),
        ]),
        with_golden([
            step(11, 1, [CLOSED_EQ], equal(var(0), var(0)), var(0)),
            step(9, 0, [CLOSED_MEM], CLOSED_EQ, u32(0)),
        ]),
    ),
    "universal-elimination-bad-conclusion": (
        with_golden([
            step(11, 2, [], equal(var(0), var(0)), var(0)),
            step(9, 1, [], forall(equal(var(0), var(0))), u32(0)),
            step(10, 1, [], equal(var(0), var(0)), u32(1) + var(0)),
        ]),
        with_golden([
            step(11, 2, [], equal(var(0), var(0)), var(0)),
            step(9, 1, [], forall(equal(var(0), var(0))), u32(0)),
            step(10, 1, [], member(var(0), var(0)), u32(1) + var(0)),
        ]),
    ),
    "equality-reflexivity-bad-conclusion": (
        with_golden([step(11, 2, [], equal(var(0), var(0)), var(0))]),
        with_golden([step(11, 2, [], equal(var(0), var(1)), var(0))]),
    ),
    "equality-symmetry-bad-conclusion": (
        with_golden([
            step(1, 2, [equal(var(0), var(1))], equal(var(0), var(1)), u32(0)),
            step(12, 2, [equal(var(0), var(1))], equal(var(1), var(0)), u32(0)),
        ]),
        with_golden([
            step(1, 2, [equal(var(0), var(1))], equal(var(0), var(1)), u32(0)),
            step(12, 2, [equal(var(0), var(1))], equal(var(0), var(0)), u32(0)),
        ]),
    ),
    "equality-transitivity-bad-premises": (
        with_golden([
            step(1, 2, [equal(var(0), var(1)), equal(var(1), var(0)), equal(var(0), var(0))], equal(var(0), var(1)), u32(0)),
            step(1, 2, [equal(var(0), var(1)), equal(var(1), var(0)), equal(var(0), var(0))], equal(var(1), var(0)), u32(1)),
            step(1, 2, [equal(var(0), var(1)), equal(var(1), var(0)), equal(var(0), var(0))], equal(var(0), var(0)), u32(2)),
            step(13, 2, [equal(var(0), var(1)), equal(var(1), var(0)), equal(var(0), var(0))], equal(var(0), var(0)), u32(0) + u32(1)),
        ]),
        with_golden([
            step(1, 2, [equal(var(0), var(1)), equal(var(1), var(0)), equal(var(0), var(0))], equal(var(0), var(1)), u32(0)),
            step(1, 2, [equal(var(0), var(1)), equal(var(1), var(0)), equal(var(0), var(0))], equal(var(1), var(0)), u32(1)),
            step(1, 2, [equal(var(0), var(1)), equal(var(1), var(0)), equal(var(0), var(0))], equal(var(0), var(0)), u32(2)),
            step(13, 2, [equal(var(0), var(1)), equal(var(1), var(0)), equal(var(0), var(0))], equal(var(0), var(0)), u32(0) + u32(2)),
        ]),
    ),
    "equality-substitution-capture": (
        with_golden([
            step(1, 2, CAPTURE_CONTEXT, equal(var(0), var(1)), u32(0)),
            step(1, 2, CAPTURE_CONTEXT, CAPTURE_LEFT, u32(1)),
            step(14, 2, CAPTURE_CONTEXT, CAPTURE_RIGHT, u32(0) + u32(1) + CAPTURE_TEMPLATE),
        ]),
        with_golden([
            step(1, 2, CAPTURE_CONTEXT, equal(var(0), var(1)), u32(0)),
            step(1, 2, CAPTURE_CONTEXT, CAPTURE_LEFT, u32(1)),
            step(14, 2, CAPTURE_CONTEXT, CAPTURE_LEFT, u32(0) + u32(1) + CAPTURE_TEMPLATE),
        ]),
    ),
}

assert len(rule_mutations) == 14

for name, (control, _) in rule_mutations.items():
    positive["mutation-control-" + name] = control

negative = {name: mutant for name, (_, mutant) in rule_mutations.items()}
negative.update({
    "primitive-rule-trailing-argument": proof(CLOSED_EQ, [
        step(11, 1, [], equal(var(0), var(0)), var(0) + b"\x00"),
        step(9, 0, [], CLOSED_EQ, u32(0)),
    ]),
    "exchange-extreme-index": with_golden([
        step(1, 0, [CLOSED_EQ, CLOSED_MEM], CLOSED_EQ, u32(0)),
        step(4, 0, [CLOSED_MEM, CLOSED_EQ], CLOSED_EQ, u32(0) + u32(0xffffffff)),
    ]),
    "out-of-scope-index": proof(CLOSED_EQ, [step(11, 1, [], equal(var(1), var(1)), var(1))]),
    "forward-reference": proof(CLOSED_EQ, [step(5, 0, [], CLOSED_EQ, u32(1))]),
    "context-limit": proof(CLOSED_EQ, [step(1, 0, [CLOSED_EQ] * 257, CLOSED_EQ, u32(0))]),
    "tape-length-limit": proof_with_count(CLOSED_EQ, 65537),
})

too_deep = equal(var(0), var(0))
for _ in range(64):
    too_deep = forall(too_deep)
negative["formula-depth-limit"] = proof(too_deep, [step(1, 0, [too_deep], too_deep, u32(0))])
large_closed = CLOSED_EQ
for _ in range(50):
    large_closed = implies(CLOSED_EQ, large_closed)
large_judgment = judgment(0, [large_closed] * 40, large_closed)
assert len(large_judgment) > 65_536
negative["intermediate-judgment-limit"] = proof(
    large_closed,
    [node(1, large_judgment + u32(0))],
)

cumulative_closed = CLOSED_EQ
for _ in range(35):
    cumulative_closed = implies(CLOSED_EQ, cumulative_closed)
cumulative_context = [cumulative_closed] * 35
cumulative_judgment = judgment(0, cumulative_context, cumulative_closed)
assert len(cumulative_judgment) <= 65_536
assert len(cumulative_judgment) * 13 > 524_288
cumulative_steps = [node(1, cumulative_judgment + u32(0)) for _ in range(13)]
negative["cumulative-judgment-limit"] = with_golden(cumulative_steps)
assert len(negative["cumulative-judgment-limit"]) <= 1_048_576


def content_id(domain, content):
    return hashlib.sha256(domain + b"\0" + content).hexdigest()


out = pathlib.Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
manifest = []
for name, data in positive.items():
    path = out / ("accept-" + name + ".proof")
    path.write_bytes(data)
    # Claim is the first node after the 11-byte envelope.
    claim_len = 5 + int.from_bytes(data[12:16], "big")
    claim = data[11:11 + claim_len]
    expected = "ACCEPT claim={} proof={}".format(
        content_id(b"WRELA-CLAIM-ID-V1", claim),
        content_id(b"WRELA-PROOF-ID-V1", data),
    )
    manifest.append(("accept", name, str(path), expected))
for name, data in negative.items():
    path = out / ("reject-" + name + ".proof")
    path.write_bytes(data)
    manifest.append(("reject", name, str(path), "REJECT"))

with (out / "manifest.tsv").open("w", encoding="utf-8") as output:
    for row in manifest:
        output.write("\t".join(row) + "\n")
