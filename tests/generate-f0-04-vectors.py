#!/usr/bin/env python3
"""Generate black-box Claim reuse and Derived Object conformance inputs."""

import hashlib
import pathlib
import struct
import sys


def u32(n): return struct.pack(">I", n)
def node(tag, payload=b""): return bytes([tag]) + u32(len(payload)) + payload
def var(i): return node(1, u32(i))
def obj(identity): return node(7, identity)
def eq(a, b): return node(3, a + b)
FALSE = node(4)
def imp(a, b): return node(5, a + b)
def all_(a): return node(6, a)
def neg(a): return imp(a, FALSE)
def conj(a, b): return neg(imp(a, neg(b)))
def iff(a, b): return conj(imp(a, b), imp(b, a))
def exists(a): return neg(all_(neg(a)))
def identity(domain, content): return hashlib.sha256(domain + b"\0" + content).digest()
def ref(kind, identity_): return bytes([kind]) + identity_


def claim(formula, dependencies=()):
    dependencies = tuple(sorted(dependencies))
    return node(0x30, u32(len(dependencies)) + b"".join(dependencies) + formula)


def derived(characterization, dependencies=()):
    dependencies = tuple(sorted(dependencies))
    return node(0x31, u32(len(dependencies)) + b"".join(dependencies) + characterization)


def claim_id(content): return identity(b"WRELA-CLAIM-ID-V1", content)
def object_id(content): return identity(b"WRELA-FORMAL-OBJECT-ID-V1", content)
def proof_id(content): return identity(b"WRELA-PROOF-ID-V1", content)


def exact_unique(characterization):
    # exists x. P(x) and forall y. P(y) -> y = x
    # Reusing P unchanged beneath the y binder maps its open slot zero to y;
    # P's own binders already carry the correct relative de Bruijn indices.
    return exists(conj(characterization, all_(imp(characterization, eq(var(0), var(1))))))


def judgment(conclusion): return u32(0) + u32(0) + conclusion
def step(rule, conclusion, args=b""): return node(rule, judgment(conclusion) + args)
def proof(claim_node, steps): return node(0x32, claim_node + u32(len(steps)) + b"".join(steps))


def bare_proof(claim_formula, steps):
    payload = claim_formula + u32(len(steps)) + b"".join(steps)
    return b"WRPF\0\x01\x01" + u32(len(payload)) + payload


def establishing_bare(proof_bytes): return node(0x33, proof_bytes)


def lift_formula(data, amount, cutoff=0):
    tag = data[0]; n = int.from_bytes(data[1:5], "big"); p = data[5:5+n]
    if tag in (2, 3):
        out = b""; off = 0
        for _ in range(2):
            size = 5 + int.from_bytes(p[off+1:off+5], "big"); term = p[off:off+size]
            if term[0] != 1: raise ValueError("foundation proof has non-variable term")
            i = int.from_bytes(term[5:9], "big")
            out += var(i if i < cutoff else i + amount); off += size
        return node(tag, out)
    if tag == 4: return FALSE
    if tag == 5:
        m = 5 + int.from_bytes(p[1:5], "big")
        return imp(lift_formula(p[:m], amount, cutoff), lift_formula(p[m:], amount, cutoff))
    if tag == 6: return all_(lift_formula(p, amount, cutoff + 1))
    raise ValueError("formula")


class Tape:
    def __init__(self): self.steps = []
    def add(self, rule, depth, context, conclusion, args=b""):
        self.steps.append(node(rule, u32(depth) + u32(len(context)) + b"".join(context) + conclusion + args))
        return len(self.steps) - 1
    def assume(self, depth, context, index): return self.add(1, depth, context, context[index], u32(index))
    def weaken_end(self, premise, depth, context, conclusion, inserted):
        return self.add(2, depth, context + [inserted], conclusion, u32(premise) + u32(len(context)) + inserted)
    def intro(self, premise, depth, context, antecedent, consequent):
        return self.add(6, depth, context, imp(antecedent, consequent), u32(premise))
    def elim(self, major, minor, depth, context, conclusion):
        return self.add(7, depth, context, conclusion, u32(major) + u32(minor))
    def forall_intro(self, premise, depth, context, body):
        return self.add(9, depth, context, all_(body), u32(premise))
    def forall_elim(self, premise, depth, context, conclusion, term):
        return self.add(10, depth, context, conclusion, u32(premise) + term)


