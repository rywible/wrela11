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


def separation(template, parameters, instantiator=None):
    instantiator = instantiator or instantiate
    pred = instantiator(template, [0] + [3 + i for i in range(parameters)])
    body = iff(mem(0, 1), conj(mem(0, 2), pred))
    return universal_close(all_(exists(all_(body))), parameters)


def replacement(template, parameters, instantiator=None, uniqueness=eq(0, 1)):
    instantiator = instantiator or instantiate
    phi_xy = instantiator(template, [0, 1] + [3 + i for i in range(parameters)])
    phi_xz = instantiator(template, [0, 2] + [4 + i for i in range(parameters)])
    unique = all_(imp(phi_xz, uniqueness))
    functional = all_(imp(mem(0, 1), exists(conj(phi_xy, unique))))
    image_phi = instantiator(template, [1, 0] + [4 + i for i in range(parameters)])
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


def instantiate_naively(data, slots, binders=0):
    """Deliberately wrong substitution that lets outer slots be captured."""
    tag = data[0]; n = struct.unpack(">I", data[1:5])[0]; p = data[5:5+n]
    if tag in (2, 3):
        out = b""; off = 0
        for _ in range(2):
            size = 5 + struct.unpack(">I", p[off+1:off+5])[0]
            i = term_index(p[off:off+size])
            out += var(i if i < binders else slots[i - binders])
            off += size
        return node(tag, out)
    if tag == 4: return FALSE
    if tag == 5:
        m = 5 + struct.unpack(">I", p[1:5])[0]
        return imp(instantiate_naively(p[:m], slots, binders), instantiate_naively(p[m:], slots, binders))
    if tag == 6: return all_(instantiate_naively(p, slots, binders + 1))
    raise ValueError("formula")


def judgment(depth, context, conclusion):
    return u32(depth) + u32(len(context)) + b"".join(context) + conclusion


def step(rule, conclusion, args=b"", depth=0, context=()):
    return node(rule, judgment(depth, context, conclusion) + args)


def proof(claim, steps):
    p = claim + u32(len(steps)) + b"".join(steps)
    return b"WRPF\0\x01\x01" + u32(len(p)) + p


def manifest_bytes(axioms=None):
    # Term tags, formula tags, logical/equality rules, exact axioms, schemas.
    if axioms is None:
        axioms = list(zip(range(15, 22), AXIOMS))
    p = b"\x00\x01\x01\x01\x05" + bytes(range(2, 7)) + bytes([14]) + bytes(range(1, 15))
    p += bytes([len(axioms)])
    for tag, formula in axioms: p += bytes([tag]) + formula
    p += b"\x02\x16\x17"
    return b"WRFM\0\x01\x01" + u32(len(p)) + p


def identity(domain, content): return hashlib.sha256(domain + b"\0" + content).hexdigest()


# These literals are the independently reviewed worked examples published by
# the contract. They make the vectors disagree with a copied constructor bug.
FOUNDATION_ROOT = "522b9bd8f0461e1db27dfa301c299628676893e67afe9615b38275ceb16cd17e"
FIXED_ACCEPT_IDS = {
    "extensionality": ("471eb554678a7beefefc316e0f87f0b81dd30e887033fd0ddbc76a9247307ecc", "a71d626e6a092272d2258296b561a5fd69baa0de7813910d2dd9a3c7fd9a7f5a"),
    "empty-set": ("bac4fc5e027099568f1c51d8893921bb3566682836bdf96a1a041e4f0695ec2b", "96f6849111ff7dc7aa0a0592dc6d94d279b4d5ff5e7840d85567df8bd307a828"),
    "pairing": ("6d067a4ab19c2e2e8e9bcfaf55aee88f6dcb852539a6ac791180198ab2220f9a", "7457f3d55621429a2a5823b94795cd0c8943f576c9dadda9f14e909c7918d8d2"),
    "union": ("8f02b7b168fe52dac9ad6dcaf38fa0b966b3be1dee63b2e96ad6bfc83bf779e1", "4435c56a5998926ca90d3de7c9fd46d17d59db118718133847f5d3c76e7ee395"),
    "power-set": ("d786f6337001881e673a710d26c4638ec010dca6708c04c3e126b02eb8fd67c8", "4ad2329407541487c07e015adbfce64ecbfedace4bde3f89b22f9d50b44da394"),
    "infinity": ("87989027544dbdd5dc0cf5fb0c8ba4967d8f1db2af5a097302dc26a11e3613c0", "2c7f7d9d6e8360911a9830d8262bc9754103d7565d91513971946486cca071ef"),
    "foundation": ("0e92a084f19eede03907a51e319314251ce6779090c2b42e267be307e7295465", "c4fad9f15e49a670e38bea4d771386625b9c90634d56282ff24a8953907226f6"),
    "separation": ("31a12113c2b890abeb9e4eb60776f3674d71b3a84d1f3414f4795632fd94e89d", "1e1c86bcb597c15bed3cb745da5553714193a8e4f300eb8fdf93e4f5c13eaf0c"),
    "replacement": ("5d89d6300ebfa1a9b7e327a407dc559a59c3137f89b1f2b4b4194b21f59d3af0", "1165e4b5fe19c688fdb161bd7d2909fc4133973f642c76fc177f9d318e44b93d"),
    "separation-nested-binder": ("56d4d1f4fbb86aa809cb06541c095c77817484c154b84bcbc3cb2a040b8a39b4", "8508cdf5ecda460320698eaad7ff28f2f2f8392fe8756b90021ce5b4444362d1"),
    "replacement-parameter": ("2f646a2a2abe3bde578f2e943d510b7253e0a53fb22e09ada19c3f6b37cb4fc4", "8bca77ac1806826f64e4c54e9bed3571698edce7576e9a0d83ea6c5192cdbe72"),
    "replacement-nested-binder": ("798a7e0b76ad3dcb9ce59537bc71f61ee949b26d0d0a8d29fc779a8b7fd537c4", "5e745914530b6af003c21fe66010b259c6ca5aeef75714192649149b6e06bf55"),
}


