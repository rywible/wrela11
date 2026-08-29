#!/usr/bin/env python3
"""Generate the independent black-box ZF foundation conformance corpus."""

import hashlib
import pathlib
import struct
import sys


def u32(n): return struct.pack(">I", n)
def node(tag, payload=b""): return bytes([tag]) + u32(len(payload)) + payload
def var(i): return node(1, u32(i))
def mem(a, b): return node(2, var(a) + var(b))
def eq(a, b): return node(3, var(a) + var(b))
FALSE = node(4)
def imp(a, b): return node(5, a + b)
def all_(a): return node(6, a)
def neg(a): return imp(a, FALSE)
def conj(a, b): return neg(imp(a, neg(b)))
def disj(a, b): return imp(neg(a), b)
def iff(a, b): return conj(imp(a, b), imp(b, a))
def exists(a): return neg(all_(neg(a)))


def term_index(term): return struct.unpack(">I", term[5:9])[0]


def lift_formula(data, amount, cutoff=0):
    tag = data[0]
    n = struct.unpack(">I", data[1:5])[0]
    payload = data[5:5+n]
    if tag in (2, 3):
        terms = []
        off = 0
        for _ in range(2):
            size = 5 + struct.unpack(">I", payload[off+1:off+5])[0]
            i = term_index(payload[off:off+size])
            terms.append(var(i if i < cutoff else i + amount))
            off += size
        return node(tag, b"".join(terms))
    if tag == 4: return FALSE
    if tag == 5:
        left_n = 5 + struct.unpack(">I", payload[1:5])[0]
        return imp(lift_formula(payload[:left_n], amount, cutoff), lift_formula(payload[left_n:], amount, cutoff))
    if tag == 6: return all_(lift_formula(payload, amount, cutoff + 1))
    raise ValueError("formula")


# Exact ZF axioms. Variables in comments are ordered outermost to innermost.
EXTENSIONALITY = all_(all_(imp(all_(iff(mem(0, 2), mem(0, 1))), eq(1, 0))))
EMPTY_SET = exists(all_(neg(mem(0, 1))))
PAIRING = all_(all_(exists(all_(iff(mem(0, 1), disj(eq(0, 3), eq(0, 2)))))))
UNION = all_(exists(all_(iff(mem(0, 1), exists(conj(mem(0, 3), mem(1, 0)))))))
POWER_SET = all_(exists(all_(iff(mem(0, 1), all_(imp(mem(0, 1), mem(0, 3)))))))

# Infinity: some i contains an empty member and is closed under successor.
empty_member = exists(conj(mem(0, 1), all_(neg(mem(0, 1)))))
successor = exists(conj(mem(0, 2), all_(iff(mem(0, 1), disj(mem(0, 2), eq(0, 2))))))
INFINITY = exists(conj(empty_member, all_(imp(mem(0, 1), successor))))
FOUNDATION = all_(imp(exists(mem(0, 1)), exists(conj(mem(0, 1), all_(imp(mem(0, 2), neg(mem(0, 1))))))))

AXIOMS = [EXTENSIONALITY, EMPTY_SET, PAIRING, UNION, POWER_SET, INFINITY, FOUNDATION]


def universal_close(formula, count):
    for _ in range(count): formula = all_(formula)
    return formula


def separation(template, parameters):
    pred = instantiate(template, [0] + [3 + i for i in range(parameters)])
    body = iff(mem(0, 1), conj(mem(0, 2), pred))
    return universal_close(all_(exists(all_(body))), parameters)


def replacement(template, parameters):
    phi_xy = instantiate(template, [0, 1] + [3 + i for i in range(parameters)])
    phi_xz = instantiate(template, [0, 2] + [4 + i for i in range(parameters)])
    unique = all_(imp(phi_xz, eq(0, 2)))
    functional = all_(imp(mem(0, 1), exists(conj(phi_xy, unique))))
    image_phi = instantiate(template, [1, 0] + [4 + i for i in range(parameters)])
    image = exists(conj(mem(0, 3), image_phi))
    result = exists(all_(iff(mem(0, 1), image)))
    return universal_close(all_(imp(functional, result)), parameters)


def instantiate(data, slots, binders=0):
    """Capture-avoiding simultaneous substitution of the template slots."""
    tag = data[0]; n = struct.unpack(">I", data[1:5])[0]; p = data[5:5+n]
    if tag in (2, 3):
        out = b""; off = 0
        for _ in range(2):
            size = 5 + struct.unpack(">I", p[off+1:off+5])[0]
            i = term_index(p[off:off+size])
            if i < binders:
                out += var(i)
            else:
                slot = i - binders
                if slot >= len(slots): raise ValueError("hidden variable")
                out += var(slots[slot] + binders)
            off += size
        return node(tag, out)
    if tag == 4: return FALSE
    if tag == 5:
        m = 5 + struct.unpack(">I", p[1:5])[0]
        return imp(instantiate(p[:m], slots, binders), instantiate(p[m:], slots, binders))
    if tag == 6: return all_(instantiate(p, slots, binders + 1))
    raise ValueError("formula")


def judgment(depth, context, conclusion):
    return u32(depth) + u32(len(context)) + b"".join(context) + conclusion


def step(rule, conclusion, args=b"", depth=0, context=()):
    return node(rule, judgment(depth, context, conclusion) + args)


def proof(claim, steps):
    p = claim + u32(len(steps)) + b"".join(steps)
    return b"WRPF\0\x01\x01" + u32(len(p)) + p