def empty_unique_foundation_proof(characterization):
    """A direct FOL/equality/ZF proof that the empty set exists uniquely."""
    tape = Tape(); goal = exact_unique(characterization)
    extensionality = all_(all_(imp(all_(iff(node(2, var(0)+var(2)), node(2, var(0)+var(1)))), eq(var(1), var(0)))))
    empty_exists = exists(characterization)
    goal_implies_false = imp(goal, FALSE)
    foundation_context = [empty_exists, extensionality, goal_implies_false]
    empty_at_x = characterization
    no_witness = all_(imp(conj(empty_at_x, all_(imp(empty_at_x, eq(var(0), var(1))))), FALSE))
    # Under the witness x.
    witness_context = foundation_context + [empty_at_x]
    no_witness_context = witness_context + [no_witness]
    # Prove uniqueness under y.
    other_empty_context = [lift_formula(formula, 1) for formula in no_witness_context] + [empty_at_x]
    element_context = [lift_formula(formula, 1) for formula in other_empty_context]
    element_in_x = node(2, var(0) + var(2)); element_in_y = node(2, var(0) + var(1))
    not_element_in_x = neg(element_in_x); not_element_in_y = neg(element_in_y)
    # element_in_x -> element_in_y
    assume_element_in_x_context = element_context + [element_in_x]
    empty_x = tape.assume(3, assume_element_in_x_context, 3)
    not_in_x = tape.forall_elim(empty_x, 3, assume_element_in_x_context, not_element_in_x, var(0))
    in_x = tape.assume(3, assume_element_in_x_context, len(assume_element_in_x_context)-1)
    contradiction_from_x = tape.elim(not_in_x, in_x, 3, assume_element_in_x_context, FALSE)
    in_y_from_false = tape.add(5, 3, assume_element_in_x_context, element_in_y, u32(contradiction_from_x))
    x_membership_implies_y = tape.intro(in_y_from_false, 3, element_context, element_in_x, element_in_y)
    # element_in_y -> element_in_x
    assume_element_in_y_context = element_context + [element_in_y]
    empty_y = tape.assume(3, assume_element_in_y_context, 5)
    not_in_y = tape.forall_elim(empty_y, 3, assume_element_in_y_context, not_element_in_y, var(0))
    in_y = tape.assume(3, assume_element_in_y_context, len(assume_element_in_y_context)-1)
    contradiction_from_y = tape.elim(not_in_y, in_y, 3, assume_element_in_y_context, FALSE)
    in_x_from_false = tape.add(5, 3, assume_element_in_y_context, element_in_x, u32(contradiction_from_y))
    y_membership_implies_x = tape.intro(in_x_from_false, 3, element_context, element_in_y, element_in_x)
    # conjunction of the implications
    forward = imp(element_in_x, element_in_y); reverse = imp(element_in_y, element_in_x)
    equivalence_denial = imp(forward, neg(reverse)); denial_context = element_context + [equivalence_denial]
    forward_weakened = tape.weaken_end(x_membership_implies_y, 3, element_context, forward, equivalence_denial)
    reverse_weakened = tape.weaken_end(y_membership_implies_x, 3, element_context, reverse, equivalence_denial)
    denial_assumption = tape.assume(3, denial_context, len(denial_context)-1)
    reverse_denial = tape.elim(denial_assumption, forward_weakened, 3, denial_context, neg(reverse))
    equivalence_contradiction = tape.elim(reverse_denial, reverse_weakened, 3, denial_context, FALSE)
    membership_equivalence = iff(element_in_x, element_in_y)
    equivalence_proof = tape.intro(equivalence_contradiction, 3, element_context, equivalence_denial, FALSE)
    all_elements_equivalent = tape.forall_intro(equivalence_proof, 2, other_empty_context, membership_equivalence)
    # extensionality gives x=y, symmetry gives y=x
    extensionality_assumption = tape.assume(2, other_empty_context, 1)
    after_x = all_(imp(all_(iff(node(2, var(0)+var(3)), node(2, var(0)+var(1)))), eq(var(2), var(0))))
    extensionality_at_x = tape.forall_elim(extensionality_assumption, 2, other_empty_context, after_x, var(1))
    extensionality_at_xy_formula = imp(all_(iff(element_in_x, element_in_y)), eq(var(1), var(0)))
    extensionality_at_xy = tape.forall_elim(extensionality_at_x, 2, other_empty_context, extensionality_at_xy_formula, var(0))
    x_equals_y = tape.elim(extensionality_at_xy, all_elements_equivalent, 2, other_empty_context, eq(var(1), var(0)))
    y_equals_x = tape.add(12, 2, other_empty_context, eq(var(0), var(1)), u32(x_equals_y))
    empty_y_implies_equality = tape.intro(y_equals_x, 2, [lift_formula(formula, 1) for formula in no_witness_context], empty_at_x, eq(var(0), var(1)))
    unique_witness = all_(imp(empty_at_x, eq(var(0), var(1))))
    uniqueness_proof = tape.forall_intro(empty_y_implies_equality, 1, no_witness_context, imp(empty_at_x, eq(var(0), var(1))))
    # Build P(x) and uniqueness, contradict the assumed no-witness formula.
    conjunction_denial = imp(empty_at_x, neg(unique_witness)); conjunction_context = no_witness_context + [conjunction_denial]
    empty_x_assumption = tape.assume(1, no_witness_context, 3)
    empty_x_weakened = tape.weaken_end(empty_x_assumption, 1, no_witness_context, empty_at_x, conjunction_denial)
    uniqueness_weakened = tape.weaken_end(uniqueness_proof, 1, no_witness_context, unique_witness, conjunction_denial)
    conjunction_denial_assumption = tape.assume(1, conjunction_context, len(conjunction_context)-1)
    uniqueness_denial = tape.elim(conjunction_denial_assumption, empty_x_weakened, 1, conjunction_context, neg(unique_witness))
    conjunction_contradiction = tape.elim(uniqueness_denial, uniqueness_weakened, 1, conjunction_context, FALSE)
    witness_and_unique = conj(empty_at_x, unique_witness)
    witness_and_unique_proof = tape.intro(conjunction_contradiction, 1, no_witness_context, conjunction_denial, FALSE)
    no_witness_assumption = tape.assume(1, no_witness_context, 4)
    witness_denial = tape.forall_elim(no_witness_assumption, 1, no_witness_context, neg(witness_and_unique), var(0))
    witness_contradiction = tape.elim(witness_denial, witness_and_unique_proof, 1, no_witness_context, FALSE)
    goal_from_witness = tape.intro(witness_contradiction, 1, witness_context, no_witness, FALSE)
    negated_goal_assumption = tape.assume(1, witness_context, 2)
    false_from_witness = tape.elim(negated_goal_assumption, goal_from_witness, 1, witness_context, FALSE)
    empty_x_implies_false = tape.intro(false_from_witness, 1, foundation_context, empty_at_x, FALSE)
    every_empty_candidate_false = tape.forall_intro(empty_x_implies_false, 0, foundation_context, imp(empty_at_x, FALSE))
    empty_exists_assumption = tape.assume(0, foundation_context, 0)
    foundation_contradiction = tape.elim(empty_exists_assumption, every_empty_candidate_false, 0, foundation_context, FALSE)
    double_negated_goal = tape.intro(foundation_contradiction, 0, [empty_exists, extensionality], goal_implies_false, FALSE)
    goal_under_foundation = tape.add(8, 0, [empty_exists, extensionality], goal, u32(double_negated_goal))
    extensionality_implies_goal = tape.intro(goal_under_foundation, 0, [empty_exists], extensionality, goal)
    foundation_implies_goal = tape.intro(extensionality_implies_goal, 0, [], empty_exists, imp(extensionality, goal))
    empty_set_axiom = tape.add(16, 0, [], empty_exists)
    goal_from_extensionality = tape.elim(foundation_implies_goal, empty_set_axiom, 0, [], imp(extensionality, goal))
    extensionality_axiom = tape.add(15, 0, [], extensionality)
    tape.elim(goal_from_extensionality, extensionality_axiom, 0, [], goal)
    return bare_proof(goal, tape.steps)


