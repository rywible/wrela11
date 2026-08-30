import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
  type CanonicalClaimNodeProjection,
  type CanonicalProofNodeProjection,
  type CorpusInspectResult,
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
const CORPUS_ROOT =
  "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f";

async function inspect(kind: string, identity: string) {
  const operations = await createFixtureCorpusOperations();
  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_inspect",
    input: { generation: 1, kind, identity },
  });
  assert.ok("result" in response);
  return response;
}

test("core inspection returns the exact canonical Realization Claim at a snapshot", async () => {
  const response = await inspect("claim", REALIZATION_CLAIM_ID);
  const result = response.result as CorpusInspectResult;
  assert.ok(result.realization);

  assert.deepEqual(
    {
      envelope: {
        outcome: response.outcome,
        stage: response.stage,
        observedCorpusRoot: response.observedCorpusRoot,
      },
      identity: [result.recordKind, result.identity, result.computedIdentity],
      canonicalContent: result.canonicalContent,
      canonicalBytes: result.canonicalBytes,
      location: result.admission,
      dependencies: result.declaredDependencies,
      proofs: result.establishingProofs,
      realizationRefs: {
        claim: result.realization.formalClaim,
        proof: result.realization.establishingProof,
        demand: result.realization.solveDemand.formalObject,
        mechanism: result.realization.mechanism.formalObject,
        profile: result.realization.targetProfile.formalObject,
        environment: result.realization.environment.formalObject,
      },
    },
    {
      envelope: {
        outcome: { kind: "success", code: "ok" },
        stage: "complete",
        observedCorpusRoot: CORPUS_ROOT,
      },
      identity: ["claim", REALIZATION_CLAIM_ID, REALIZATION_CLAIM_ID],
      canonicalContent: {
        nodeKind: "claim",
        dependencies: [
          { kind: "derived_object", identity: EMPTY_SET_OBJECT_ID },
        ],
        formula: {
          formulaKind: "equality",
          left: {
            termKind: "derived_object_reference",
            reference: { kind: "derived_object", identity: EMPTY_SET_OBJECT_ID },
          },
          right: {
            termKind: "derived_object_reference",
            reference: { kind: "derived_object", identity: EMPTY_SET_OBJECT_ID },
          },
        },
      },
      canonicalBytes: {
        mediaType: "application/vnd.wrela.checker-contract-v1",
        encoding: "base64",
        byteLength: 121,
        data: "MAAAAHQAAAABAmqMtNYeLQi742bWaoeqwVW6Lx+tosmJTtfaegH0qpAyAwAAAEoHAAAAIGqMtNYeLQi742bWaoeqwVW6Lx+tosmJTtfaegH0qpAyBwAAACBqjLTWHi0Iu+Nm1mqHqsFVui8fraLJiU7X2noB9KqQMg==",
      },
      location: {
        generation: 1,
        journalLeafIndex: 0,
        requestPath: ["candidate_proof", "claim"],
      },
      dependencies: [
        { kind: "derived_object", identity: EMPTY_SET_OBJECT_ID },
      ],
      proofs: [{ kind: "proof", identity: REALIZATION_PROOF_ID }],
      realizationRefs: {
        claim: { kind: "claim", identity: REALIZATION_CLAIM_ID },
        proof: { kind: "proof", identity: REALIZATION_PROOF_ID },
        demand: { kind: "derived_object", identity: EMPTY_SET_OBJECT_ID },
        mechanism: { kind: "derived_object", identity: EMPTY_SET_OBJECT_ID },
        profile: { kind: "derived_object", identity: EMPTY_SET_OBJECT_ID },
        environment: { kind: "derived_object", identity: EMPTY_SET_OBJECT_ID },
      },
    },
  );
});

