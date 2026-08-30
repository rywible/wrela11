#!/usr/bin/env python3
"""Run one deterministic hostile byte corpus through both Checker processes."""

import hashlib
import os
import pathlib
import random
import resource
import shutil
import struct
import subprocess
import sys

SEED = 0xF007C0DE
CASE_COUNT = 160
MAX_JOURNAL_BYTES = 16 << 20


def limited_process():
    # These ceilings are test harness boundaries, tighter than the operating
    # environment and comfortably above either Checker's normal cold start.
    for limit, soft in (
        (resource.RLIMIT_AS, 256 << 20),
        (resource.RLIMIT_CPU, 2),
        (resource.RLIMIT_NOFILE, 32),
    ):
        try:
            _, hard = resource.getrlimit(limit)
            resource.setrlimit(limit, (min(soft, hard), hard))
        except (OSError, ValueError):
            pass


def envelope(marker, payload):
    return marker + b"\x00\x01\x01" + struct.pack(">I", len(payload)) + payload


def corpus():
    rng = random.Random(SEED)
    cases = []
    lengths = [0, 1, 4, 7, 10, 11, 12, 31, 63, 127, 255, 1024, 4096, 65536]
    for i in range(96):
        n = lengths[i % len(lengths)] if i < len(lengths) else rng.randrange(0, 8193)
        cases.append((f"random-{i:03d}", rng.randbytes(n)))

    golden = bytes.fromhex(pathlib.Path(__file__).parents[1].joinpath("testdata/golden.hex").read_text())
    for i in range(32):
        changed = bytearray(golden)
        at = rng.randrange(len(changed))
        changed[at] ^= 1 << rng.randrange(8)
        cases.append((f"golden-bit-{i:02d}", bytes(changed)))

    attacks = [
        ("proof-count-u32", envelope(b"WRPF", b"\x04\0\0\0\0" + b"\xff" * 4)),
        ("corpus-available-u32", envelope(b"WRCI", b"\xff" * 4)),
        ("corpus-certification-u32", envelope(b"WRCI", b"\0" * 4 + b"\xff" * 4)),
        ("corpus-name-u32", envelope(b"WRCI", b"\0" * 8 + b"\xff" * 4)),
        ("persisted-state-u32", envelope(b"WRPI", b"\xff" * 4)),
        ("proof-envelope-length-u32", b"WRPF\0\x01\x01" + b"\xff" * 4),
        ("corpus-envelope-length-u32", b"WRCI\0\x01\x01" + b"\xff" * 4),
        ("manifest-empty", envelope(b"WRFM", b"")),
        ("unknown-marker", envelope(b"WRZZ", b"")),
        ("unknown-version", b"WRPF\xff\xff\x01\0\0\0\0"),
        ("unknown-envelope-tag", b"WRPF\0\x01\xff\0\0\0\0"),
        ("overlong-envelope", b"WRPF\0\x01\x01\xff\xff\xff\xff"),
        ("trailing-golden", golden + b"\0"),
        ("truncated-golden", golden[:-1]),
        ("empty-proof", envelope(b"WRPF", b"")),
        ("all-ff-64k", b"\xff" * 65536),
        ("all-zero-64k", b"\0" * 65536),
        ("names-no-search", envelope(b"WRCI", b"\0" * 8 + struct.pack(">I", 4096) + b"\0" * 4096)),
        ("nested-length-bomb", envelope(b"WRPF", b"\x06\xff\xff\xff\xff")),
        ("term-index-u32", envelope(b"WRPF", b"\x03\0\0\0\x12\x01\0\0\0\x04" + b"\xff" * 4)),
        ("step-node-length-u32", envelope(b"WRPF", b"\x04\0\0\0\0\0\0\0\x01\x01\xff\xff\xff\xff")),
        ("dependency-count-u32", envelope(b"WRCI", b"\0\0\0\x01" + b"\0" * 32 + b"\x30\0\0\0\x04" + b"\xff" * 4)),
        ("proof-count-no-allocation", envelope(b"WRPF", b"\x04\0\0\0\0\xff\xff\xff\xff")),
        ("wrpi-count-no-allocation", envelope(b"WRPI", b"\0" * 8 + b"\xff" * 4)),
        ("schema-parameter-bomb", envelope(b"WRPF", b"\x04\0\0\0\0\0\0\0\x01\x16\0\0\0\x11" + b"\0" * 13 + b"\xff" * 4)),
        ("checkpoint-as-input", b"sha256:0:" + b"0" * 64),
        ("unicode-name-prefix", envelope(b"WRCI", b"\0" * 8 + b"\0\0\0\x01\0\0\0\x01\xff")),
        ("many-node-prefixes", envelope(b"WRPF", b"\x04\0\0\0\0" * 4096)),
        ("deep-universal-prefix", envelope(b"WRPF", (b"\x06\0\0\0\x05" * 96) + b"\x04\0\0\0\0")),
        ("implication-prefix", envelope(b"WRPF", (b"\x05\0\0\0\x0a" * 64) + b"\x04\0\0\0\0")),
        ("object-reference-no-view", envelope(b"WRPF", b"\x03\0\0\0\x4a" + (b"\x07\0\0\0\x20" + b"\0" * 32) * 2)),
        ("future-rule", envelope(b"WRPF", b"\x04\0\0\0\0\0\0\0\x01\xff\0\0\0\x0d" + b"\0" * 8 + b"\x04\0\0\0\0")),
    ]
    cases.extend(attacks)
    assert len(cases) == CASE_COUNT
    return cases