def corpus(entries, certifications, names, candidate):
    payload = u32(len(entries))
    for declared_id, content, evidence in entries:
        payload += declared_id + content
        if content[0] == 0x30: payload += evidence
    payload += u32(len(certifications))
    for oid, cid in certifications: payload += oid + cid
    payload += u32(len(names))
    for name, kind, target in names:
        encoded = name.encode("utf-8")
        payload += u32(len(encoded)) + encoded + bytes([kind]) + target
    payload += candidate
    return b"WRCI\0\x01\x01" + u32(len(payload)) + payload


def corpus_envelope(payload):
    return b"WRCI\0\x01\x01" + u32(len(payload)) + payload


base_formula = all_(eq(var(0), var(0)))
base_claim = claim(base_formula)
base_id = claim_id(base_claim)
base_tape = Tape(); base_reflexive = base_tape.add(11, 1, [], eq(var(0), var(0)), var(0)); base_tape.add(9, 0, [], base_formula, u32(base_reflexive))
base_evidence = establishing_bare(bare_proof(base_formula, base_tape.steps))
dependent_claim = claim(base_formula, [ref(1, base_id)])
reuse = proof(dependent_claim, [step(24, base_formula, base_id)])
dependent_evidence = reuse

# The empty-set characterization is set-theoretic and has one open object slot.
empty_characterization = all_(neg(node(2, var(0) + var(1))))
unique_claim = claim(exact_unique(empty_characterization))
unique_id = claim_id(unique_claim)
unique_evidence = establishing_bare(empty_unique_foundation_proof(empty_characterization))
empty_object = derived(empty_characterization)
empty_id = object_id(empty_object)
object_claim_formula = eq(obj(empty_id), obj(empty_id))
object_claim = claim(object_claim_formula, [ref(2, empty_id)])
object_proof = proof(object_claim, [step(11, object_claim_formula, obj(empty_id))])

