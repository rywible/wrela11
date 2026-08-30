import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";

const BOUNDS = {
  maxDepth: 3,
  maxNodes: 10,
  maxEdges: 10,
  maxWork: 10,
} as const;
const REALIZATION_CLAIM_ID =
  "2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa";

test("graph traversal rejects a malformed root identity before lookup", async () => {
  const operations = await createFixtureCorpusOperations();

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_graph",
    input: {
      generation: 1,
      node: {
        kind: "claim",
        identity: "NOT-AN-IDENTITY",
      },
      direction: "upstream",
      bounds: BOUNDS,
    },
  });

  assert.deepEqual(response, {
    authoringProtocolVersion: "1.0",
    operation: "corpus_graph",
    outcome: {
      kind: "diagnostic",
      code: "malformed_identity",
    },
    stage: "corpus_graph",
    observedCorpusRoot:
      "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
    diagnostic: {
      path: ["input", "node", "identity"],
      expected: "64 lowercase hexadecimal characters",
      actual: "NOT-AN-IDENTITY",
      explanation: "The identity is not in canonical lowercase hexadecimal form.",
    },
  });
});

test("graph traversal distinguishes an unknown canonical root identity", async () => {
  const operations = await createFixtureCorpusOperations();
  const missingIdentity = "ff".repeat(32);

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_graph",
    input: {
      generation: 1,
      node: {
        kind: "claim",
        identity: missingIdentity,
      },
      direction: "upstream",
      bounds: BOUNDS,
    },
  });

  assert.deepEqual(response, {
    authoringProtocolVersion: "1.0",
    operation: "corpus_graph",
    outcome: {
      kind: "diagnostic",
      code: "unknown_identity",
    },
    stage: "corpus_graph",
    observedCorpusRoot:
      "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
    diagnostic: {
      path: ["input", "node", "identity"],
      expected: "known claim identity in generation 1",
      actual: missingIdentity,
      explanation: "No corpus record has the requested graph root identity.",
    },
  });
});

test("graph traversal reports an exact root kind mismatch", async () => {
  const operations = await createFixtureCorpusOperations();

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_graph",
    input: {
      generation: 1,
      node: {
        kind: "proof",
        identity: REALIZATION_CLAIM_ID,
      },
      direction: "upstream",
      bounds: BOUNDS,
    },
  });

  assert.deepEqual(response, {
    authoringProtocolVersion: "1.0",
    operation: "corpus_graph",
    outcome: {
      kind: "diagnostic",
      code: "kind_mismatch",
    },
    stage: "corpus_graph",
    observedCorpusRoot:
      "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
    diagnostic: {
      path: ["input", "node", "kind"],
      expected: "claim",
      actual: "proof",
      explanation: "The identity exists, but not with the requested record kind.",
    },
  });
});

test("graph traversal reports an unavailable snapshot generation", async () => {
  const operations = await createFixtureCorpusOperations();

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_graph",
    input: {
      generation: 2,
      node: {
        kind: "claim",
        identity: REALIZATION_CLAIM_ID,
      },
      direction: "upstream",
      bounds: BOUNDS,
    },
  });

  assert.deepEqual(response, {
    authoringProtocolVersion: "1.0",
    operation: "corpus_graph",
    outcome: {
      kind: "diagnostic",
      code: "generation_unavailable",
    },
    stage: "corpus_graph",
    observedCorpusRoot:
      "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
    diagnostic: {
      path: ["input", "generation"],
      expected: "available generation: 1",
      actual: 2,
      explanation: "The requested corpus generation is not available.",
    },
  });
});