def main():
    if len(sys.argv) != 4:
        raise SystemExit("usage: adversarial-checkers.py BUILD_DIR RUST_CHECKER GO_CHECKER")
    directory = pathlib.Path(sys.argv[1]) / "adversarial-v1"
    directory.mkdir(parents=True, exist_ok=True)
    cases = corpus()
    digest = hashlib.sha256()
    for name, data in cases:
        digest.update(struct.pack(">I", len(name)))
        digest.update(name.encode("ascii"))
        digest.update(struct.pack(">I", len(data)))
        digest.update(data)
        path = directory / name
        path.write_bytes(data)
        results = []
        for checker in sys.argv[2:]:
            try:
                result = subprocess.run(
                    [checker, os.fspath(path)], capture_output=True, timeout=3,
                    preexec_fn=limited_process,
                )
            except subprocess.TimeoutExpired as error:
                raise SystemExit(f"{checker} exceeded deterministic time bound for {name}") from error
            results.append((result.returncode, result.stdout))
        if results[0] != results[1]:
            raise SystemExit(f"checker divergence for adversarial case {name}: {results!r}")
        if results[0][0] == 0 or results[0][1] != b"REJECT\n":
            raise SystemExit(f"noncanonical rejection for adversarial case {name}: {results[0]!r}")
    (pathlib.Path(sys.argv[1]) / "adversarial-executed-ids.txt").write_text(
        "".join(f"adversarial:{name}\n" for name, _ in cases), encoding="utf-8"
    )
    source_store = pathlib.Path(sys.argv[1]) / "persistent-corpus" / "current"
    for language, checker in zip(("rust", "go"), sys.argv[2:]):
        for kind in ("stream", "oversized"):
            view = directory / f"store-{language}-{kind}"
            shutil.copytree(source_store / language, view)
            journal = view / "journal"
            journal.unlink()
            if kind == "stream":
                os.mkfifo(journal)
            else:
                with journal.open("wb") as output:
                    output.truncate(MAX_JOURNAL_BYTES + 1)
            try:
                result = subprocess.run(
                    [checker, "--store-validate", os.fspath(view), "1"],
                    capture_output=True, timeout=3, preexec_fn=limited_process,
                )
            except subprocess.TimeoutExpired as error:
                raise SystemExit(f"{checker} did not bound the {kind} Acceptance Journal") from error
            if result.returncode == 0 or result.stdout != b"REJECT\n":
                raise SystemExit(f"{checker} did not reject the {kind} Acceptance Journal canonically")
    print(f"adversarial: seed={SEED:08x} cases={len(cases)} corpus-sha256={digest.hexdigest()}")


if __name__ == "__main__":
    main()
