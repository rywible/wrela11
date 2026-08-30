import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";

const UNIQUENESS_CLAIM_ID =
  "100c7f340a44f7c889c70e43d340305e94446b70a34233214d949011396d3c0f";
const UNIQUENESS_PROOF_ID =
  "e2e7dcf686062e3c9ad3ff0a6b918f9d92b0b6663fd263f1bb5cf7889f4b3b2c";
const EMPTY_SET_OBJECT_ID =
  "6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032";
const REALIZATION_CLAIM_ID =
  "2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa";
const REALIZATION_PROOF_ID =
  "273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c";

test("upstream graph traversal follows exact native relationships in stable order", async () => {
  const operations = await createFixtureCorpusOperations();
  const bounds = {
    maxDepth: 3,
    maxNodes: 10,
    maxEdges: 10,
    maxWork: 10,
  };

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_graph",
    input: {
      generation: 1,
      node: {
        kind: "proof",
        identity: REALIZATION_PROOF_ID,
      },
      direction: "upstream",
      bounds,
    },
  });

  assert.deepEqual(response, {
    authoringProtocolVersion: "1.0",
    operation: "corpus_graph",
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
      root: {
        kind: "proof",
        identity: REALIZATION_PROOF_ID,
      },
      direction: "upstream",
      bounds,
      nodes: [
        {
          kind: "proof",
          identity: REALIZATION_PROOF_ID,
          depth: 0,
        },
        {
          kind: "claim",
          identity: REALIZATION_CLAIM_ID,
          depth: 1,
        },
        {
          kind: "derived_object",
          identity: EMPTY_SET_OBJECT_ID,
          depth: 2,
        },
        {
          kind: "claim",
          identity: UNIQUENESS_CLAIM_ID,
          depth: 3,
        },
      ],
      edges: [
        {
          source: {
            kind: "proof",
            identity: REALIZATION_PROOF_ID,
          },
          target: {
            kind: "claim",
            identity: REALIZATION_CLAIM_ID,
          },
          meaning: "proof_establishes_claim",
          contributesToSourceIdentity: true,
        },
        {
          source: {
            kind: "claim",
            identity: REALIZATION_CLAIM_ID,
          },
          target: {
            kind: "derived_object",
            identity: EMPTY_SET_OBJECT_ID,
          },
          meaning: "declares_derived_object_dependency",
          contributesToSourceIdentity: true,
        },
        {
          source: {
            kind: "derived_object",
            identity: EMPTY_SET_OBJECT_ID,
          },
          target: {
            kind: "claim",
            identity: UNIQUENESS_CLAIM_ID,
          },
          meaning: "derived_object_certified_by_uniqueness_claim",
          contributesToSourceIdentity: false,
        },
      ],
      truncation: {
        truncated: false,
        reasons: [],
        observed: {
          depth: 3,
          nodes: 4,
          edges: 3,
          work: 3,
        },
      },
    },
  });
});

test("downstream traversal preserves canonical edge orientation", async () => {
  const operations = await createFixtureCorpusOperations();
  const bounds = {
    maxDepth: 3,
    maxNodes: 10,
    maxEdges: 10,
    maxWork: 10,
  };

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_graph",
    input: {
      generation: 1,
      node: {
        kind: "claim",
        identity: UNIQUENESS_CLAIM_ID,
      },
      direction: "downstream",
      bounds,
    },
  });
  if (!("result" in response)) {
    assert.fail(`corpus_graph returned ${response.outcome.code}`);
  }

  assert.deepEqual(response.result, {
    snapshot: {
      generation: 1,
      corpusRoot:
        "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
    },
    root: {
      kind: "claim",
      identity: UNIQUENESS_CLAIM_ID,
    },
    direction: "downstream",
    bounds,
    nodes: [
      {
        kind: "claim",
        identity: UNIQUENESS_CLAIM_ID,
        depth: 0,
      },
      {
        kind: "derived_object",
        identity: EMPTY_SET_OBJECT_ID,
        depth: 1,
      },
      {
        kind: "proof",
        identity: UNIQUENESS_PROOF_ID,
        depth: 1,
      },
      {
        kind: "claim",
        identity: REALIZATION_CLAIM_ID,
        depth: 2,
      },
      {
        kind: "proof",
        identity: REALIZATION_PROOF_ID,
        depth: 3,
      },
    ],
    edges: [
      {
        source: {
          kind: "derived_object",
          identity: EMPTY_SET_OBJECT_ID,
        },
        target: {
          kind: "claim",
          identity: UNIQUENESS_CLAIM_ID,
        },
        meaning: "derived_object_certified_by_uniqueness_claim",
        contributesToSourceIdentity: false,
      },
      {
        source: {
          kind: "proof",
          identity: UNIQUENESS_PROOF_ID,
        },
        target: {
          kind: "claim",
          identity: UNIQUENESS_CLAIM_ID,
        },
        meaning: "proof_establishes_claim",
        contributesToSourceIdentity: false,
      },
      {
        source: {
          kind: "claim",
          identity: REALIZATION_CLAIM_ID,
        },
        target: {
          kind: "derived_object",
          identity: EMPTY_SET_OBJECT_ID,
        },
        meaning: "declares_derived_object_dependency",
        contributesToSourceIdentity: true,
      },
      {
        source: {
          kind: "proof",
          identity: REALIZATION_PROOF_ID,
        },
        target: {
          kind: "claim",
          identity: REALIZATION_CLAIM_ID,
        },
        meaning: "proof_establishes_claim",
        contributesToSourceIdentity: true,
      },
    ],
    truncation: {
      truncated: false,
      reasons: [],
      observed: {
        depth: 3,
        nodes: 5,
        edges: 4,
        work: 4,
      },
    },
  });
});