def manifest_bytes():
    # Formula tags, logical/equality rules, exact axiom formulas, schema tags.
    p = b"\x00\x01" + bytes([6]) + bytes(range(1, 7)) + bytes([14]) + bytes(range(1, 15))
    p += bytes([len(AXIOMS)])
    for tag, formula in zip(range(15, 22), AXIOMS): p += bytes([tag]) + formula
    p += b"\x02\x16\x17"
    return b"WRFM\0\x01\x01" + u32(len(p)) + p


def identity(domain, content): return hashlib.sha256(domain + b"\0" + content).hexdigest()


def mutate_first_membership(formula):
    data = bytearray(formula)
    for i in range(len(data) - 4):
        if data[i] == 2:
            n = int.from_bytes(data[i + 1:i + 5], "big")
            if n == 18 and i + 23 <= len(data):
                data[i] = 3
                return bytes(data)
    raise ValueError("axiom has no membership")


out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
rows = []
manifest = manifest_bytes()
(out / "foundation.manifest").write_bytes(manifest)
rows.append(("accept", "canonical-foundation-manifest", str(out / "foundation.manifest"), "FOUNDATION root=" + identity(b"WRELA-FOUNDATION-ROOT-V1", manifest)))
for name, mutate in {
    "manifest-added-axiom": manifest + b"\x18",
    "manifest-removed-axiom": manifest[:-1],
    "manifest-altered-axiom": manifest[:35] + bytes([manifest[35] ^ 1]) + manifest[36:],
}.items():
    path = out / ("reject-" + name); path.write_bytes(mutate); rows.append(("reject", name, str(path), "REJECT"))

names = ["extensionality", "empty-set", "pairing", "union", "power-set", "infinity", "foundation"]
for tag, name, axiom in zip(range(15, 22), names, AXIOMS):
    path = out / ("accept-" + name + ".proof"); data = proof(axiom, [step(tag, axiom)]); path.write_bytes(data)
    rows.append(("accept", name, str(path), "ACCEPT claim={} proof={}".format(identity(b"WRELA-CLAIM-ID-V1", axiom), identity(b"WRELA-PROOF-ID-V1", data))))
    bad = mutate_first_membership(axiom)
    path = out / ("reject-" + name + "-structural-lookalike.proof"); path.write_bytes(proof(bad, [step(tag, bad)])); rows.append(("reject", name + "-structural-lookalike", str(path), "REJECT"))

sep_template = mem(0, 1)  # x in parameter
sep = separation(sep_template, 1)
data = proof(sep, [step(22, sep, u32(1) + sep_template)]); path = out / "accept-separation.proof"; path.write_bytes(data)
rows.append(("accept", "separation", str(path), "ACCEPT claim={} proof={}".format(identity(b"WRELA-CLAIM-ID-V1", sep), identity(b"WRELA-PROOF-ID-V1", data))))

repl_template = eq(0, 1)  # y = x
repl = replacement(repl_template, 0)
data = proof(repl, [step(23, repl, u32(0) + repl_template)]); path = out / "accept-replacement.proof"; path.write_bytes(data)
rows.append(("accept", "replacement", str(path), "ACCEPT claim={} proof={}".format(identity(b"WRELA-CLAIM-ID-V1", repl), identity(b"WRELA-PROOF-ID-V1", data))))

nested_sep_template = all_(eq(0, 1))
nested_sep = separation(nested_sep_template, 0)
data = proof(nested_sep, [step(22, nested_sep, u32(0) + nested_sep_template)]); path = out / "accept-separation-nested-binder.proof"; path.write_bytes(data)
rows.append(("accept", "separation-nested-binder", str(path), "ACCEPT claim={} proof={}".format(identity(b"WRELA-CLAIM-ID-V1", nested_sep), identity(b"WRELA-PROOF-ID-V1", data))))

parameter_repl_template = conj(eq(0, 1), mem(1, 2))
parameter_repl = replacement(parameter_repl_template, 1)
data = proof(parameter_repl, [step(23, parameter_repl, u32(1) + parameter_repl_template)]); path = out / "accept-replacement-parameter.proof"; path.write_bytes(data)
rows.append(("accept", "replacement-parameter", str(path), "ACCEPT claim={} proof={}".format(identity(b"WRELA-CLAIM-ID-V1", parameter_repl), identity(b"WRELA-PROOF-ID-V1", data))))

bad_schema = {
    "separation-labeled-arbitrary": (22, EXTENSIONALITY, u32(0) + mem(0, 0)),
    "separation-hidden-variable": (22, sep, u32(0) + mem(0, 1)),
    "separation-parameter-limit": (22, sep, u32(33) + sep_template),
    "separation-capture": (22, sep, u32(1) + mem(0, 0)),
    "separation-bad-substitution": (22, mutate_first_membership(sep), u32(1) + sep_template),
    "replacement-labeled-arbitrary": (23, EXTENSIONALITY, u32(0) + eq(0, 1)),
    "replacement-hidden-variable": (23, repl, u32(0) + eq(0, 2)),
    "replacement-parameter-limit": (23, repl, u32(33) + repl_template),
    "replacement-capture": (23, repl, u32(1) + eq(0, 1)),
    "replacement-bad-substitution": (23, mutate_first_membership(repl), u32(0) + repl_template),
    "choice-extra-axiom": (24, EXTENSIONALITY, b""),
}
for name, (tag, claim, args) in bad_schema.items():
    data = proof(claim, [step(tag, claim, args)]); path = out / ("reject-" + name + ".proof"); path.write_bytes(data); rows.append(("reject", name, str(path), "REJECT"))

with (out / "manifest.tsv").open("w") as f:
    for row in rows: f.write("\t".join(row) + "\n")
