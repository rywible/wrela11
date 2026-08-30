#!/usr/bin/env python3

import hashlib
import json
import shutil
import subprocess
from pathlib import Path


REPOSITORY = Path(__file__).resolve().parents[2]
CORPUS_PLATFORM = REPOSITORY / "corpus-platform"
WRELA_RELEASES = REPOSITORY / "wrela" / "releases"

node = shutil.which("node")
assert node is not None, "Node.js is required for the public corpus CLI"

request = {
    "authoringProtocolVersion": "1.0",
    "operation": "corpus_status",
    "input": {},
}
completed = subprocess.run(
    [node, "apps/cli/src/main.ts"],
    cwd=CORPUS_PLATFORM,
    check=True,
    input=json.dumps(request),
    text=True,
    capture_output=True,
)
assert completed.stderr == ""
envelope = json.loads(completed.stdout)
assert envelope["outcome"] == {"kind": "success", "code": "ok"}
trace = envelope["result"]["compatibilityTrace"]

assert set(trace) == {
    "checkerContract",
    "authoringProtocol",
    "semanticRootManifest",
    "searchOverlay",
    "semanticRoot",
}
assert trace["checkerContract"]["selectedBy"]["kind"] == "kernel_release_manifest"
assert (
    trace["authoringProtocol"]["selectedBy"]["kind"]
    == "authoring_protocol_declaration"
)
assert (
    trace["searchOverlay"]["selectedBy"]["kind"]
    == "search_overlay_schema_declaration"
)

semantic_root = trace["semanticRoot"]
assert semantic_root["availability"] == "hosted"
endorsement = semantic_root["endorsement"]
assert endorsement["status"] == "endorsed"
assert endorsement["semanticRoot"] == semantic_root["root"]
assert (
    endorsement["semanticRootManifestVersion"]
    == trace["semanticRootManifest"]["version"]
)

matches = []
for path in sorted(WRELA_RELEASES.glob("sha256-*.json")):
    raw = path.read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    assert path.name == f"sha256-{digest}.json"
    declaration = json.loads(raw)
    if declaration["wrelaVersion"] == endorsement["wrelaVersion"]:
        matches.append((digest, declaration))

assert len(matches) == 1, "an endorsed Wrela version must resolve exactly once"
digest, declaration = matches[0]
assert endorsement["releaseDeclaration"] == {
    "kind": "wrela_release_declaration",
    "identity": f"sha256:{digest}",
}
assert declaration == {
    "semanticRootManifestVersion": endorsement["semanticRootManifestVersion"],
    "wrelaVersion": endorsement["wrelaVersion"],
    "semanticRoot": semantic_root["root"],
}

public_trace = json.dumps(trace).lower()
for private_layout_term in ["tigris", "bucket", "objectkey", "storagepath"]:
    assert private_layout_term not in public_trace, (
        "physical storage layout is not a public compatibility stratum"
    )
