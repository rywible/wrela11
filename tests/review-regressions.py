#!/usr/bin/env python3
"""Black-box Regression Cases for the Checker Contract v1 review."""

import hashlib
import os
import pathlib
import re
import shutil
import struct
import subprocess
import sys
import threading
import time

MAX_JOURNAL = 16 << 20
GENESIS = "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"


def sha(data):
    return hashlib.sha256(data).digest()


def leaf(claim, proof, request):
    request_digest = sha(b"WRELA-CORPUS-REQUEST-V1\0" + request)
    record = b"WRELA-CORPUS-ADMISSION-V1\0" + claim + proof + request_digest
    return sha(b"\0" + record)


def append_frontier(count, frontier, carry):
    level = 0
    while count & (1 << level):
        carry = sha(b"\1" + frontier.pop(level) + carry)
        level += 1
    frontier[level] = carry
    return count + 1


def frontier_root(frontier):
    result = None
    for level in sorted(frontier):
        result = frontier[level] if result is None else sha(b"\1" + frontier[level] + result)
    return result if result is not None else sha(b"")


def state(count, frontier):
    root = frontier_root(frontier)
    payload = b"\1" + struct.pack(">Q", count) + root + bytes([len(frontier)])
    payload += b"".join(bytes([level]) + frontier[level] for level in sorted(frontier))
    return b"WRCS\0\1\1" + struct.pack(">I", len(payload)) + payload


def checkpoint(count, frontier):
    return f"sha256:{count}:{frontier_root(frontier).hex()}"


def journal(entries):
    out = b"WRAJ\0\1\1" + struct.pack(">Q", len(entries))
    for claim, proof, request in entries:
        out += claim + proof + struct.pack(">I", len(request)) + request
    return out


def run(args, timeout=8):
    return subprocess.run(args, capture_output=True, timeout=timeout)


def reject(args, case, timeout=8):
    result = run(args, timeout)
    if result.returncode == 0 or result.stdout != b"REJECT\n":
        raise AssertionError(f"{case}: expected canonical rejection, got {(result.returncode, result.stdout)!r}")
    return case


def accept(args, expected, case, timeout=12):
    result = run(args, timeout)
    if result.returncode != 0 or result.stdout != expected:
        raise AssertionError(f"{case}: expected {expected!r}, got {(result.returncode, result.stdout)!r}")
    return case


def forge_authority(build, checker, language, executed):
    warm = build / "warm-corpus" / "current" / language
    candidate = build / "f0-04-vectors" / "accept-changed-dependency-changes-claim-identity.candidate"
    claim = bytes.fromhex("90411cacd11db377f4632b0fdec5e999c0eff966e67a127ec7541eddecfd2be3")
    proof = bytes.fromhex("22" * 32)
    request = b"unproved-forged-request"
    item = leaf(claim, proof, request)
    frontier = {0: item}
    forged_journal = journal([(claim, proof, request)])
    forged_state = state(1, frontier)
    node = (warm / "nodes" / claim.hex()).read_bytes()
    candidate_bytes = candidate.read_bytes()
    payload = struct.pack(">I", len(forged_state)) + forged_state
    payload += struct.pack(">I", len(forged_journal)) + forged_journal
    payload += struct.pack(">I", 1) + claim + node + candidate_bytes
    wrpi = b"WRPI\0\1\1" + struct.pack(">I", len(payload)) + payload
    wrpi_path = build / f"forged-{language}.wrpi"
    wrpi_path.write_bytes(wrpi)
    executed.add(reject([checker, os.fspath(wrpi_path)], f"authority.direct-wrpi.{language}"))

    view = build / f"forged-warm-{language}"
    (view / "nodes").mkdir(parents=True)
    (view / "indexes").mkdir()
    (view / "nodes" / claim.hex()).write_bytes(node)
    (view / "journal").write_bytes(forged_journal)
    (view / "state").write_bytes(forged_state)
    cp = checkpoint(1, frontier)
    (view / "generation").write_text(f"1:{cp}\n")
    request_hash = sha(request).hex()
    index = f"0 15 {claim.hex()} {proof.hex()} {len(request)} {request_hash}\n"
    (view / "indexes" / claim.hex()).write_text(index)
    executed.add(reject(
        [checker, "--store-warm", os.fspath(view), os.fspath(candidate), "1", cp],
        f"authority.raw-warm-view.{language}",
    ))


