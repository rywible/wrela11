import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";

const REALIZATION_CLAIM_ID =
  "2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa";
const EMPTY_SET_OBJECT_ID =
  "6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032";
const REALIZATION_PROOF_ID =
  "273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c";
const UNIQUENESS_CLAIM_ID =
  "100c7f340a44f7c889c70e43d340305e94446b70a34233214d949011396d3c0f";
const UNIQUENESS_PROOF_ID =
  "e2e7dcf686062e3c9ad3ff0a6b918f9d92b0b6663fd263f1bb5cf7889f4b3b2c";

test("core inspection returns the exact canonical Realization Claim at a snapshot", async () => {
  const operations = await createFixtureCorpusOperations();

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_inspect",
    input: {
      generation: 1,
      kind: "claim",
      identity: REALIZATION_CLAIM_ID,
    },
  });

  assert.deepEqual(response, {
    authoringProtocolVersion: "1.0",
    operation: "corpus_inspect",
    outcome: {
      kind: "success",
      code: "ok",
    },
    stage: "complete",
    observedCorpusRoot:
      "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
    result: {
      snapshot: {
        generation: 1,
        corpusRoot:
          "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
      },
      recordKind: "claim",
      identity: REALIZATION_CLAIM_ID,
      computedIdentity: REALIZATION_CLAIM_ID,
      canonicalContent: {
        nodeKind: "claim",
        role: "realization",
        dependencyCount: 1,
        formula: {
          encoding: "base64",
          data: "AwAAAEoHAAAAIGqMtNYeLQi742bWaoeqwVW6Lx+tosmJTtfaegH0qpAyBwAAACBqjLTWHi0Iu+Nm1mqHqsFVui8fraLJiU7X2noB9KqQMg==",
        },
      },
      canonicalBytes: {
        mediaType: "application/vnd.wrela.checker-contract-v1",
        encoding: "base64",
        byteLength: 121,
        data: "MAAAAHQAAAABAmqMtNYeLQi742bWaoeqwVW6Lx+tosmJTtfaegH0qpAyAwAAAEoHAAAAIGqMtNYeLQi742bWaoeqwVW6Lx+tosmJTtfaegH0qpAyBwAAACBqjLTWHi0Iu+Nm1mqHqsFVui8fraLJiU7X2noB9KqQMg==",
      },
      admission: {
        generation: 1,
        journalLeafIndex: 0,
        requestPath: ["candidate_proof", "claim"],
      },
      declaredDependencies: [
        {
          kind: "derived_object",
          identity: EMPTY_SET_OBJECT_ID,
        },
      ],
      establishingProofs: [
        {
          kind: "proof",
          identity: REALIZATION_PROOF_ID,
        },
      ],
    },
  });
});

test("core inspection keeps Derived Object certification separate from formal identity", async () => {
  const operations = await createFixtureCorpusOperations();

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_inspect",
    input: {
      generation: 1,
      kind: "derived_object",
      identity: EMPTY_SET_OBJECT_ID,
    },
  });

  assert.deepEqual(response, {
    authoringProtocolVersion: "1.0",
    operation: "corpus_inspect",
    outcome: {
      kind: "success",
      code: "ok",
    },
    stage: "complete",
    observedCorpusRoot:
      "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
    result: {
      snapshot: {
        generation: 1,
        corpusRoot:
          "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
      },
      recordKind: "derived_object",
      identity: EMPTY_SET_OBJECT_ID,
      computedIdentity: EMPTY_SET_OBJECT_ID,
      canonicalContent: {
        nodeKind: "derived_object",
        dependencyCount: 0,
        characterization: {
          encoding: "base64",
          data: "BgAAACEFAAAAHAIAAAASAQAAAAQAAAAAAQAAAAQAAAABBAAAAAA=",
        },
      },
      canonicalBytes: {
        mediaType: "application/vnd.wrela.checker-contract-v1",
        encoding: "base64",
        byteLength: 47,
        data: "MQAAACoAAAAABgAAACEFAAAAHAIAAAASAQAAAAQAAAAAAQAAAAQAAAABBAAAAAA=",
      },
      admission: {
        generation: 1,
        journalLeafIndex: 0,
        requestPath: ["available", 1, "derived_object"],
      },
      declaredDependencies: [],
      establishingProofs: [],
      certification: {
        certifiedObject: {
          kind: "derived_object",
          identity: EMPTY_SET_OBJECT_ID,
        },
        uniquenessClaim: {
          kind: "claim",
          identity: UNIQUENESS_CLAIM_ID,
        },
        establishingProofs: [
          {
            kind: "proof",
            identity: UNIQUENESS_PROOF_ID,
          },
        ],
        admission: {
          generation: 1,
          journalLeafIndex: 0,
          requestPath: ["certifications", 0],
        },
        canonicalBytes: {
          mediaType: "application/vnd.wrela.checker-contract-v1",
          encoding: "base64",
          byteLength: 64,
          data: "aoy01h4tCLvjZtZqh6rBVbovH62iyYlO19p6AfSqkDIQDH80CkT3yInHDkPTQDBelERrcKNCMyFNlJAROW08Dw==",
        },
      },
    },
  });
});