test("core inspection keeps Derived Object certification separate from formal identity", async () => {
  const response = await inspect("derived_object", EMPTY_SET_OBJECT_ID);
  const result = response.result as CorpusInspectResult;

  assert.deepEqual(
    {
      identity: [result.recordKind, result.identity, result.computedIdentity],
      canonicalContent: result.canonicalContent,
      canonicalBytes: result.canonicalBytes,
      certification: result.certification,
    },
    {
      identity: [
        "derived_object",
        EMPTY_SET_OBJECT_ID,
        EMPTY_SET_OBJECT_ID,
      ],
      canonicalContent: {
        nodeKind: "derived_object",
        dependencies: [],
        characterization: {
          formulaKind: "universal",
          body: {
            formulaKind: "implication",
            antecedent: {
              formulaKind: "membership",
              element: { termKind: "bound_variable", index: 0 },
              set: { termKind: "bound_variable", index: 1 },
            },
            consequent: { formulaKind: "falsity" },
          },
        },
      },
      canonicalBytes: {
        mediaType: "application/vnd.wrela.checker-contract-v1",
        encoding: "base64",
        byteLength: 47,
        data: "MQAAACoAAAAABgAAACEFAAAAHAIAAAASAQAAAAQAAAAAAQAAAAQAAAABBAAAAAA=",
      },
      certification: {
        certifiedObject: {
          kind: "derived_object",
          identity: EMPTY_SET_OBJECT_ID,
        },
        uniquenessClaim: { kind: "claim", identity: UNIQUENESS_CLAIM_ID },
        establishingProofs: [
          { kind: "proof", identity: UNIQUENESS_PROOF_ID },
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
  );
});

test("core inspection represents a Corpus Proof through its embedded exact Claim", async () => {
  const response = await inspect("proof", REALIZATION_PROOF_ID);
  const result = response.result as CorpusInspectResult;
  assert.ok(result.replay);
  const content = result.canonicalContent as CanonicalProofNodeProjection;
  assert.equal(content.proofFormat, "corpus");
  if (content.proofFormat !== "corpus") {
    assert.fail("expected a Corpus Proof projection");
  }

  assert.deepEqual(
    {
      identity: [result.recordKind, result.identity, result.computedIdentity],
      claim: content.claim,
      rules: content.steps.map(({ rule }) => rule),
      establishes: result.establishes,
      nodeBytes: {
        mediaType: result.canonicalBytes.mediaType,
        encoding: result.canonicalBytes.encoding,
        byteLength: result.canonicalBytes.byteLength,
      },
      replayRequestKind: result.replay.requestKind,
    },
    {
      identity: ["proof", REALIZATION_PROOF_ID, REALIZATION_PROOF_ID],
      claim: {
        nodeKind: "claim",
        dependencies: [
          { kind: "derived_object", identity: EMPTY_SET_OBJECT_ID },
        ],
        formula: {
          formulaKind: "equality",
          left: {
            termKind: "derived_object_reference",
            reference: { kind: "derived_object", identity: EMPTY_SET_OBJECT_ID },
          },
          right: {
            termKind: "derived_object_reference",
            reference: { kind: "derived_object", identity: EMPTY_SET_OBJECT_ID },
          },
        },
      },
      rules: ["equality_reflexivity"],
      establishes: { kind: "claim", identity: REALIZATION_CLAIM_ID },
      nodeBytes: {
        mediaType: "application/vnd.wrela.checker-contract-v1",
        encoding: "base64",
        byteLength: 259,
      },
      replayRequestKind: "checker_request",
    },
  );
});

test("the uniqueness Claim named by a certification remains directly inspectable", async () => {
  const response = await inspect("claim", UNIQUENESS_CLAIM_ID);
  const result = response.result as CorpusInspectResult;
  const content = result.canonicalContent as CanonicalClaimNodeProjection;

  assert.deepEqual(
    {
      identity: [result.recordKind, result.identity, result.computedIdentity],
      nodeKind: content.nodeKind,
      dependencies: content.dependencies,
      formulaShape: [
        content.formula.formulaKind,
        content.formula.formulaKind === "implication"
          ? content.formula.antecedent.formulaKind
          : null,
      ],
      proofs: result.establishingProofs,
      canonicalByteLength: result.canonicalBytes.byteLength,
    },
    {
      identity: ["claim", UNIQUENESS_CLAIM_ID, UNIQUENESS_CLAIM_ID],
      nodeKind: "claim",
      dependencies: [],
      formulaShape: ["implication", "universal"],
      proofs: [{ kind: "proof", identity: UNIQUENESS_PROOF_ID }],
      canonicalByteLength: 168,
    },
  );
});

test("the certification's complete establishing Proof bytes and steps are inspectable", async () => {
  const claimResponse = await inspect("claim", UNIQUENESS_CLAIM_ID);
  const proofResponse = await inspect("proof", UNIQUENESS_PROOF_ID);
  const claim = (claimResponse.result as CorpusInspectResult)
    .canonicalContent as CanonicalClaimNodeProjection;
  const result = proofResponse.result as CorpusInspectResult;
  const proof = result.canonicalContent as CanonicalProofNodeProjection;
  assert.equal(proof.proofFormat, "bare");
  if (proof.proofFormat !== "bare") {
    assert.fail("expected a bare Proof projection");
  }
  const decoded = Buffer.from(result.canonicalBytes.data, "base64");

  assert.deepEqual(
    {
      identity: [result.recordKind, result.identity, result.computedIdentity],
      conclusionMatchesClaim: proof.conclusion,
      stepCount: proof.steps.length,
      finalRule: proof.steps.at(-1)?.rule,
      establishes: result.establishes,
      bytes: {
        declared: result.canonicalBytes.byteLength,
        decoded: decoded.byteLength,
        markerAndVersion: decoded.subarray(0, 7).toString("hex"),
      },
    },
    {
      identity: ["proof", UNIQUENESS_PROOF_ID, UNIQUENESS_PROOF_ID],
      conclusionMatchesClaim: claim.formula,
      stepCount: 51,
      finalRule: "implication_elimination",
      establishes: { kind: "claim", identity: UNIQUENESS_CLAIM_ID },
      bytes: {
        declared: 33_291,
        decoded: 33_291,
        markerAndVersion: "57525046000101",
      },
    },
  );
});