def strict_ordinals(build, checker, language, executed):
    view = build / "warm-corpus" / "current" / language
    candidate = build / "f0-04-vectors" / "accept-changed-dependency-changes-claim-identity.candidate"
    generation = (view / "generation").read_text().strip()
    cp = generation.split(":", 1)[1]
    prior = generation.split(":", 1)[0]
    assert prior == "2"
    proposal = run([checker, "--store-propose", os.fspath(view), os.fspath(candidate), cp])
    if proposal.returncode != 0:
        raise AssertionError("valid proposal setup failed")
    next_cp = re.search(rb"checkpoint=(sha256:[^ ]+)", proposal.stdout).group(1).decode()
    for invalid in ("+2", "02", " 2", "2 "):
        executed.add(reject([checker, "--store-validate", os.fspath(view), invalid], f"ordinal.validate.{language}.{invalid!r}"))
        executed.add(reject([checker, "--store-warm", os.fspath(view), os.fspath(candidate), invalid, cp], f"ordinal.warm.{language}.{invalid!r}"))
        for operation in ("--store-replay", "--store-rebuild"):
            dest = build / f"ordinal-{language}-{operation[8:]}-{invalid.encode().hex()}"
            executed.add(reject([checker, operation, os.fspath(view), os.fspath(dest), invalid, cp], f"ordinal.{operation[8:]}.{language}.{invalid!r}"))
    for invalid in ("+3", "03", " 3", "3 "):
        dest = build / f"ordinal-{language}-prepare-{invalid.encode().hex()}"
        executed.add(reject([
            checker, "--store-prepare", os.fspath(view), os.fspath(candidate), cp,
            next_cp, os.fspath(dest), invalid,
        ], f"ordinal.prepare.{language}.{invalid!r}"))
    for invalid in ("+0", "00", " 0", "0 "):
        dest = build / f"ordinal-{language}-init-{invalid.encode().hex()}"
        executed.add(reject([checker, "--store-init", os.fspath(dest), invalid], f"ordinal.init.{language}.{invalid!r}"))


