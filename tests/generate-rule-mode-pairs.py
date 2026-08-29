#!/usr/bin/env python3
"""Re-encode object-free rule vectors as WRCI without changing their Proof Tapes."""

import hashlib
import pathlib
import struct
import sys


RULE_LABELS = {
    "assumption", "weakening", "contraction", "exchange", "falsity-elimination",
    "implication-introduction", "implication-elimination", "classical",
    "universal-introduction", "universal-elimination", "equality-reflexivity",
    "equality-symmetry", "equality-transitivity", "equality-substitution",
}


def u32(value):
    return struct.pack(">I", value)


def node(tag, payload=b""):
    return bytes([tag]) + u32(len(payload)) + payload


def identity(domain, content):
    return hashlib.sha256(domain + b"\0" + content).hexdigest()


def paired_label(label):
    return label in RULE_LABELS or label.startswith("mutation-control-") or label in {
        "assumption-bad-conclusion", "weakening-invalid-context",
        "contraction-invalid-context", "exchange-invalid-context",
        "falsity-elimination-bad-premise", "implication-introduction-bad-context",
        "implication-elimination-bad-conclusion", "classical-bad-premise",
        "universal-introduction-invalid-lifted-context",
        "universal-elimination-bad-conclusion", "equality-reflexivity-bad-conclusion",
        "equality-symmetry-bad-conclusion", "equality-transitivity-bad-premises",
        "equality-substitution-capture", "primitive-rule-trailing-argument",
    }


def corpus_form(bare):
    if bare[:7] != b"WRPF\0\x01\x01" or int.from_bytes(bare[7:11], "big") != len(bare) - 11:
        raise ValueError("noncanonical bare envelope")
    payload = bare[11:]
    claim_size = 5 + int.from_bytes(payload[1:5], "big")
    formula = payload[:claim_size]
    claim_node = node(0x30, u32(0) + formula)
    candidate = node(0x32, claim_node + payload[claim_size:])
    wrci_payload = u32(0) + u32(0) + u32(0) + candidate
    return b"WRCI\0\x01\x01" + u32(len(wrci_payload)) + wrci_payload, claim_node, candidate


def main():
    source = pathlib.Path(sys.argv[1])
    destination = pathlib.Path(sys.argv[2])
    destination.mkdir(parents=True, exist_ok=True)
    rows = []
    for line in (source / "manifest.tsv").read_text().splitlines():
        disposition, label, vector, _ = line.split("\t")
        if not paired_label(label):
            continue
        request, claim_node, candidate = corpus_form(pathlib.Path(vector).read_bytes())
        path = destination / f"{disposition}-{label}.corpus"
        path.write_bytes(request)
        expected = "REJECT"
        if disposition == "accept":
            expected = "ACCEPT claim={} proof={}".format(
                identity(b"WRELA-CLAIM-ID-V1", claim_node),
                identity(b"WRELA-PROOF-ID-V1", candidate),
            )
        rows.append((disposition, label, str(path), expected))
    if len(rows) != 43:
        raise SystemExit(f"expected 43 paired rule vectors, found {len(rows)}")
    with (destination / "manifest.tsv").open("w") as output:
        for row in rows:
            output.write("\t".join(row) + "\n")


if __name__ == "__main__":
    main()
