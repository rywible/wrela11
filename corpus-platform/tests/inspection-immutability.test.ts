import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  FIXTURE_CORPUS_STATE,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";

const REALIZATION_CLAIM_ID =
  "2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa";
const REALIZATION_PROOF_ID =
  "273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c";

test("inspection and graph results are defensive deeply immutable copies", async () => {
  const snapshot = FIXTURE_CORPUS_STATE.inspectionSnapshots[0];
  assert.ok(snapshot);
  const snapshotRecord = snapshot.records[0];
  assert.ok(snapshotRecord);
  assert.throws(() => {
    (snapshotRecord.canonicalBytes as { data: string }).data = "corrupted";
  }, TypeError);

  const operations = await createFixtureCorpusOperations();
  const inspectRequest = {
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_inspect",
    input: {
      generation: 1,
      kind: "claim",
      identity: REALIZATION_CLAIM_ID,
    },
  } as const;
  const graphRequest = {
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_graph",
    input: {
      generation: 1,
      node: { kind: "proof", identity: REALIZATION_PROOF_ID },
      direction: "upstream",
      bounds: { maxDepth: 3, maxNodes: 10, maxEdges: 10, maxWork: 10 },
    },
  } as const;
  const firstInspect = await operations.invoke(inspectRequest);
  const firstGraph = await operations.invoke(graphRequest);
  assert.ok("result" in firstInspect);
  assert.ok("result" in firstGraph);
  const inspectResult = firstInspect.result as {
    readonly canonicalContent: object;
    readonly canonicalBytes: { readonly data: string };
    readonly declaredDependencies: readonly {
      readonly identity: string;
    }[];
  };
  const graphResult = firstGraph.result as {
    readonly bounds: { readonly maxDepth: number };
    readonly edges: readonly {
      readonly target: { readonly identity: string };
    }[];
  };

  assert.throws(() => {
    (inspectResult.canonicalBytes as { data: string }).data = "corrupted";
  }, TypeError);
  assert.throws(() => {
    (inspectResult.declaredDependencies[0] as { identity: string }).identity =
      "00".repeat(32);
  }, TypeError);
  assert.throws(() => {
    (graphResult.bounds as { maxDepth: number }).maxDepth = 999;
  }, TypeError);
  assert.throws(() => {
    (graphResult.edges[0]?.target as { identity: string }).identity =
      "ff".repeat(32);
  }, TypeError);

  const secondInspect = await operations.invoke(inspectRequest);
  const secondGraph = await operations.invoke(graphRequest);
  assert.ok("result" in secondInspect);
  assert.ok("result" in secondGraph);
  const secondInspectResult = secondInspect.result as typeof inspectResult;
  const secondGraphResult = secondGraph.result as typeof graphResult;

  assert.deepEqual(
    {
      inspectFrozen: [
        Object.isFrozen(inspectResult),
        Object.isFrozen(inspectResult.canonicalContent),
        Object.isFrozen(inspectResult.canonicalBytes),
        Object.isFrozen(inspectResult.declaredDependencies),
      ],
      snapshotFrozen: [
        Object.isFrozen(FIXTURE_CORPUS_STATE),
        Object.isFrozen(FIXTURE_CORPUS_STATE.inspectionSnapshots),
        Object.isFrozen(snapshot),
        Object.isFrozen(snapshot.records),
        Object.isFrozen(snapshotRecord),
        Object.isFrozen(snapshotRecord.canonicalBytes),
        Object.isFrozen(snapshot.recordIndex),
        Object.isFrozen(snapshot.recordIndex.byReference),
        Object.isFrozen(snapshot.graphIndex),
        Object.isFrozen(snapshot.graphIndex.upstream),
      ],
      graphFrozen: [
        Object.isFrozen(graphResult),
        Object.isFrozen(graphResult.bounds),
        Object.isFrozen(graphResult.edges),
        Object.isFrozen(graphResult.edges[0]?.target),
      ],
      exactLaterInspect: secondInspect,
      exactLaterGraph: secondGraph,
      distinctCopies: [
        secondInspectResult !== inspectResult,
        secondInspectResult.canonicalContent !== inspectResult.canonicalContent,
        secondInspectResult.canonicalBytes !== inspectResult.canonicalBytes,
        secondGraphResult !== graphResult,
        secondGraphResult.edges !== graphResult.edges,
        secondGraphResult.bounds !== graphResult.bounds,
      ],
    },
    {
      inspectFrozen: [true, true, true, true],
      snapshotFrozen: [
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
      ],
      graphFrozen: [true, true, true, true],
      exactLaterInspect: firstInspect,
      exactLaterGraph: firstGraph,
      distinctCopies: [true, true, true, true, true, true],
    },
  );
});