test("core inspection represents a Proof through the exact Claim it establishes", async () => {
  const operations = await createFixtureCorpusOperations();

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_inspect",
    input: {
      generation: 1,
      kind: "proof",
      identity: REALIZATION_PROOF_ID,
    },
  });

  assert.deepEqual(response, {
    authoringProtocolVersion: "1.0",
    operation: "corpus_inspect",
    outcome: {
      kind: "success",
      code: "ok",
    },
    stage: "complete",
    observedCorpusRoot:
      "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
    result: {
      snapshot: {
        generation: 1,
        corpusRoot:
          "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
      },
      recordKind: "proof",
      identity: REALIZATION_PROOF_ID,
      computedIdentity: REALIZATION_PROOF_ID,
      canonicalContent: {
        nodeKind: "proof",
        proofFormat: "corpus",
        stepCount: 1,
        embedsClaim: {
          kind: "claim",
          identity: REALIZATION_CLAIM_ID,
        },
      },
      canonicalBytes: {
        mediaType: "application/vnd.wrela.checker-contract-v1",
        encoding: "base64",
        byteLength: 259,
        data: "MgAAAP4wAAAAdAAAAAECaoy01h4tCLvjZtZqh6rBVbovH62iyYlO19p6AfSqkDIDAAAASgcAAAAgaoy01h4tCLvjZtZqh6rBVbovH62iyYlO19p6AfSqkDIHAAAAIGqMtNYeLQi742bWaoeqwVW6Lx+tosmJTtfaegH0qpAyAAAAAQsAAAB8AAAAAAAAAAADAAAASgcAAAAgaoy01h4tCLvjZtZqh6rBVbovH62iyYlO19p6AfSqkDIHAAAAIGqMtNYeLQi742bWaoeqwVW6Lx+tosmJTtfaegH0qpAyBwAAACBqjLTWHi0Iu+Nm1mqHqsFVui8fraLJiU7X2noB9KqQMg==",
      },
      admission: {
        generation: 1,
        journalLeafIndex: 0,
        requestPath: ["candidate_proof"],
      },
      declaredDependencies: [
        {
          kind: "derived_object",
          identity: EMPTY_SET_OBJECT_ID,
        },
      ],
      establishingProofs: [],
      establishes: {
        kind: "claim",
        identity: REALIZATION_CLAIM_ID,
      },
    },
  });
});

