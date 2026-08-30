import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  CORPUS_GRAPH_LIMITS,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";

const REALIZATION_PROOF_ID =
  "273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c";

test("every graph traversal bound returns explicit truncation metadata", async () => {
  const operations = await createFixtureCorpusOperations();
  const cases = [
    {
      name: "depth",
      bounds: { maxDepth: 1, maxNodes: 10, maxEdges: 10, maxWork: 10 },
      expected: {
        truncated: true,
        reasons: ["max_depth"],
        observed: { depth: 1, nodes: 2, edges: 1, work: 1 },
      },
    },
    {
      name: "node result",
      bounds: { maxDepth: 10, maxNodes: 1, maxEdges: 10, maxWork: 10 },
      expected: {
        truncated: true,
        reasons: ["max_nodes"],
        observed: { depth: 0, nodes: 1, edges: 0, work: 1 },
      },
    },
    {
      name: "edge result",
      bounds: { maxDepth: 10, maxNodes: 10, maxEdges: 0, maxWork: 10 },
      expected: {
        truncated: true,
        reasons: ["max_edges"],
        observed: { depth: 0, nodes: 1, edges: 0, work: 1 },
      },
    },
    {
      name: "work",
      bounds: { maxDepth: 10, maxNodes: 10, maxEdges: 10, maxWork: 0 },
      expected: {
        truncated: true,
        reasons: ["max_work"],
        observed: { depth: 0, nodes: 1, edges: 0, work: 0 },
      },
    },
  ] as const;

  for (const fixture of cases) {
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
        bounds: fixture.bounds,
      },
    });
    if (!("result" in response)) {
      assert.fail(`${fixture.name} returned ${response.outcome.code}`);
    }

    assert.deepEqual(
      (response.result as { readonly truncation: unknown }).truncation,
      fixture.expected,
      fixture.name,
    );
  }
});

test("graph requests must provide bounded depth, results, and work within public maxima", async () => {
  const operations = await createFixtureCorpusOperations();
  const requests = [
    {
      generation: 1,
      node: { kind: "proof", identity: REALIZATION_PROOF_ID },
      direction: "upstream",
      bounds: { maxDepth: 1, maxNodes: 1, maxEdges: 1 },
    },
    {
      generation: 1,
      node: { kind: "proof", identity: REALIZATION_PROOF_ID },
      direction: "upstream",
      bounds: {
        maxDepth: CORPUS_GRAPH_LIMITS.maxDepth + 1,
        maxNodes: CORPUS_GRAPH_LIMITS.maxNodes,
        maxEdges: CORPUS_GRAPH_LIMITS.maxEdges,
        maxWork: CORPUS_GRAPH_LIMITS.maxWork,
      },
    },
  ];

  const outcomes = await Promise.all(
    requests.map((input) =>
      operations.invoke({
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        operation: "corpus_graph",
        input,
      }),
    ),
  );

  assert.deepEqual(
    outcomes.map(({ outcome, stage }) => ({ outcome, stage })),
    [
      {
        outcome: { kind: "diagnostic", code: "invalid_operation_input" },
        stage: "request_validation",
      },
      {
        outcome: { kind: "diagnostic", code: "invalid_operation_input" },
        stage: "request_validation",
      },
    ],
  );
});
