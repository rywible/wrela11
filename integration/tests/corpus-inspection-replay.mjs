import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const targets = {
  "darwin-arm64": "darwin-arm64",
  "linux-arm64": "linux-arm64",
};
const target = targets[`${process.platform}-${process.arch}`];
if (target === undefined) {
  process.stdout.write(
    `integration: corpus inspection replay skipped on ${process.platform}-${process.arch}; the immutable release has arm64 artifacts\n`,
  );
  process.exit(0);
}

const proofIdentity =
  "273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c";
const expected =
  "ACCEPT claim=2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa proof=273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c\n";
const release = new URL(
  "../../kernel/releases/kernel-v1.0.0/b9dbbdb853f9168bd4377f45ade39609cfbe89f0a9604936c637bfaf40d1faf1/",
  import.meta.url,
);
const corpusCli = new URL(
  "../../corpus-platform/apps/cli/src/main.ts",
  import.meta.url,
);
const inspectionRequest = {
  authoringProtocolVersion: "1.0",
  operation: "corpus_inspect",
  input: { generation: 1, kind: "proof", identity: proofIdentity },
};
const inspection = spawnSync(process.execPath, [corpusCli.pathname], {
  encoding: "utf8",
  input: `${JSON.stringify(inspectionRequest)}\n`,
});
assert.deepEqual(
  { status: inspection.status, stderr: inspection.stderr },
  { status: 0, stderr: "" },
);
const response = JSON.parse(inspection.stdout);
assert.ok("result" in response);
const result = response.result;
assert.ok("replay" in result && result.replay !== undefined);

const scratch = mkdtempSync(join(tmpdir(), "wrela-inspection-replay-"));
try {
  const requestPath = join(scratch, "inspection-request.wrci");
  const proofPath = join(scratch, "isolated-proof.node");
  writeFileSync(
    requestPath,
    Buffer.from(result.replay.canonicalRequest.data, "base64"),
  );
  writeFileSync(proofPath, Buffer.from(result.canonicalBytes.data, "base64"));

  for (const implementation of ["rust", "go"]) {
    const checker = new URL(
      `artifacts/${target}/wrela-check-${implementation}`,
      release,
    );
    const isolated = spawnSync(checker.pathname, [proofPath], {
      encoding: "utf8",
    });
    assert.notEqual(
      isolated.status,
      0,
      `${implementation} unexpectedly accepted the isolated Corpus Proof node`,
    );
    assert.equal(isolated.stdout, "REJECT\n");

    const replay = spawnSync(checker.pathname, [requestPath], {
      encoding: "utf8",
    });
    assert.deepEqual(
      { status: replay.status, stdout: replay.stdout, stderr: replay.stderr },
      { status: 0, stdout: expected, stderr: "" },
      implementation,
    );
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

process.stdout.write(
  "integration: inspected WRCI request replays through both immutable released Checkers\n",
);