test("the uniqueness Claim named by a certification remains directly inspectable", async () => {
  const operations = await createFixtureCorpusOperations();

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_inspect",
    input: {
      generation: 1,
      kind: "claim",
      identity: UNIQUENESS_CLAIM_ID,
    },
  });

  assert.deepEqual(response, {
    authoringProtocolVersion: "1.0",
    operation: "corpus_inspect",
    outcome: {
      kind: "success",
      code: "ok",
    },
    stage: "complete",
    observedCorpusRoot:
      "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
    result: {
      snapshot: {
        generation: 1,
        corpusRoot:
          "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
      },
      recordKind: "claim",
      identity: UNIQUENESS_CLAIM_ID,
      computedIdentity: UNIQUENESS_CLAIM_ID,
      canonicalContent: {
        nodeKind: "claim",
        role: "claim",
        dependencyCount: 0,
        formula: {
          encoding: "base64",
          data: "BQAAAJoGAAAAkAUAAACLBQAAAIEFAAAAdwYAAAAhBQAAABwCAAAAEgEAAAAEAAAAAAEAAAAEAAAAAQQAAAAABQAAAEwGAAAAQgUAAAA9BgAAACEFAAAAHAIAAAASAQAAAAQAAAAAAQAAAAQAAAABBAAAAAADAAAAEgEAAAAEAAAAAAEAAAAEAAAAAQQAAAAABAAAAAAEAAAAAAQAAAAA",
        },
      },
      canonicalBytes: {
        mediaType: "application/vnd.wrela.checker-contract-v1",
        encoding: "base64",
        byteLength: 168,
        data: "MAAAAKMAAAAABQAAAJoGAAAAkAUAAACLBQAAAIEFAAAAdwYAAAAhBQAAABwCAAAAEgEAAAAEAAAAAAEAAAAEAAAAAQQAAAAABQAAAEwGAAAAQgUAAAA9BgAAACEFAAAAHAIAAAASAQAAAAQAAAAAAQAAAAQAAAABBAAAAAADAAAAEgEAAAAEAAAAAAEAAAAEAAAAAQQAAAAABAAAAAAEAAAAAAQAAAAA",
      },
      admission: {
        generation: 1,
        journalLeafIndex: 0,
        requestPath: ["available", 0, "claim"],
      },
      declaredDependencies: [],
      establishingProofs: [
        {
          kind: "proof",
          identity: UNIQUENESS_PROOF_ID,
        },
      ],
    },
  });
});

test("the certification's complete establishing Proof bytes are replayable", async () => {
  const operations = await createFixtureCorpusOperations();

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_inspect",
    input: {
      generation: 1,
      kind: "proof",
      identity: UNIQUENESS_PROOF_ID,
    },
  });
  if (!("result" in response)) {
    assert.fail(`corpus_inspect returned ${response.outcome.code}`);
  }
  const result = response.result as {
    readonly recordKind: string;
    readonly identity: string;
    readonly computedIdentity: string;
    readonly canonicalContent: unknown;
    readonly canonicalBytes: {
      readonly mediaType: string;
      readonly encoding: string;
      readonly byteLength: number;
      readonly data: string;
    };
    readonly admission: unknown;
    readonly declaredDependencies: unknown;
    readonly establishingProofs: unknown;
    readonly establishes: unknown;
  };
  const decoded = Buffer.from(result.canonicalBytes.data, "base64");

  assert.deepEqual(
    {
      envelope: {
        authoringProtocolVersion: response.authoringProtocolVersion,
        operation: response.operation,
        outcome: response.outcome,
        stage: response.stage,
        observedCorpusRoot: response.observedCorpusRoot,
      },
      result: {
        recordKind: result.recordKind,
        identity: result.identity,
        computedIdentity: result.computedIdentity,
        canonicalContent: result.canonicalContent,
        canonicalBytes: {
          mediaType: result.canonicalBytes.mediaType,
          encoding: result.canonicalBytes.encoding,
          byteLength: result.canonicalBytes.byteLength,
        },
        admission: result.admission,
        declaredDependencies: result.declaredDependencies,
        establishingProofs: result.establishingProofs,
        establishes: result.establishes,
      },
      decoded: {
        byteLength: decoded.byteLength,
        markerAndVersion: decoded.subarray(0, 7).toString("hex"),
      },
    },
    {
      envelope: {
        authoringProtocolVersion: "1.0",
        operation: "corpus_inspect",
        outcome: {
          kind: "success",
          code: "ok",
        },
        stage: "complete",
        observedCorpusRoot:
          "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
      },
      result: {
        recordKind: "proof",
        identity: UNIQUENESS_PROOF_ID,
        computedIdentity: UNIQUENESS_PROOF_ID,
        canonicalContent: {
          nodeKind: "proof",
          proofFormat: "bare",
          stepCount: 51,
          establishes: {
            kind: "claim",
            identity: UNIQUENESS_CLAIM_ID,
          },
        },
        canonicalBytes: {
          mediaType: "application/vnd.wrela.checker-contract-v1",
          encoding: "base64",
          byteLength: 33_291,
        },
        admission: {
          generation: 1,
          journalLeafIndex: 0,
          requestPath: ["available", 0, "establishing_evidence", "proof"],
        },
        declaredDependencies: [],
        establishingProofs: [],
        establishes: {
          kind: "claim",
          identity: UNIQUENESS_CLAIM_ID,
        },
      },
      decoded: {
        byteLength: 33_291,
        markerAndVersion: "57525046000101",
      },
    },
  );
});
