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


def corpus(entries, certifications, names, candidate):
    payload = u32(len(entries))
    for declared_id, content in entries:
        payload += declared_id + content
    payload += u32(len(certifications))
    for oid, cid in certifications: payload += oid + cid
    payload += u32(len(names))
    for name, kind, target in names:
        encoded = name.encode("utf-8")
        payload += u32(len(encoded)) + encoded + bytes([kind]) + target
    payload += candidate
    return b"WRCI\0\x01\x01" + u32(len(payload)) + payload


base_formula = all_(eq(var(0), var(0)))
base_claim = claim(base_formula)
base_id = claim_id(base_claim)
dependent_claim = claim(base_formula, [ref(1, base_id)])
reuse = proof(dependent_claim, [step(24, base_formula, base_id)])

# The empty-set characterization is set-theoretic and has one open object slot.
empty_characterization = all_(neg(node(2, var(0) + var(1))))
unique_claim = claim(exact_unique(empty_characterization))
unique_id = claim_id(unique_claim)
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
    "reuse-accepted-claim": corpus([(base_id, base_claim)], [], [], reuse),
    "reuse-same-claim-distinct-proof-a": corpus([(base_id, base_claim)], [], [], reuse),
    "reuse-same-claim-distinct-proof-b": corpus([(base_id, base_claim)], [], [], proof(dependent_claim, [step(24, base_formula, base_id), step(24, base_formula, base_id)])),
    "changed-dependency-changes-claim-identity": corpus(
        [(base_id, base_claim), (claim_id(dependent_claim), dependent_claim)], [], [],
        proof(claim(base_formula, [ref(1, claim_id(dependent_claim))]), [step(24, base_formula, claim_id(dependent_claim))])),
    "derived-object-after-certification": corpus([(unique_id, unique_claim), (empty_id, empty_object)], [(empty_id, unique_id)], [], object_proof),
    "derived-object-name-empty": corpus([(unique_id, unique_claim), (empty_id, empty_object)], [(empty_id, unique_id)], [("empty", 2, empty_id)], object_proof),
    "derived-object-name-nil": corpus([(unique_id, unique_claim), (empty_id, empty_object)], [(empty_id, unique_id)], [("nil", 2, empty_id)], object_proof),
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
    "dependency-kind-mismatch": corpus([(base_id, base_claim)], [], [], proof(claim(base_formula, [ref(2, base_id)]), [step(24, base_formula, base_id)])),
    "undeclared-claim-assumption": corpus([(base_id, base_claim)], [], [], proof(claim(base_formula), [step(24, base_formula, base_id)])),
    "unused-declared-claim": corpus([(base_id, base_claim)], [], [], proof(dependent_claim, [step(11, base_formula, var(0))])),
    "derived-object-before-certification": corpus([(unique_id, unique_claim), (empty_id, empty_object)], [], [], object_proof),
    "derived-object-wrong-characterization": corpus([(unique_id, unique_claim), (wrong_id, wrong_object)], [(wrong_id, unique_id)], [], wrong_proof),
    "derived-object-unavailable": corpus([(unique_id, unique_claim)], [(missing_id, unique_id)], [], missing_proof),
    "undeclared-object": corpus([(unique_id, unique_claim), (empty_id, empty_object)], [(empty_id, unique_id)], [], proof(claim(object_claim_formula), [step(11, object_claim_formula, obj(empty_id))])),
    "dependency-cycle": corpus([(cycle_a_id, cycle_a), (cycle_b_id, cycle_b)], [], [], reuse),
}

out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
rows = []
for name, data in positive.items():
    path = out / ("accept-" + name + ".corpus"); path.write_bytes(data)
    candidate = data[data.rfind(bytes([0x32])):]
    # Find the candidate structurally rather than trusting byte search.
    off = 11; count = int.from_bytes(data[off:off+4], "big"); off += 4
    for _ in range(count):
        off += 32; off += 5 + int.from_bytes(data[off+1:off+5], "big")
    certs = int.from_bytes(data[off:off+4], "big"); off += 4 + certs * 64
    names = int.from_bytes(data[off:off+4], "big"); off += 4
    for _ in range(names):
        n = int.from_bytes(data[off:off+4], "big"); off += 4 + n + 33
    candidate = data[off:]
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
