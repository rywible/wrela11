import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  FIXTURE_CORPUS_STATE,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";

test("core library reports the deterministic corpus status", async () => {
  const operations = await createFixtureCorpusOperations();

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_status",
    input: {},
  });

  assert.deepEqual(response, {
    authoringProtocolVersion: "1.0",
    operation: "corpus_status",
    outcome: {
      kind: "success",
      code: "ok",
    },
    stage: "complete",
    observedCorpusRoot:
      "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    result: {
      compatibility: {
        checkerContract: {
          id: "1432546f23540c788088e2c5a0bd6ba9adb6eaa72db0cd1200dbd3f2498e1b65",
        },
        authoringProtocol: {
          version: "1.0",
        },
        semanticRootManifest: {
          version: "1",
        },
        searchOverlay: {
          schema: "1",
        },
      },
      kernelRelease: {
        version: "kernel-fixture-v1",
        manifestDigest:
          "sha256:bea3e0392974f0df47600665c612f30df88830ffcbdd2d0589b87f80bce969a1",
        processProtocolVersion: "1",
        requiredCheckers: {
          rust: {
            artifactDigest:
              "sha256:d42d7ed2f05a3d6da1b346d9817a65996e8ee3526339e8864751349e5fdc0551",
          },
          go: {
            artifactDigest:
              "sha256:6309c800c10415533f1810b7451cad77bb69e7eafe79860d291492668072b8dc",
          },
        },
      },
      foundationRoot:
        "522b9bd8f0461e1db27dfa301c299628676893e67afe9615b38275ceb16cd17e",
      pinnedSemanticRoot:
        "e9270d1ae9e62e7b9efe7c703b5d7e1494fe5e7fcd45bf3a44e977e99841ee93",
      officialCorpus: {
        root: "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        headGeneration: 0,
      },
      supportedCapabilities: ["corpus_status"],
    },
  });
});

test("fixture status uses the exported Authoring Protocol version", () => {
  assert.equal(
    FIXTURE_CORPUS_STATE.compatibility.authoringProtocol.version,
    AUTHORING_PROTOCOL_VERSION,
  );
});
