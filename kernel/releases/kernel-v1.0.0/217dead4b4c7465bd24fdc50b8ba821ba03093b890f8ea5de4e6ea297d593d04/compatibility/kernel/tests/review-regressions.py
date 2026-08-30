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
MAX_INPUT = 1 << 20
GENESIS = "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"


def sha(data):
    return hashlib.sha256(data).digest()


def binary_node(tag, payload):
    return bytes([tag]) + struct.pack(">I", len(payload)) + payload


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


def padded_valid_wrci(build, size, label):
    output = build / f"{label}-valid-wrci.corpus"
    source = (build / "f0-04-vectors" / "accept-reuse-accepted-claim.corpus").read_bytes()
    offset = 11
    available_count = struct.unpack(">I", source[offset:offset + 4])[0]
    offset += 4
    first_identity = None
    for _ in range(available_count):
        declared = source[offset:offset + 32]
        offset += 32
        if first_identity is None:
            first_identity = declared
        content_tag = source[offset]
        content_size = 5 + struct.unpack(">I", source[offset + 1:offset + 5])[0]
        offset += content_size
        if content_tag == 0x30:
            evidence_size = 5 + struct.unpack(">I", source[offset + 1:offset + 5])[0]
            offset += evidence_size
    certification_count = struct.unpack(">I", source[offset:offset + 4])[0]
    offset += 4 + certification_count * 64
    name_count_offset = offset
    name_count = struct.unpack(">I", source[offset:offset + 4])[0]
    offset += 4
    assert available_count > 0 and first_identity is not None and name_count == 0
    name_length = size - len(source) - 37
    assert name_length >= 0
    payload = source[11:name_count_offset] + struct.pack(">I", 1)
    payload += struct.pack(">I", name_length) + b"a" * name_length + b"\x01" + first_identity
    payload += source[offset:]
    request = b"WRCI\0\x01\x01" + struct.pack(">I", len(payload)) + payload
    assert len(request) == size
    output.write_bytes(request)
    return output


def repeated_reuse_candidate(build, reuse_count, assumption_count):
    source = (build / "f0-04-vectors" / "accept-reuse-accepted-claim.candidate").read_bytes()
    payload = source[5:]
    claim_length = 5 + struct.unpack(">I", payload[1:5])[0]
    step_offset = claim_length + 4
    step_length = 5 + struct.unpack(">I", payload[step_offset + 1:step_offset + 5])[0]
    claim_node = payload[:claim_length]
    reuse_step = payload[step_offset:step_offset + step_length]
    falsity = binary_node(0x04, b"")
    assumption_body = struct.pack(">II", 0, 1) + falsity + falsity + struct.pack(">I", 0)
    assumption_step = binary_node(0x01, assumption_body)
    proof_payload = claim_node + struct.pack(">I", reuse_count + assumption_count)
    proof_payload += assumption_step * assumption_count + reuse_step * reuse_count
    return binary_node(0x32, proof_payload)


def run(args, timeout=8):
    return subprocess.run(args, capture_output=True, timeout=timeout)


def reject(args, case, timeout=8):
    try:
        result = run(args, timeout)
    except subprocess.TimeoutExpired as error:
        raise AssertionError(f"{case}: checker did not reject within {timeout} seconds") from error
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
    zero_dest = build / f"ordinal-{language}-prepare-zero"
    executed.add(reject([
        checker, "--store-prepare", os.fspath(view), os.fspath(candidate), cp,
        next_cp, os.fspath(zero_dest), "0",
    ], f"ordinal.prepare.{language}.zero"))
    for invalid in ("+0", "00", " 0", "0 "):
        dest = build / f"ordinal-{language}-init-{invalid.encode().hex()}"
        executed.add(reject([checker, "--store-init", os.fspath(dest), invalid], f"ordinal.init.{language}.{invalid!r}"))


def complete_input_boundaries(build, checker, language, executed):
    view = build / "warm-corpus" / "current" / language
    checkpoint = (view / "generation").read_text().strip().split(":", 1)[1]
    exact = padded_valid_wrci(build, MAX_INPUT, "maximum")
    expected = (
        b"ACCEPT claim=90411cacd11db377f4632b0fdec5e999c0eff966e67a127ec7541eddecfd2be3 "
        b"proof=3117e12a22ed5a5c724ccfa01547de4c951b3e2a58bfc85dd3609dc904f87521\n"
    )
    executed.add(accept(
        [checker, os.fspath(exact)], expected,
        f"resource.complete-input-at-limit.{language}",
    ))
    request = padded_valid_wrci(build, MAX_INPUT + 1, "oversized")
    executed.add(reject([
        checker, "--store-propose", os.fspath(view), os.fspath(request), checkpoint,
    ], f"resource.store-propose-complete-input.{language}"))