# Independently reviewed identities: these are contract fixtures, not expected
# values derived from the implementation under test.
assert base_id.hex() == "fed40025d74a3174b4d1a13a70c7a75b6f67e75264e24e441c8c855a3eff31e1"
assert unique_id.hex() == "100c7f340a44f7c889c70e43d340305e94446b70a34233214d949011396d3c0f"
assert empty_id.hex() == "6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032"
assert identity(b"WRELA-CLAIM-ID-V1", base_formula).hex() == "8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c"
assert proof_id(base_evidence[5:]).hex() == "52178d03bbfc257c65ad3ecd942200d3bdc99d3adfb43bb4a3387f1850453282"
assert identity(b"WRELA-CLAIM-ID-V1", exact_unique(empty_characterization)).hex() == "dc6c71cc6282a6e0fe18687572ae3335187d14d1d31d4a9c4fb1ce3e0a6694b8"
assert proof_id(unique_evidence[5:]).hex() == "e2e7dcf686062e3c9ad3ff0a6b918f9d92b0b6663fd263f1bb5cf7889f4b3b2c"


FIXED_ACCEPT_RESULTS = {
    "reuse-accepted-claim": "ACCEPT claim=90411cacd11db377f4632b0fdec5e999c0eff966e67a127ec7541eddecfd2be3 proof=3117e12a22ed5a5c724ccfa01547de4c951b3e2a58bfc85dd3609dc904f87521",
    "reuse-same-claim-distinct-proof-a": "ACCEPT claim=90411cacd11db377f4632b0fdec5e999c0eff966e67a127ec7541eddecfd2be3 proof=3117e12a22ed5a5c724ccfa01547de4c951b3e2a58bfc85dd3609dc904f87521",
    "reuse-same-claim-distinct-proof-b": "ACCEPT claim=90411cacd11db377f4632b0fdec5e999c0eff966e67a127ec7541eddecfd2be3 proof=bc7b3426ca80e260fe777d187e85a23859675ba76bd504e2e4cf5e672ecffc14",
    "changed-dependency-changes-claim-identity": "ACCEPT claim=20d7568179b98f146bbee4360ee4e2a20d16b7cc7daf718db8da8bb24de14c8a proof=d606d5aae0022402915f83bd83a42e0821ab12e0210a6f26e1d9f0e58fd94035",
    "derived-object-after-certification": "ACCEPT claim=2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa proof=273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c",
    "derived-object-name-empty": "ACCEPT claim=2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa proof=273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c",
    "derived-object-name-nil": "ACCEPT claim=2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa proof=273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c",
}


