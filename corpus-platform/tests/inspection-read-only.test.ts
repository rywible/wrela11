import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  FIXTURE_CORPUS_STATE,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";

const REALIZATION_CLAIM_ID =
  "2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa";

test("identity inspection and graph traversal neither accept aliases nor mutate state", async () => {
  const operations = await createFixtureCorpusOperations();
  const beforeState = JSON.stringify(FIXTURE_CORPUS_STATE);
  const statusRequest = {
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_status",
    input: {},
  };
  const beforeStatus = await operations.invoke(statusRequest);

  const inspect = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_inspect",
    input: {
      generation: 1,
      kind: "claim",
      identity: REALIZATION_CLAIM_ID,
    },
  });
  const graph = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_graph",
    input: {
      generation: 1,
      node: { kind: "claim", identity: REALIZATION_CLAIM_ID },
      direction: "upstream",
      bounds: { maxDepth: 1, maxNodes: 2, maxEdges: 1, maxWork: 1 },
    },
  });
  const aliasInput = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_inspect",
    input: {
      generation: 1,
      kind: "claim",
      identity: REALIZATION_CLAIM_ID,
      name: "mutable/catalog/alias",
    },
  });
  const searchInput = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_graph",
    input: {
      generation: 1,
      node: { kind: "claim", identity: REALIZATION_CLAIM_ID },
      direction: "upstream",
      bounds: { maxDepth: 1, maxNodes: 2, maxEdges: 1, maxWork: 1 },
      query: "ranking-derived-edge",
    },
  });
  const rawCanonicalInput = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_inspect",
    input: {
      generation: 1,
      kind: "claim",
      identity: REALIZATION_CLAIM_ID,
      canonicalBytes: "MA==",
    },
  });
  const afterStatus = await operations.invoke(statusRequest);

  assert.deepEqual(
    {
      inspect: inspect.outcome,
      graph: graph.outcome,
      aliasInput: aliasInput.outcome,
      searchInput: searchInput.outcome,
      rawCanonicalInput: rawCanonicalInput.outcome,
      stateUnchanged: JSON.stringify(FIXTURE_CORPUS_STATE) === beforeState,
      statusUnchanged: afterStatus,
    },
    {
      inspect: { kind: "success", code: "ok" },
      graph: { kind: "success", code: "ok" },
      aliasInput: { kind: "diagnostic", code: "invalid_operation_input" },
      searchInput: { kind: "diagnostic", code: "invalid_operation_input" },
      rawCanonicalInput: {
        kind: "diagnostic",
        code: "invalid_operation_input",
      },
      stateUnchanged: true,
      statusUnchanged: beforeStatus,
    },
  );
});