def valid_oversized_corpus_boundaries(build, checker, language, executed):
    reuse_count, assumption_count = 14_326, 100
    request = repeated_reuse_candidate(build, reuse_count, assumption_count)
    assert len(request) == MAX_INPUT + 1
    assert reuse_count * 36 + assumption_count * 18 <= 524_288
    path = build / "valid-oversized-corpus.candidate"
    path.write_bytes(request)

    view = build / "persistent-corpus" / "current" / language
    checkpoint = (view / "generation").read_text().strip().split(":", 1)[1]
    executed.add(reject([
        checker, "--store-propose", os.fspath(view), os.fspath(path), checkpoint,
    ], f"resource.store-propose-valid-oversized-corpus.{language}", timeout=20))
    executed.add(reject([
        checker, "--store-warm", os.fspath(view), os.fspath(path), "1", checkpoint,
    ], f"resource.store-warm-valid-oversized-corpus.{language}", timeout=20))


def index_length_boundaries(build, checker, language, executed):
    source = build / "warm-corpus"
    store = build / f"index-length-overflow-{language}"
    shutil.copytree(source, store, symlinks=True)
    identity = "90411cacd11db377f4632b0fdec5e999c0eff966e67a127ec7541eddecfd2be3"
    index = store / "current" / language / "indexes" / identity
    lines = index.read_text().splitlines()
    head = lines[0].split(" ")
    head[4] = str(sys.maxsize)
    lines[0] = " ".join(head)
    index.write_text("\n".join(lines) + "\n")
    view = store / "current" / language
    checkpoint = (view / "generation").read_text().strip().split(":", 1)[1]
    candidate = build / "f0-04-vectors" / "accept-changed-dependency-changes-claim-identity.candidate"
    executed.add(reject([
        checker, "--store-warm", os.fspath(view), os.fspath(candidate), "2", checkpoint,
    ], f"resource.index-request-length.{language}"))


def index_grammar_boundaries(build, checker, language, executed):
    source = build / "warm-corpus"
    identity = "90411cacd11db377f4632b0fdec5e999c0eff966e67a127ec7541eddecfd2be3"
    candidate = build / "f0-04-vectors" / "accept-changed-dependency-changes-claim-identity.candidate"

    def mutate_head(text, field, value):
        lines = text.splitlines()
        head = lines[0].split(" ")
        head[field] = value(head[field])
        lines[0] = " ".join(head)
        return "\n".join(lines) + "\n"

    mutations = (
        ("extra-line", lambda text: text + "\n"),
        ("missing-final-lf", lambda text: text.rstrip("\n")),
        ("signed-offset", lambda text: mutate_head(text, 1, lambda value: "+" + value)),
        ("uppercase-identity", lambda text: mutate_head(text, 2, str.upper)),
        ("wrong-leaf-index", lambda text: mutate_head(text, 0, lambda value: str(int(value) - 1))),
    )
    for label, mutate in mutations:
        store = build / f"index-grammar-{label}-{language}"
        shutil.copytree(source, store, symlinks=True)
        view = store / "current" / language
        index = view / "indexes" / identity
        index.write_text(mutate(index.read_text()))
        checkpoint = (view / "generation").read_text().strip().split(":", 1)[1]
        executed.add(reject([
            checker, "--store-warm", os.fspath(view), os.fspath(candidate), "2", checkpoint,
        ], f"canonical.index-{label}.{language}"))


def special_file_boundaries(build, checker, language, executed):
    source = build / "warm-corpus"
    identity = "90411cacd11db377f4632b0fdec5e999c0eff966e67a127ec7541eddecfd2be3"
    candidate = build / "f0-04-vectors" / "accept-changed-dependency-changes-claim-identity.candidate"
    for label, relative in (
        ("state", pathlib.Path("state")),
        ("generation", pathlib.Path("generation")),
        ("index", pathlib.Path("indexes") / identity),
        ("journal", pathlib.Path("journal")),
        ("node", pathlib.Path("nodes") / identity),
    ):
        store = build / f"special-file-{label}-{language}"
        shutil.copytree(source, store, symlinks=True)
        view = store / "current" / language
        checkpoint = (view / "generation").read_text().strip().split(":", 1)[1]
        target = view / relative
        target.unlink()
        os.mkfifo(target)
        executed.add(reject([
            checker, "--store-warm", os.fspath(view), os.fspath(candidate), "2", checkpoint,
        ], f"resource.special-file-{label}.{language}", timeout=2))