positive = {
    "reuse-accepted-claim": corpus([(base_id, base_claim, base_evidence)], [], [], reuse),
    "reuse-same-claim-distinct-proof-a": corpus([(base_id, base_claim, base_evidence)], [], [], reuse),
    "reuse-same-claim-distinct-proof-b": corpus([(base_id, base_claim, base_evidence)], [], [], proof(dependent_claim, [step(24, base_formula, base_id), step(24, base_formula, base_id)])),
    "changed-dependency-changes-claim-identity": corpus(
        [(base_id, base_claim, base_evidence), (claim_id(dependent_claim), dependent_claim, dependent_evidence)], [], [],
        proof(claim(base_formula, [ref(1, claim_id(dependent_claim))]), [step(24, base_formula, claim_id(dependent_claim))])),
    "derived-object-after-certification": corpus([(unique_id, unique_claim, unique_evidence), (empty_id, empty_object, None)], [(empty_id, unique_id)], [], object_proof),
    "derived-object-name-empty": corpus([(unique_id, unique_claim, unique_evidence), (empty_id, empty_object, None)], [(empty_id, unique_id)], [("empty", 2, empty_id)], object_proof),
    "derived-object-name-nil": corpus([(unique_id, unique_claim, unique_evidence), (empty_id, empty_object, None)], [(empty_id, unique_id)], [("nil", 2, empty_id)], object_proof),
}

wrong_characterization = all_(eq(var(0), var(0)))
wrong_object = derived(wrong_characterization)
wrong_id = object_id(wrong_object)
wrong_formula = eq(obj(wrong_id), obj(wrong_id))
wrong_claim = claim(wrong_formula, [ref(2, wrong_id)])
wrong_proof = proof(wrong_claim, [step(11, wrong_formula, obj(wrong_id))])

missing_id = bytes.fromhex("ab" * 32)
missing_formula = eq(obj(missing_id), obj(missing_id))
missing_claim = claim(missing_formula, [ref(2, missing_id)])
missing_proof = proof(missing_claim, [step(11, missing_formula, obj(missing_id))])

# Claimed identities make the cycle representable; identity validation must not
# hide the required deterministic cycle rejection.
cycle_a_id = bytes.fromhex("ca" * 32); cycle_b_id = bytes.fromhex("cb" * 32)
cycle_a = claim(base_formula, [ref(1, cycle_b_id)])
cycle_b = claim(base_formula, [ref(1, cycle_a_id)])

negative = {
    "missing-claim": corpus([], [], [], reuse),
    "raw-unproved-claim-injection": corpus([(base_id, base_claim, node(0x34))], [], [], reuse),
    "dependency-kind-mismatch": corpus([(base_id, base_claim, base_evidence)], [], [], proof(claim(base_formula, [ref(2, base_id)]), [step(24, base_formula, base_id)])),
    "undeclared-claim-assumption": corpus([(base_id, base_claim, base_evidence)], [], [], proof(claim(base_formula), [step(24, base_formula, base_id)])),
    "unused-declared-claim": corpus([(base_id, base_claim, base_evidence)], [], [], proof(dependent_claim, [step(11, base_formula, var(0))])),
    "derived-object-before-certification": corpus([(unique_id, unique_claim, unique_evidence), (empty_id, empty_object, None)], [], [], object_proof),
    "unproved-uniqueness-claim": corpus([(unique_id, unique_claim, base_evidence), (empty_id, empty_object, None)], [(empty_id, unique_id)], [], object_proof),
    "derived-object-wrong-characterization": corpus([(unique_id, unique_claim, unique_evidence), (wrong_id, wrong_object, None)], [(wrong_id, unique_id)], [], wrong_proof),
    "derived-object-unavailable": corpus([(unique_id, unique_claim, unique_evidence)], [(missing_id, unique_id)], [], missing_proof),
    "undeclared-object": corpus([(unique_id, unique_claim, unique_evidence), (empty_id, empty_object, None)], [(empty_id, unique_id)], [], proof(claim(object_claim_formula), [step(11, object_claim_formula, obj(empty_id))])),
    "dependency-cycle": corpus([(cycle_a_id, cycle_a, node(0x34)), (cycle_b_id, cycle_b, node(0x34))], [], [], reuse),
}