def fixed_accept(name, data):
    claim, proof_id = FIXED_ACCEPT_IDS[name]
    claim_size = 5 + int.from_bytes(data[12:16], "big")
    assert identity(b"WRELA-CLAIM-ID-V1", data[11:11 + claim_size]) == claim, name
    assert identity(b"WRELA-PROOF-ID-V1", data) == proof_id, name
    return "ACCEPT claim={} proof={}".format(claim, proof_id)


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
assert identity(b"WRELA-FOUNDATION-ROOT-V1", manifest) == FOUNDATION_ROOT
rows.append(("accept", "canonical-foundation-manifest", str(out / "foundation.manifest"), "FOUNDATION root=" + FOUNDATION_ROOT))
for name, (mutate, axiom_count) in {
    "manifest-added-axiom": (manifest_bytes(list(zip(range(15, 22), AXIOMS)) + [(24, EXTENSIONALITY)]), 8),
    "manifest-removed-axiom": (manifest_bytes(list(zip(range(15, 21), AXIOMS[:-1]))), 6),
    "manifest-altered-axiom": (
        manifest_bytes(
            [(15, mutate_first_membership(EXTENSIONALITY))]
            + list(zip(range(16, 22), AXIOMS[1:]))
        ),
        7,
    ),
}.items():
    assert int.from_bytes(mutate[7:11], "big") == len(mutate) - 11
    assert mutate[36] == axiom_count and mutate[-3:] == b"\x02\x16\x17"
    assert identity(b"WRELA-FOUNDATION-ROOT-V1", mutate) != FOUNDATION_ROOT
    path = out / ("reject-" + name); path.write_bytes(mutate); rows.append(("reject", name, str(path), "REJECT"))

names = ["extensionality", "empty-set", "pairing", "union", "power-set", "infinity", "foundation"]
for tag, name, axiom in zip(range(15, 22), names, AXIOMS):
    path = out / ("accept-" + name + ".proof"); data = proof(axiom, [step(tag, axiom)]); path.write_bytes(data)
    rows.append(("accept", name, str(path), fixed_accept(name, data)))
    bad = mutate_first_membership(axiom)
    path = out / ("reject-" + name + "-structural-lookalike.proof"); path.write_bytes(proof(bad, [step(tag, bad)])); rows.append(("reject", name + "-structural-lookalike", str(path), "REJECT"))

sep_template = mem(0, 1)  # x in parameter
sep = separation(sep_template, 1)
data = proof(sep, [step(22, sep, u32(1) + sep_template)]); path = out / "accept-separation.proof"; path.write_bytes(data)
rows.append(("accept", "separation", str(path), fixed_accept("separation", data)))

repl_template = eq(0, 1)  # y = x
repl = replacement(repl_template, 0)
worked = pathlib.Path(__file__).parent.parent / "testdata/f0-03-replacement-z-equals-y.hex"
data = bytes.fromhex(worked.read_text())
assert data == proof(repl, [step(23, repl, u32(0) + repl_template)])
path = out / "accept-replacement.proof"; path.write_bytes(data)
rows.append(("accept", "replacement", str(path), fixed_accept("replacement", data)))

nested_sep_template = all_(eq(0, 1))
nested_sep = separation(nested_sep_template, 0)
data = proof(nested_sep, [step(22, nested_sep, u32(0) + nested_sep_template)]); path = out / "accept-separation-nested-binder.proof"; path.write_bytes(data)
rows.append(("accept", "separation-nested-binder", str(path), fixed_accept("separation-nested-binder", data)))
naive_nested_sep = separation(nested_sep_template, 0, instantiate_naively)
data = proof(naive_nested_sep, [step(22, naive_nested_sep, u32(0) + nested_sep_template)]); path = out / "reject-separation-naive-capture.proof"; path.write_bytes(data)
rows.append(("reject", "separation-naive-capture", str(path), "REJECT"))

parameter_repl_template = conj(eq(0, 1), mem(1, 2))
parameter_repl = replacement(parameter_repl_template, 1)
data = proof(parameter_repl, [step(23, parameter_repl, u32(1) + parameter_repl_template)]); path = out / "accept-replacement-parameter.proof"; path.write_bytes(data)
rows.append(("accept", "replacement-parameter", str(path), fixed_accept("replacement-parameter", data)))

nested_repl_template = all_(eq(0, 2))
nested_repl = replacement(nested_repl_template, 0)
data = proof(nested_repl, [step(23, nested_repl, u32(0) + nested_repl_template)]); path = out / "accept-replacement-nested-binder.proof"; path.write_bytes(data)
rows.append(("accept", "replacement-nested-binder", str(path), fixed_accept("replacement-nested-binder", data)))
naive_nested_repl = replacement(nested_repl_template, 0, instantiate_naively)
data = proof(naive_nested_repl, [step(23, naive_nested_repl, u32(0) + nested_repl_template)]); path = out / "reject-replacement-naive-capture.proof"; path.write_bytes(data)
rows.append(("reject", "replacement-naive-capture", str(path), "REJECT"))

old_z_equals_x = replacement(repl_template, 0, uniqueness=eq(0, 2))
data = proof(old_z_equals_x, [step(23, old_z_equals_x, u32(0) + repl_template)]); path = out / "reject-replacement-z-equals-x.proof"; path.write_bytes(data)
rows.append(("reject", "replacement-z-equals-x", str(path), "REJECT"))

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
