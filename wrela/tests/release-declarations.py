#!/usr/bin/env python3

import hashlib
import json
import re
from pathlib import Path


MODULE = Path(__file__).resolve().parents[1]
DECLARATIONS = MODULE / "releases"
EXPECTED_FIXTURE = {
    "semanticRootManifestVersion": "1",
    "wrelaVersion": "wrela-fixture-v1",
    "semanticRoot": "e9270d1ae9e62e7b9efe7c703b5d7e1494fe5e7fcd45bf3a44e977e99841ee93",
}
EXPECTED_DIGEST = "7cd16be144cf7ee23e69df20eef6646517f25d9cb3152ee9e162ace1737cc15e"


def load_declarations() -> list[tuple[str, dict[str, object]]]:
    loaded: list[tuple[str, dict[str, object]]] = []

    for path in sorted(DECLARATIONS.glob("sha256-*.json")):
        raw = path.read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        assert path.name == f"sha256-{digest}.json", (
            f"release declaration {path.name} is not retained under its content identity"
        )
        declaration = json.loads(raw)
        assert isinstance(declaration, dict), f"{path.name} must contain one JSON object"
        assert re.fullmatch(r"[0-9a-f]{64}", declaration.get("semanticRoot", "")), (
            f"{path.name} has an invalid Semantic Root"
        )
        assert isinstance(declaration.get("semanticRootManifestVersion"), str), (
            f"{path.name} has no Semantic Root Manifest version"
        )
        assert isinstance(declaration.get("wrelaVersion"), str), (
            f"{path.name} has no Wrela version"
        )
        loaded.append((digest, declaration))

    return loaded


declarations = load_declarations()
matches = [
    (digest, declaration)
    for digest, declaration in declarations
    if declaration["wrelaVersion"] == EXPECTED_FIXTURE["wrelaVersion"]
]
assert matches == [(EXPECTED_DIGEST, EXPECTED_FIXTURE)], (
    "an endorsed Wrela version must resolve to exactly one retained release "
    "declaration and exact Semantic Root"
)

versions = [declaration["wrelaVersion"] for _, declaration in declarations]
assert len(versions) == len(set(versions)), (
    "each endorsed Wrela version must resolve to exactly one release declaration"
)