def missing_journal_claim_node(build, checker, language, executed):
    source = build / "persistent-corpus"
    store = build / f"missing-journal-claim-node-{language}"
    shutil.copytree(source, store, symlinks=True)
    view = store / "current" / language
    admitted_claim = "8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c"
    (view / "nodes" / admitted_claim).unlink()
    checkpoint = (view / "generation").read_text().strip().split(":", 1)[1]
    candidate = build / "f0-04-vectors" / "accept-reuse-accepted-claim.candidate"
    executed.add(reject([
        checker, "--store-warm", os.fspath(view), os.fspath(candidate), "1", checkpoint,
    ], f"prior-state.missing-journal-claim-node.{language}"))


def dependency_address_race(build, checker, language, executed):
    source = build / "persistent-corpus" / "current" / language
    view = build / f"dependency-address-race-{language}"
    shutil.copytree(source, view)
    dependency = bytes.fromhex("fed40025d74a3174b4d1a13a70c7a75b6f67e75264e24e441c8c855a3eff31e1")
    falsity = binary_node(0x04, b"")
    corrupt_dependency = binary_node(0x30, struct.pack(">I", 0) + falsity)
    claim = binary_node(0x30, struct.pack(">I", 1) + b"\x01" + dependency + falsity)
    body = struct.pack(">II", 0, 0) + falsity + dependency
    candidate = binary_node(0x32, claim + struct.pack(">I", 1) + binary_node(0x18, body))
    checkpoint = (view / "generation").read_text().strip().split(":", 1)[1]
    fifo = build / f"dependency-address-race-{language}.fifo"
    os.mkfifo(fifo)
    process = subprocess.Popen(
        [checker, "--store-propose", os.fspath(view), os.fspath(fifo), checkpoint],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    descriptor = None
    try:
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            try:
                descriptor = os.open(fifo, os.O_WRONLY | os.O_NONBLOCK)
                break
            except OSError:
                if process.poll() is not None:
                    break
                time.sleep(0.005)
        if descriptor is None:
            raise AssertionError(f"prior-state.dependency-address-race.{language}: candidate reader did not open")
        (view / "nodes" / dependency.hex()).write_bytes(corrupt_dependency)
        os.write(descriptor, candidate)
        os.close(descriptor)
        descriptor = None
        stdout, _ = process.communicate(timeout=5)
    finally:
        if descriptor is not None:
            os.close(descriptor)
        if process.poll() is None:
            process.kill()
            process.wait()
    case = f"prior-state.dependency-address-race.{language}"
    if process.returncode == 0 or stdout != b"REJECT\n":
        raise AssertionError(f"{case}: expected canonical rejection, got {(process.returncode, stdout)!r}")
    executed.add(case)


def special_directory_boundaries(build, checker, language, executed):
    source = build / "warm-corpus"
    candidate = build / "f0-04-vectors" / "accept-changed-dependency-changes-claim-identity.candidate"
    for label in ("indexes", "nodes"):
        store = build / f"special-directory-{label}-{language}"
        shutil.copytree(source, store, symlinks=True)
        view = store / "current" / language
        checkpoint = (view / "generation").read_text().strip().split(":", 1)[1]
        target = view / label
        external = store / f"external-{label}-{language}"
        shutil.copytree(target, external)
        shutil.rmtree(target)
        target.symlink_to(external, target_is_directory=True)
        executed.add(reject([
            checker, "--store-warm", os.fspath(view), os.fspath(candidate), "2", checkpoint,
        ], f"authority.symlinked-{label}-directory.{language}"))


def generation_name_binding(build, checker, language, executed):
    source = build / "warm-corpus"
    store = build / f"generation-name-binding-{language}"
    shutil.copytree(source, store, symlinks=True)
    current = store / "current"
    prior_name = os.readlink(current)
    forged_name = "generation-00000000000000000003-" + "0" * 64
    (store / prior_name).rename(store / forged_name)
    current.unlink()
    current.symlink_to(forged_name, target_is_directory=True)
    view = current / language
    checkpoint = (view / "generation").read_text().strip().split(":", 1)[1]
    candidate = build / "f0-04-vectors" / "accept-changed-dependency-changes-claim-identity.candidate"
    executed.add(reject([
        checker, "--store-warm", os.fspath(view), os.fspath(candidate), "2", checkpoint,
    ], f"authority.generation-name-binding.{language}"))

    suffix_store = build / f"generation-name-suffix-{language}"
    shutil.copytree(source, suffix_store, symlinks=True)
    suffix_current = suffix_store / "current"
    canonical_name = os.readlink(suffix_current)
    suffixed_name = canonical_name + "-0123456789abcdef"
    (suffix_store / canonical_name).rename(suffix_store / suffixed_name)
    suffix_current.unlink()
    suffix_current.symlink_to(suffixed_name, target_is_directory=True)
    suffix_view = suffix_current / language
    expected = (
        b"ACCEPT claim=20d7568179b98f146bbee4360ee4e2a20d16b7cc7daf718db8da8bb24de14c8a "
        b"proof=d606d5aae0022402915f83bd83a42e0821ab12e0210a6f26e1d9f0e58fd94035 "
        b"mode=warm dependency_reads=1 proof_replays=0 corpus_nodes_loaded=1\n"
    )
    executed.add(accept([
        checker, "--store-warm", os.fspath(suffix_view), os.fspath(candidate), "2", checkpoint,
    ], expected, f"authority.generation-name-suffix.{language}"))


def prepare_special_file_boundaries(build, checker, language, executed):
    source = build / "warm-corpus"
    store = build / f"prepare-special-file-{language}"
    shutil.copytree(source, store, symlinks=True)
    view = store / "current" / language
    target = view / "cache" / "root"
    target.unlink()
    os.mkfifo(target)
    checkpoint = (view / "generation").read_text().strip().split(":", 1)[1]
    candidate = build / "f0-04-vectors" / "accept-changed-dependency-changes-claim-identity.candidate"
    proposal = run([checker, "--store-propose", os.fspath(view), os.fspath(candidate), checkpoint])
    if proposal.returncode != 0:
        raise AssertionError(f"resource.prepare-special-file-setup.{language}: valid proposal setup failed")
    next_checkpoint = re.search(rb"checkpoint=(sha256:[^ ]+)", proposal.stdout).group(1).decode()
    destination = build / f"prepare-special-file-destination-{language}"
    prepared = proposal.stdout.replace(b"PROPOSE ", b"PREPARED ", 1)
    executed.add(accept([
        checker, "--store-prepare", os.fspath(view), os.fspath(candidate), checkpoint,
        next_checkpoint, os.fspath(destination), "3",
    ], prepared, f"resource.prepare-special-file.{language}", timeout=2))
    executed.add(accept(
        [checker, "--store-validate", os.fspath(destination), "3"],
        (next_checkpoint + "\n").encode(),
        f"resource.prepare-special-file-result.{language}",
    ))


def canonical_store_filenames(build, checker, language, executed):
    source = build / "warm-corpus"
    store = build / f"store-filename-alias-{language}"
    shutil.copytree(source, store, symlinks=True)
    view = store / "current" / language
    identity = "90411cacd11db377f4632b0fdec5e999c0eff966e67a127ec7541eddecfd2be3"
    canonical = view / "nodes" / identity
    alias = view / "nodes" / identity.upper()
    if alias.exists():
        return
    shutil.copy2(canonical, alias)
    executed.add(reject(
        [checker, "--store-validate", os.fspath(view), "2"],
        f"canonical.store-node-filename.{language}",
    ))


def utf8_store_filename(build, checker, language, executed):
    source = build / "persistent-corpus" / "current" / language
    view = build / f"utf8-store-filename-{language}"
    shutil.copytree(source, view)
    name = "a😀" + "b" * 59
    assert len(name.encode()) == 64
    node = next((view / "nodes").iterdir())
    shutil.copy2(node, view / "nodes" / name)
    executed.add(reject(
        [checker, "--store-validate", os.fspath(view), "1"],
        f"canonical.utf8-store-node-filename.{language}",
    ))


def repeated_admission(build, checker, language, executed):
    view = build / "warm-corpus" / "current" / language
    checkpoint = (view / "generation").read_text().strip().split(":", 1)[1]
    candidate = build / "f0-04-vectors" / "accept-reuse-accepted-claim.candidate"
    proposal = run([checker, "--store-propose", os.fspath(view), os.fspath(candidate), checkpoint])
    if proposal.returncode != 0:
        raise AssertionError(f"persistence.repeated-admission-setup.{language}: valid proposal setup failed")
    next_checkpoint = re.search(rb"checkpoint=(sha256:[^ ]+)", proposal.stdout).group(1).decode()
    destination = build / f"repeated-admission-{language}"
    prepared = proposal.stdout.replace(b"PROPOSE ", b"PREPARED ", 1)
    executed.add(accept([
        checker, "--store-prepare", os.fspath(view), os.fspath(candidate), checkpoint,
        next_checkpoint, os.fspath(destination), "3",
    ], prepared, f"persistence.repeated-admission.{language}"))
    executed.add(accept(
        [checker, "--store-validate", os.fspath(destination), "3"],
        (next_checkpoint + "\n").encode(),
        f"persistence.repeated-admission-result.{language}",
    ))
    replay = build / f"repeated-admission-replay-{language}"
    replayed = (
        f"REPLAYED admissions=3 identities=5 checkpoint={next_checkpoint} "
        "mode=cold proof_replays=3 corpus_nodes_loaded=3\n"
    ).encode()
    executed.add(accept([
        checker, "--store-replay", os.fspath(destination), os.fspath(replay), "3", next_checkpoint,
    ], replayed, f"persistence.repeated-admission-replay.{language}"))
    executed.add(accept(
        [checker, "--store-validate", os.fspath(replay), "3"],
        (next_checkpoint + "\n").encode(),
        f"persistence.repeated-admission-replay-result.{language}",
    ))


def journal_request_boundaries(build, checker, language, executed):
    view = build / f"oversized-journal-request-{language}"
    (view / "nodes").mkdir(parents=True)
    (view / "proofs").mkdir()
    claim_node = binary_node(0x30, struct.pack(">I", 0) + binary_node(0x04, b""))
    request_size = MAX_INPUT + 1
    request = binary_node(0x32, claim_node + b"\0" * (request_size - 5 - len(claim_node)))
    assert len(request) == request_size
    claim = sha(b"WRELA-CLAIM-ID-V1\0" + claim_node)
    proof = sha(b"WRELA-PROOF-ID-V1\0" + request)
    (view / "nodes" / claim.hex()).write_bytes(claim_node)
    (view / "proofs" / proof.hex()).write_bytes(request)
    frontier = {0: leaf(claim, proof, request)}
    cp = checkpoint(1, frontier)
    (view / "journal").write_bytes(journal([(claim, proof, request)]))
    (view / "state").write_bytes(state(1, frontier))
    (view / "generation").write_text(f"1:{cp}\n")
    executed.add(reject(
        [checker, "--store-validate", os.fspath(view), "1"],
        f"resource.journal-entry-request-size.{language}",
    ))


def large_repeated_replay(build, checker, language, executed):
    source = build / "persistent-corpus" / "current" / language
    view = build / f"large-repeated-replay-source-{language}"
    (view / "nodes").parent.mkdir(parents=True)
    shutil.copytree(source / "nodes", view / "nodes")
    shutil.copytree(source / "proofs", view / "proofs")
    request = (build / "golden.proof").read_bytes()
    claim = bytes.fromhex("8113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c")
    proof = bytes.fromhex("52178d03bbfc257c65ad3ecd942200d3bdc99d3adfb43bb4a3387f1850453282")
    count = 2_000
    entry = claim + proof + struct.pack(">I", len(request)) + request
    (view / "journal").write_bytes(b"WRAJ\0\1\1" + struct.pack(">Q", count) + entry * count)
    frontier = {}
    digest = leaf(claim, proof, request)
    for ordinal in range(count):
        append_frontier(ordinal, frontier, digest)
    cp = checkpoint(count, frontier)
    (view / "state").write_bytes(state(count, frontier))
    (view / "generation").write_text(f"{count}:{cp}\n")
    published = build / f"large-repeated-replay-result-{language}"
    generation = published / f"generation-{count:020}-{frontier_root(frontier).hex()}"
    generation.mkdir(parents=True)
    (published / "current").symlink_to(generation.name, target_is_directory=True)
    destination = generation / language
    expected = (
        f"REPLAYED admissions={count} identities=3 checkpoint={cp} "
        f"mode=cold proof_replays={count} corpus_nodes_loaded={count}\n"
    ).encode()
    executed.add(accept([
        checker, "--store-replay", os.fspath(view), os.fspath(destination), str(count), cp,
    ], expected, f"resource.large-repeated-replay.{language}", timeout=12))
    executed.add(accept(
        [checker, "--store-validate", os.fspath(destination), str(count)],
        (cp + "\n").encode(),
        f"resource.large-repeated-replay-result.{language}",
    ))
    candidate = build / "f0-04-vectors" / "accept-reuse-accepted-claim.candidate"
    warm = (
        b"ACCEPT claim=90411cacd11db377f4632b0fdec5e999c0eff966e67a127ec7541eddecfd2be3 "
        b"proof=3117e12a22ed5a5c724ccfa01547de4c951b3e2a58bfc85dd3609dc904f87521 "
        b"mode=warm dependency_reads=1 proof_replays=0 corpus_nodes_loaded=1\n"
    )
    executed.add(accept([
        checker, "--store-warm", os.fspath(destination), os.fspath(candidate), str(count), cp,
    ], warm, f"resource.large-repeated-warm.{language}"))


def large_unique_replay(build, checker, language, executed):
    view = build / f"large-unique-replay-source-{language}"
    (view / "nodes").mkdir(parents=True)
    (view / "proofs").mkdir()
    variable = binary_node(1, struct.pack(">I", 0))
    equality = binary_node(3, variable + variable)
    claim_node = binary_node(6, equality)

    def judgment(depth, conclusion):
        return struct.pack(">II", depth, 0) + conclusion

    def step(rule, depth, conclusion, arguments=b""):
        return binary_node(rule, judgment(depth, conclusion) + arguments)

    def request(depth):
        steps = (
            step(11, depth, equality, variable),
            step(11, 1, equality, variable),
            step(9, 0, claim_node, struct.pack(">I", 1)),
        )
        payload = claim_node + struct.pack(">I", len(steps)) + b"".join(steps)
        return b"WRPF\0\1\1" + struct.pack(">I", len(payload)) + payload

    claim = sha(b"WRELA-CLAIM-ID-V1\0" + claim_node)
    reusable = binary_node(0x30, struct.pack(">I", 0) + claim_node)
    reusable_id = sha(b"WRELA-CLAIM-ID-V1\0" + reusable)
    (view / "nodes" / claim.hex()).write_bytes(claim_node)
    (view / "nodes" / reusable_id.hex()).write_bytes(reusable)
    count = 2_000
    records = bytearray()
    frontier = {}
    for ordinal in range(count):
        proof_bytes = request(ordinal + 1)
        proof = sha(b"WRELA-PROOF-ID-V1\0" + proof_bytes)
        (view / "proofs" / proof.hex()).write_bytes(proof_bytes)
        records += claim + proof + struct.pack(">I", len(proof_bytes)) + proof_bytes
        append_frontier(ordinal, frontier, leaf(claim, proof, proof_bytes))
    cp = checkpoint(count, frontier)
    (view / "journal").write_bytes(b"WRAJ\0\1\1" + struct.pack(">Q", count) + records)
    (view / "state").write_bytes(state(count, frontier))
    (view / "generation").write_text(f"{count}:{cp}\n")
    published = build / f"large-unique-replay-result-{language}"
    generation = published / f"generation-{count:020}-{frontier_root(frontier).hex()}"
    generation.mkdir(parents=True)
    (published / "current").symlink_to(generation.name, target_is_directory=True)
    destination = generation / language
    expected = (
        f"REPLAYED admissions={count} identities={count + 2} checkpoint={cp} "
        f"mode=cold proof_replays={count} corpus_nodes_loaded={count}\n"
    ).encode()
    executed.add(accept([
        checker, "--store-replay", os.fspath(view), os.fspath(destination), str(count), cp,
    ], expected, f"resource.large-unique-replay.{language}", timeout=12))
    executed.add(accept(
        [checker, "--store-validate", os.fspath(destination), str(count)],
        (cp + "\n").encode(),
        f"resource.large-unique-replay-result.{language}",
        timeout=12,
    ))
    candidate = build / "f0-04-vectors" / "accept-reuse-accepted-claim.candidate"
    warm = (
        b"ACCEPT claim=90411cacd11db377f4632b0fdec5e999c0eff966e67a127ec7541eddecfd2be3 "
        b"proof=3117e12a22ed5a5c724ccfa01547de4c951b3e2a58bfc85dd3609dc904f87521 "
        b"mode=warm dependency_reads=1 proof_replays=0 corpus_nodes_loaded=1\n"
    )
    executed.add(accept([
        checker, "--store-warm", os.fspath(destination), os.fspath(candidate), str(count), cp,
    ], warm, f"resource.large-unique-warm.{language}"))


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


def valid_journal_at_limit(build, checker, language, executed):
    view = build / f"valid-journal-at-limit-{language}"
    (view / "nodes").mkdir(parents=True)
    (view / "proofs").mkdir()
    golden = (build / "golden.proof").read_bytes()
    golden_claim_length = 5 + struct.unpack(">I", golden[12:16])[0]
    golden_claim_node = golden[11:11 + golden_claim_length]
    golden_claim = sha(b"WRELA-CLAIM-ID-V1\0" + golden_claim_node)
    golden_proof = sha(b"WRELA-PROOF-ID-V1\0" + golden)
    reusable_node = binary_node(0x30, struct.pack(">I", 0) + golden_claim_node)
    reusable = sha(b"WRELA-CLAIM-ID-V1\0" + reusable_node)

    request_a = repeated_reuse_candidate(build, 14_360, 5)
    request_b = repeated_reuse_candidate(build, 14_343, 51)
    assert len(request_a) == 1_048_494 and len(request_b) == 1_048_495
    claim_length = 5 + struct.unpack(">I", request_a[6:10])[0]
    claim_node = request_a[5:5 + claim_length]
    assert request_b[5:5 + claim_length] == claim_node
    assert reusable in claim_node
    claim = sha(b"WRELA-CLAIM-ID-V1\0" + claim_node)
    proof_a = sha(b"WRELA-PROOF-ID-V1\0" + request_a)
    proof_b = sha(b"WRELA-PROOF-ID-V1\0" + request_b)

    (view / "nodes" / golden_claim.hex()).write_bytes(golden_claim_node)
    (view / "nodes" / reusable.hex()).write_bytes(reusable_node)
    (view / "nodes" / claim.hex()).write_bytes(claim_node)
    (view / "proofs" / golden_proof.hex()).write_bytes(golden)
    (view / "proofs" / proof_a.hex()).write_bytes(request_a)
    (view / "proofs" / proof_b.hex()).write_bytes(request_b)
    entries = [(golden_claim, golden_proof, golden)]
    entries += [(claim, proof_a, request_a), (claim, proof_b, request_b)] * 8
    journal_bytes = journal(entries)
    assert len(entries) == 17 and len(journal_bytes) == MAX_JOURNAL
    (view / "journal").write_bytes(journal_bytes)
    frontier = {}
    for ordinal, entry in enumerate(entries):
        append_frontier(ordinal, frontier, leaf(*entry))
    cp = checkpoint(len(entries), frontier)
    (view / "state").write_bytes(state(len(entries), frontier))
    (view / "generation").write_text(f"{len(entries)}:{cp}\n")
    executed.add(accept(
        [checker, "--store-validate", os.fspath(view), str(len(entries))],
        (cp + "\n").encode(),
        f"journal.valid-at-limit.{language}",
        timeout=20,
    ))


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
        complete_input_boundaries(build, checker, language, executed)
        valid_oversized_corpus_boundaries(build, checker, language, executed)
        index_length_boundaries(build, checker, language, executed)
        index_grammar_boundaries(build, checker, language, executed)
        special_file_boundaries(build, checker, language, executed)
        missing_journal_claim_node(build, checker, language, executed)
        dependency_address_race(build, checker, language, executed)
        special_directory_boundaries(build, checker, language, executed)
        generation_name_binding(build, checker, language, executed)
        prepare_special_file_boundaries(build, checker, language, executed)
        canonical_store_filenames(build, checker, language, executed)
        utf8_store_filename(build, checker, language, executed)
        repeated_admission(build, checker, language, executed)
        journal_request_boundaries(build, checker, language, executed)
        large_repeated_replay(build, checker, language, executed)
        large_unique_replay(build, checker, language, executed)
        success_grammar(build, checker, language, executed)
        journal_boundaries(build, checker, language, executed)
        valid_journal_at_limit(build, checker, language, executed)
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
