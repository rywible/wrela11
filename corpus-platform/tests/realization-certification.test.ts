import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";

const EMPTY_SET_OBJECT_ID =
  "6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032";
const REALIZATION_CLAIM_ID =
  "2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa";
const REALIZATION_PROOF_ID =
  "273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c";
const CERTIFICATION_MANIFEST_ID =
  "8535046bcfa877a6eab4a37f7eae42801eb4e4ead37ead4967d88d873cc18098";
const SEMANTIC_ROOT_ID =
  "e9270d1ae9e62e7b9efe7c703b5d7e1494fe5e7fcd45bf3a44e977e99841ee93";
const CORPUS_ROOT =
  "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f";

const objectReference = {
  kind: "derived_object",
  identity: EMPTY_SET_OBJECT_ID,
} as const;

test("inspection and graph expose a genuine Realization and its addressable Certification Manifest", async () => {
  const operations = await createFixtureCorpusOperations();
  const realization = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_inspect",
    input: {
      generation: 1,
      kind: "claim",
      identity: REALIZATION_CLAIM_ID,
    },
  });
  const manifest = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_inspect",
    input: {
      generation: 1,
      kind: "certification_manifest",
      identity: CERTIFICATION_MANIFEST_ID,
    },
  });
  const graph = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_graph",
    input: {
      generation: 1,
      node: {
        kind: "certification_manifest",
        identity: CERTIFICATION_MANIFEST_ID,
      },
      direction: "upstream",
      bounds: { maxDepth: 1, maxNodes: 20, maxEdges: 20, maxWork: 20 },
    },
  });

  assert.ok("result" in realization);
  assert.ok("result" in manifest);
  assert.ok("result" in graph);
  const realizationResult = realization.result as {
    readonly realization: unknown;
  };
  const manifestResult = manifest.result as {
    readonly recordKind: string;
    readonly identityDomain: string;
    readonly identity: string;
    readonly computedIdentity: string;
    readonly canonicalContent: unknown;
  };
  const graphResult = graph.result as {
    readonly edges: readonly {
      readonly source: unknown;
      readonly target: unknown;
      readonly meaning: string;
    }[];
  };

  assert.deepEqual(
    {
      realization: realizationResult.realization,
      manifest: {
        recordKind: manifestResult.recordKind,
        identityDomain: manifestResult.identityDomain,
        identity: manifestResult.identity,
        computedIdentity: manifestResult.computedIdentity,
        canonicalContent: manifestResult.canonicalContent,
      },
      manifestEdges: graphResult.edges.map(({ source, target, meaning }) => ({
        source,
        target,
        meaning,
      })),
    },
    {
      realization: {
        projectionKind: "realization",
        formalClaim: { kind: "claim", identity: REALIZATION_CLAIM_ID },
        establishingProof: {
          kind: "proof",
          identity: REALIZATION_PROOF_ID,
        },
        solveDemand: {
          projectionKind: "solve_demand",
          formalObject: objectReference,
          allowedBehavior: objectReference,
          precondition: { kind: "none" },
        },
        mechanism: {
          projectionKind: "mechanism",
          formalObject: objectReference,
          operationalBehavior: objectReference,
        },
        targetProfile: {
          projectionKind: "target_profile",
          formalObject: objectReference,
          targetModel: objectReference,
          abi: objectReference,
          valueRepresentation: objectReference,
          hostProfile: objectReference,
          environmentalAssumptions: objectReference,
        },
        environment: {
          projectionKind: "environment",
          formalObject: objectReference,
          eventTrace: objectReference,
        },
        satisfaction: {
          projectionKind: "exact_behavior_equality",
          mechanismBehavior: objectReference,
          allowedBehavior: objectReference,
        },
      },
      manifest: {
        recordKind: "certification_manifest",
        identityDomain: "WRELA-CERTIFICATION-MANIFEST-ID-V1",
        identity: CERTIFICATION_MANIFEST_ID,
        computedIdentity: CERTIFICATION_MANIFEST_ID,
        canonicalContent: {
          nodeKind: "certification_manifest",
          schema: "wrela-certification-manifest-v1",
          source: objectReference,
          semanticRoot: {
            manifestVersion: "1",
            identity: SEMANTIC_ROOT_ID,
          },
          solveDemand: objectReference,
          targetProfile: objectReference,
          environment: objectReference,
          mechanism: objectReference,
          realizationClaim: {
            kind: "claim",
            identity: REALIZATION_CLAIM_ID,
          },
          establishingProof: {
            kind: "proof",
            identity: REALIZATION_PROOF_ID,
          },
          corpusRoot: CORPUS_ROOT,
        },
      },
      manifestEdges: [
        {
          source: {
            kind: "certification_manifest",
            identity: CERTIFICATION_MANIFEST_ID,
          },
          target: { kind: "corpus_root", identity: CORPUS_ROOT },
          meaning: "manifest_binds_corpus_root",
        },
        {
          source: {
            kind: "certification_manifest",
            identity: CERTIFICATION_MANIFEST_ID,
          },
          target: objectReference,
          meaning: "manifest_binds_environment",
        },
        {
          source: {
            kind: "certification_manifest",
            identity: CERTIFICATION_MANIFEST_ID,
          },
          target: { kind: "proof", identity: REALIZATION_PROOF_ID },
          meaning: "manifest_binds_establishing_proof",
        },
        {
          source: {
            kind: "certification_manifest",
            identity: CERTIFICATION_MANIFEST_ID,
          },
          target: objectReference,
          meaning: "manifest_binds_mechanism",
        },
        {
          source: {
            kind: "certification_manifest",
            identity: CERTIFICATION_MANIFEST_ID,
          },
          target: { kind: "claim", identity: REALIZATION_CLAIM_ID },
          meaning: "manifest_binds_realization_claim",
        },
        {
          source: {
            kind: "certification_manifest",
            identity: CERTIFICATION_MANIFEST_ID,
          },
          target: { kind: "semantic_root", identity: SEMANTIC_ROOT_ID },
          meaning: "manifest_binds_semantic_root",
        },
        {
          source: {
            kind: "certification_manifest",
            identity: CERTIFICATION_MANIFEST_ID,
          },
          target: objectReference,
          meaning: "manifest_binds_solve_demand",
        },
        {
          source: {
            kind: "certification_manifest",
            identity: CERTIFICATION_MANIFEST_ID,
          },
          target: objectReference,
          meaning: "manifest_binds_source",
        },
        {
          source: {
            kind: "certification_manifest",
            identity: CERTIFICATION_MANIFEST_ID,
          },
          target: objectReference,
          meaning: "manifest_binds_target_profile",
        },
      ],
    },
  );
});