def success_grammar(build, checker, language, executed):
    view = build / f"grammar-init-{language}"
    executed.add(accept([checker, "--store-init", os.fspath(view), "0"], (GENESIS + "\n").encode(), f"response.store-init.{language}"))
    executed.add(accept([checker, "--store-validate", os.fspath(view), "0"], (GENESIS + "\n").encode(), f"response.store-validate.{language}"))
    source = build / "warm-corpus" / "current" / language
    generation = (source / "generation").read_text().strip()
    ordinal_text, cp = generation.split(":", 1)
    assert ordinal_text == "2"
    candidate = build / "f0-04-vectors" / "accept-changed-dependency-changes-claim-identity.candidate"
    request = candidate.read_bytes()
    state_bytes = (source / "state").read_bytes()
    count = struct.unpack(">Q", state_bytes[12:20])[0]
    frontier = {}
    offset = 53
    for _ in range(state_bytes[52]):
        frontier[state_bytes[offset]] = state_bytes[offset + 1:offset + 33]
        offset += 33
    claim = bytes.fromhex("20d7568179b98f146bbee4360ee4e2a20d16b7cc7daf718db8da8bb24de14c8a")
    proof = bytes.fromhex("d606d5aae0022402915f83bd83a42e0821ab12e0210a6f26e1d9f0e58fd94035")
    next_count = append_frontier(count, frontier, leaf(claim, proof, request))
    next_cp = checkpoint(next_count, frontier)
    next_state = state(next_count, frontier)
    proposal = f"PROPOSE claim={claim.hex()} proof={proof.hex()} checkpoint={next_cp} frontier={next_state.hex()}\n".encode()
    executed.add(accept([checker, "--store-propose", os.fspath(source), os.fspath(candidate), cp], proposal, f"response.store-propose.{language}"))
    prepared_view = build / f"grammar-prepare-{language}"
    prepared = f"PREPARED claim={claim.hex()} proof={proof.hex()} checkpoint={next_cp} frontier={next_state.hex()}\n".encode()
    executed.add(accept([
        checker, "--store-prepare", os.fspath(source), os.fspath(candidate), cp,
        next_cp, os.fspath(prepared_view), str(next_count),
    ], prepared, f"response.store-prepare.{language}"))
    warm = f"ACCEPT claim={claim.hex()} proof={proof.hex()} mode=warm dependency_reads=1 proof_replays=0 corpus_nodes_loaded=1\n".encode()
    executed.add(accept([
        checker, "--store-warm", os.fspath(source), os.fspath(candidate), "2", cp,
    ], warm, f"response.store-warm.{language}"))
    replay_view = build / f"grammar-replay-{language}"
    replay = f"REPLAYED admissions=2 identities=5 checkpoint={cp} mode=cold proof_replays=2 corpus_nodes_loaded=2\n".encode()
    executed.add(accept([
        checker, "--store-replay", os.fspath(source), os.fspath(replay_view), "2", cp,
    ], replay, f"response.store-replay.{language}", 20))
    rebuild_view = build / f"grammar-rebuild-{language}"
    rebuild = f"REBUILT checkpoint={cp} caches=discarded\n".encode()
    executed.add(accept([
        checker, "--store-rebuild", os.fspath(source), os.fspath(rebuild_view), "2", cp,
    ], rebuild, f"response.store-rebuild.{language}", 20))


def journal_boundaries(build, checker, language, executed):
    source = build / "persistent-corpus" / "current" / language
    for name, size in (("below", MAX_JOURNAL - 1), ("at", MAX_JOURNAL), ("above", MAX_JOURNAL + 1)):
        view = build / f"journal-{language}-{name}"
        shutil.copytree(source, view)
        request_size = size - 83
        content = b"WRAJ\0\1\1" + struct.pack(">Q", 1) + b"\0" * 64 + struct.pack(">I", request_size) + b"\0" * request_size
        assert len(content) == size
        (view / "journal").write_bytes(content)
        executed.add(reject([checker, "--store-validate", os.fspath(view), "1"], f"journal.size-{name}.{language}"))
    view = build / f"journal-{language}-count-remaining"
    shutil.copytree(source, view)
    (view / "journal").write_bytes(b"WRAJ\0\1\1" + struct.pack(">Q", 2))
    executed.add(reject([checker, "--store-validate", os.fspath(view), "1"], f"journal.count-vs-remaining.{language}"))


def changing_journal(build, checker, language, executed, grow, operation):
    source = build / "persistent-corpus" / "current" / language
    view = build / f"journal-{language}-{operation}-changing-{'grow' if grow else 'metadata'}"
    shutil.copytree(source, view)
    golden = (build / "golden.proof").read_bytes()
    claim = bytes.fromhex("8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c")
    proof = bytes.fromhex("52178d03bbfc257c65ad3ecd942200d3bdc99d3adfb43bb4a3387f1850453282")
    entry = (claim, proof, golden)
    count = 12000
    entries = [entry] * count
    data = journal(entries)
    (view / "journal").write_bytes(data)
    frontier = {}
    for _ in range(count):
        append_frontier(_, frontier, leaf(*entry))
    cp = checkpoint(count, frontier)
    (view / "state").write_bytes(state(count, frontier))
    (view / "generation").write_text(f"{count}:{cp}\n")
    stop = threading.Event()
    path = view / "journal"
    original_size = len(data)

    def mutate():
        tick = 0
        while not stop.is_set():
            if grow:
                with path.open("r+b", buffering=0) as stream:
                    stream.truncate(original_size + (tick & 1))
            else:
                now = time.time_ns() + tick
                os.utime(path, ns=(now, now))
            tick += 1

    thread = threading.Thread(target=mutate, daemon=True)
    thread.start()
    try:
        if operation == "validate":
            args = [checker, "--store-validate", os.fspath(view), str(count)]
        else:
            destination = build / f"journal-{language}-changing-replay-destination-{'grow' if grow else 'metadata'}"
            args = [checker, "--store-replay", os.fspath(view), os.fspath(destination), str(count), cp]
        executed.add(reject(args, f"journal.{operation}-changing-{'growth' if grow else 'metadata'}.{language}", 15))
    finally:
        stop.set()
        thread.join(2)