# Each count family exercises both its maximum and minimum-remaining-byte guard.
malformed_identity = bytes.fromhex("dd" * 32)
negative["count-guard-dependency-over-limit"] = corpus(
    [(malformed_identity, node(0x30, u32(4097)), node(0x34))], [], [], reuse)
negative["count-guard-dependency-items-truncated"] = corpus(
    [(malformed_identity, node(0x30, u32(1)), node(0x34))], [], [], reuse)
negative["count-guard-available-over-limit"] = corpus_envelope(u32(4097))
negative["count-guard-available-items-truncated"] = corpus_envelope(u32(1))
negative["count-guard-certification-over-limit"] = corpus_envelope(u32(0) + u32(4097))
negative["count-guard-certification-items-truncated"] = corpus_envelope(u32(0) + u32(1))

# Judgment-prefix budgets are checked before formula/context construction.
large_closed = base_formula
for _ in range(50): large_closed = imp(base_formula, large_closed)
large_body = u32(0) + u32(40) + large_closed * 40 + large_closed + u32(0)
assert len(large_body) > 65_536
per_resource_proof = proof(dependent_claim, [node(1, large_body), step(24, base_formula, base_id)])
negative["wrci-per-judgment-limit"] = corpus([(base_id, base_claim, base_evidence)], [], [], per_resource_proof)

cumulative_closed = base_formula
for _ in range(35): cumulative_closed = imp(base_formula, cumulative_closed)
cumulative_prefix = u32(0) + u32(35) + cumulative_closed * 35 + cumulative_closed
assert len(cumulative_prefix) <= 65_536 and len(cumulative_prefix) * 13 > 524_288
cumulative_steps = [node(1, cumulative_prefix + u32(0)) for _ in range(13)] + [step(24, base_formula, base_id)]
negative["wrci-cumulative-judgment-limit"] = corpus([(base_id, base_claim, base_evidence)], [], [], proof(dependent_claim, cumulative_steps))

out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
(out / "unique-foundation.proof").write_bytes(unique_evidence[5:])
rows = []
for name, data in positive.items():
    path = out / ("accept-" + name + ".corpus"); path.write_bytes(data)
    candidate = data[data.rfind(bytes([0x32])):]
    # Find the candidate structurally rather than trusting byte search.
    off = 11; count = int.from_bytes(data[off:off+4], "big"); off += 4
    for _ in range(count):
        off += 32; content_tag = data[off]; off += 5 + int.from_bytes(data[off+1:off+5], "big")
        if content_tag == 0x30: off += 5 + int.from_bytes(data[off+1:off+5], "big")
    certs = int.from_bytes(data[off:off+4], "big"); off += 4 + certs * 64
    names = int.from_bytes(data[off:off+4], "big"); off += 4
    for _ in range(names):
        n = int.from_bytes(data[off:off+4], "big"); off += 4 + n + 33
    candidate = data[off:]
    (out / ("accept-" + name + ".candidate")).write_bytes(candidate)
    claim_len = 5 + int.from_bytes(candidate[6:10], "big")
    calculated = "ACCEPT claim={} proof={}".format(
        claim_id(candidate[5:5+claim_len]).hex(), proof_id(candidate).hex())
    assert calculated == FIXED_ACCEPT_RESULTS[name], name
    rows.append(("accept", name, str(path), FIXED_ACCEPT_RESULTS[name]))
for name, data in negative.items():
    path = out / ("reject-" + name + ".corpus"); path.write_bytes(data)
    rows.append(("reject", name, str(path), "REJECT"))
with (out / "manifest.tsv").open("w") as f:
    for row in rows: f.write("\t".join(row) + "\n")
