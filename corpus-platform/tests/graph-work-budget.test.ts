import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  FIXTURE_CORPUS_STATE,
  createDiscoveredOperationService,
  type CorpusInspectionRecord,
  type CorpusGraphEdge,
  type CorpusState,
} from "@wrela/corpus-platform";

const REALIZATION_PROOF_ID =
  "273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c";
const REALIZATION_CLAIM_ID =
  "2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa";
const proofReference = {
  kind: "proof",
  identity: REALIZATION_PROOF_ID,
} as const;
const proofKey = `proof:${REALIZATION_PROOF_ID}`;

test("a zero graph work budget does not enumerate a large snapshot or peek its frontier", async () => {
  const fixtureSnapshot = FIXTURE_CORPUS_STATE.inspectionSnapshots[0];
  assert.ok(fixtureSnapshot);
  const root = fixtureSnapshot.records.find(
    ({ kind, identity }) =>
      kind === proofReference.kind && identity === proofReference.identity,
  );
  assert.ok(root);
  let decoyReads = 0;
  const unreadableDecoy = new Proxy({} as CorpusInspectionRecord, {
    get() {
      decoyReads += 1;
      throw new Error("graph enumerated a decoy record outside maxWork");
    },
  });
  const records = [
    root,
    ...Array.from({ length: 20_000 }, () => unreadableDecoy),
  ];
  let frontierPeeks = 0;
  const unreadableAdjacency = new Proxy(
    {} as Readonly<Record<string, readonly unknown[]>>,
    {
      get() {
        frontierPeeks += 1;
        throw new Error("graph peeked its frontier with maxWork zero");
      },
    },
  );
  const state = {
    ...FIXTURE_CORPUS_STATE,
    inspectionSnapshots: [
      {
        generation: fixtureSnapshot.generation,
        corpusRoot: fixtureSnapshot.corpusRoot,
        records,
        recordIndex: {
          byReference: { [proofKey]: root },
          kindsByIdentity: { [REALIZATION_PROOF_ID]: ["proof"] },
        },
        graphIndex: {
          upstream: unreadableAdjacency,
          downstream: unreadableAdjacency,
        },
      },
    ],
  } as unknown as CorpusState;
  const operations = await createDiscoveredOperationService(state, [
    new URL("../packages/authoring/src/operations/", import.meta.url),
  ]);

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_graph",
    input: {
      generation: 1,
      node: proofReference,
      direction: "upstream",
      bounds: { maxDepth: 16, maxNodes: 256, maxEdges: 512, maxWork: 0 },
    },
  });

  assert.deepEqual(
    { response, decoyReads, frontierPeeks },
    {
      response: {
        authoringProtocolVersion: "1.0",
        operation: "corpus_graph",
        outcome: { kind: "success", code: "ok" },
        stage: "complete",
        observedCorpusRoot: fixtureSnapshot.corpusRoot,
        result: {
          snapshot: {
            generation: fixtureSnapshot.generation,
            corpusRoot: fixtureSnapshot.corpusRoot,
          },
          root: proofReference,
          direction: "upstream",
          bounds: {
            maxDepth: 16,
            maxNodes: 256,
            maxEdges: 512,
            maxWork: 0,
          },
          nodes: [{ ...proofReference, depth: 0 }],
          edges: [],
          truncation: {
            truncated: true,
            reasons: ["max_work"],
            observed: { depth: 0, nodes: 1, edges: 0, work: 0 },
          },
        },
      },
      decoyReads: 0,
      frontierPeeks: 0,
    },
  );
});

test("graph traversal checks work before reading the next indexed edge", async () => {
  const fixtureSnapshot = FIXTURE_CORPUS_STATE.inspectionSnapshots[0];
  assert.ok(fixtureSnapshot);
  const root = fixtureSnapshot.recordIndex.byReference[proofKey];
  const firstEdge = fixtureSnapshot.graphIndex.upstream[proofKey]?.[0];
  assert.ok(root);
  assert.ok(firstEdge);
  let edgeReads = 0;
  const guardedCandidates = new Proxy(
    [firstEdge, firstEdge] as readonly CorpusGraphEdge[],
    {
      get(target, property, receiver) {
        if (property === "0" || property === "1") {
          edgeReads += 1;
        }
        if (property === "1") {
          throw new Error("graph read an edge beyond maxWork");
        }
        return Reflect.get(target, property, receiver);
      },
    },
  );
  const state = {
    ...FIXTURE_CORPUS_STATE,
    inspectionSnapshots: [
      {
        ...fixtureSnapshot,
        graphIndex: {
          ...fixtureSnapshot.graphIndex,
          upstream: { [proofKey]: guardedCandidates },
        },
      },
    ],
  } as unknown as CorpusState;
  const operations = await createDiscoveredOperationService(state, [
    new URL("../packages/authoring/src/operations/", import.meta.url),
  ]);

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_graph",
    input: {
      generation: 1,
      node: proofReference,
      direction: "upstream",
      bounds: { maxDepth: 16, maxNodes: 256, maxEdges: 512, maxWork: 1 },
    },
  });

  assert.deepEqual(
    {
      outcome: response.outcome,
      edgeReads,
      truncation:
        "result" in response
          ? (response.result as { readonly truncation: unknown }).truncation
          : undefined,
    },
    {
      outcome: { kind: "success", code: "ok" },
      edgeReads: 1,
      truncation: {
        truncated: true,
        reasons: ["max_work"],
        observed: { depth: 1, nodes: 2, edges: 1, work: 1 },
      },
    },
  );
});

test("Regression Case: maxWork exhaustion stops before a queued target adjacency lookup", async () => {
  const fixtureSnapshot = FIXTURE_CORPUS_STATE.inspectionSnapshots[0];
  assert.ok(fixtureSnapshot);
  const firstEdge = fixtureSnapshot.graphIndex.upstream[proofKey]?.[0];
  assert.ok(firstEdge);
  const queuedTargetKey = `claim:${REALIZATION_CLAIM_ID}`;
  let beyondBudgetReads = 0;
  const guardedUpstream = new Proxy(
    { [proofKey]: [firstEdge] } as Readonly<
      Record<string, readonly CorpusGraphEdge[] | undefined>
    >,
    {
      get(target, property, receiver) {
        if (property === queuedTargetKey) {
          beyondBudgetReads += 1;
          throw new Error("graph read queued adjacency beyond maxWork");
        }
        return Reflect.get(target, property, receiver);
      },
    },
  );
  const state = {
    ...FIXTURE_CORPUS_STATE,
    inspectionSnapshots: [
      {
        ...fixtureSnapshot,
        graphIndex: {
          ...fixtureSnapshot.graphIndex,
          upstream: guardedUpstream,
        },
      },
    ],
  } as unknown as CorpusState;
  const operations = await createDiscoveredOperationService(state, [
    new URL("../packages/authoring/src/operations/", import.meta.url),
  ]);

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_graph",
    input: {
      generation: 1,
      node: proofReference,
      direction: "upstream",
      bounds: { maxDepth: 16, maxNodes: 256, maxEdges: 512, maxWork: 1 },
    },
  });

  assert.deepEqual(
    {
      outcome: response.outcome,
      beyondBudgetReads,
      truncation:
        "result" in response
          ? (response.result as { readonly truncation: unknown }).truncation
          : undefined,
    },
    {
      outcome: { kind: "success", code: "ok" },
      beyondBudgetReads: 0,
      truncation: {
        truncated: true,
        reasons: ["max_work"],
        observed: { depth: 1, nodes: 2, edges: 1, work: 1 },
      },
    },
  );
});
