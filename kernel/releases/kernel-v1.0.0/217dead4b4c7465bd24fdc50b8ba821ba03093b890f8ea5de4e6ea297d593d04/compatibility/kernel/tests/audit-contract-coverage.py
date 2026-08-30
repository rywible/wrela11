#!/usr/bin/env python3
"""Execute mapped conformance vectors and reject stale coverage declarations."""

import pathlib
import subprocess
import sys

REQUIRED_CLASSES = {
    "accept-wrpf", "accept-wrfm", "accept-wrci", "reject-wrpi",
    "accept-terms-formulas", "accept-rules-01-14", "accept-rules-15-23",
    "accept-corpus-rules-01-14", "paired-rule-modes", "accept-rule-24", "accept-corpus-nodes", "reject-invocation",
    "accept-resource-boundaries", "reject-resource", "reject-canonical", "reject-scope", "reject-derivation",
    "reject-foundation", "reject-dependency", "reject-prior-state",
    "reject-process", "persistent-authority", "journal-boundaries",
    "state-boundaries", "canonical-ordinals", "success-responses",
    "seeded-adversarial",
}

def execute_manifests(build, checkers):
    executed = set()
    for family in ("f0-02", "f0-03", "f0-04", "rule-mode-pairs"):
        manifest = build / f"{family}-vectors" / "manifest.tsv"
        for line in manifest.read_text().splitlines():
            disposition, label, path, expected = line.split("\t")
            results = [subprocess.run([checker, path], capture_output=True) for checker in checkers]
            pairs = [(result.returncode, result.stdout) for result in results]
            if pairs[0] != pairs[1]:
                raise SystemExit(f"coverage execution diverged for {family}:{label}: {pairs!r}")
            wanted = (0, (expected + "\n").encode()) if disposition == "accept" else (1, b"REJECT\n")
            if pairs[0] != wanted:
                raise SystemExit(f"coverage execution failed for {family}:{label}: {pairs[0]!r}")
            executed.add(f"{family}:{label}")
    for ledger in ("review-executed-ids.txt", "adversarial-executed-ids.txt", "admission-executed-ids.txt"):
        executed.update((build / ledger).read_text().splitlines())
    return executed

def main():
    repo = pathlib.Path(__file__).parents[1]
    build = pathlib.Path(sys.argv[1])
    executed = execute_manifests(build, sys.argv[2:4])
    declared = {}
    for number, line in enumerate((repo / "testdata/checker-contract-v1-coverage.tsv").read_text().splitlines(), 1):
        if not line or line.startswith("#"):
            continue
        fields = line.split("\t")
        if len(fields) != 2 or fields[0] in declared:
            raise SystemExit(f"invalid coverage declaration at line {number}")
        declared[fields[0]] = fields[1].split(",")
    missing_classes = REQUIRED_CLASSES - declared.keys()
    extra_classes = declared.keys() - REQUIRED_CLASSES
    if missing_classes or extra_classes:
        raise SystemExit(f"coverage class mismatch: missing={sorted(missing_classes)} extra={sorted(extra_classes)}")
    missing = {name: [item for item in items if item not in executed] for name, items in declared.items()}
    missing = {name: items for name, items in missing.items() if items}
    if missing:
        raise SystemExit(f"declared coverage lacks executed vectors: {missing}")
    for language in ("rust", "go"):
        for operation, values in {
            "init": ("'+0'", "'00'", "' 0'", "'0 '"),
            "validate": ("'+2'", "'02'", "' 2'", "'2 '"),
            "warm": ("'+2'", "'02'", "' 2'", "'2 '"),
            "replay": ("'+2'", "'02'", "' 2'", "'2 '"),
            "rebuild": ("'+2'", "'02'", "' 2'", "'2 '"),
            "prepare": ("'+3'", "'03'", "' 3'", "'3 '"),
        }.items():
            for value in values:
                identity = f"ordinal.{operation}.{language}.{value}"
                if identity not in executed:
                    raise SystemExit(f"missing ordinal matrix execution: {identity}")
    mapped_ids = sorted({item for items in declared.values() for item in items})
    print(
        f"coverage audit: mapped_classes={len(declared)} executed_ids={len(executed)} "
        f"mapped_executed_ids={','.join(mapped_ids)}"
    )

if __name__ == "__main__":
    main()