def state_boundaries(build, checker, language, executed):
    golden = build / "golden.proof"
    frontier = {level: sha(f"review-frontier-{level}".encode()) for level in range(63)}
    count = (1 << 63) - 1
    path = build / f"state-below-{language}"
    path.write_bytes(state(count, frontier))
    expected_prefix = b"PROPOSE claim=8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c proof=52178d03bbfc257c65ad3ecd942200d3bdc99d3adfb43bb4a3387f1850453282 checkpoint=sha256:9223372036854775808:"
    result = run([checker, "--propose", os.fspath(golden), os.fspath(path), checkpoint(count, frontier)])
    if result.returncode != 0 or not result.stdout.startswith(expected_prefix) or not result.stdout.endswith(b"\n"):
        raise AssertionError(f"state.frontier-below.{language}: {result.stdout!r}")
    executed.add(f"state.frontier-below.{language}")
    full = {level: sha(f"review-frontier-full-{level}".encode()) for level in range(64)}
    path = build / f"state-at-{language}"
    path.write_bytes(state((1 << 64) - 1, full))
    executed.add(reject([checker, "--propose", os.fspath(golden), os.fspath(path), checkpoint((1 << 64) - 1, full)], f"state.frontier-at-overflow.{language}"))


def legitimate_warm(build, executed):
    store = build / "warm-corpus"
    candidate = build / "f0-04-vectors" / "accept-changed-dependency-changes-claim-identity.candidate"
    result = run([os.fspath(pathlib.Path(__file__).parents[1] / "corpus-store"), "validate", os.fspath(store), os.fspath(candidate)])
    expected = b"ACCEPT claim=20d7568179b98f146bbee4360ee4e2a20d16b7cc7daf718db8da8bb24de14c8a proof=d606d5aae0022402915f83bd83a42e0821ab12e0210a6f26e1d9f0e58fd94035 mode=warm dependency_reads=1 proof_replays=0 corpus_nodes_loaded=1\n"
    if result.returncode != 0 or result.stdout != expected:
        raise AssertionError(f"authority.legitimate-warm: {result.stdout!r}")
    executed.add("authority.legitimate-warm")


def main():
    build = pathlib.Path(sys.argv[1])
    checkers = {"rust": sys.argv[2], "go": sys.argv[3]}
    executed = set()
    for language, checker in checkers.items():
        forge_authority(build, checker, language, executed)
        strict_ordinals(build, checker, language, executed)
        success_grammar(build, checker, language, executed)
        journal_boundaries(build, checker, language, executed)
        for operation in ("validate", "replay"):
            changing_journal(build, checker, language, executed, False, operation)
            changing_journal(build, checker, language, executed, True, operation)
        state_boundaries(build, checker, language, executed)
    legitimate_warm(build, executed)
    output = build / "review-executed-ids.txt"
    output.write_text("".join(case + "\n" for case in sorted(executed)))
    print(f"review regressions: executed={len(executed)} ids={output}")


if __name__ == "__main__":
    main()
