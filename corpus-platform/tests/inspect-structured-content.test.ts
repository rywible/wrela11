import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";

const UNIQUENESS_PROOF_ID =
  "e2e7dcf686062e3c9ad3ff0a6b918f9d92b0b6663fd263f1bb5cf7889f4b3b2c";
const EMPTY_SET_OBJECT_ID =
  "6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032";
const REALIZATION_CLAIM_ID =
  "2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa";
const REALIZATION_PROOF_ID =
  "273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c";

const objectReference = {
  kind: "derived_object",
  identity: EMPTY_SET_OBJECT_ID,
} as const;
const objectTerm = {
  termKind: "derived_object_reference",
  reference: objectReference,
} as const;
const realizationFormula = {
  formulaKind: "equality",
  left: objectTerm,
  right: objectTerm,
} as const;
const realizationClaim = {
  nodeKind: "claim",
  dependencies: [objectReference],
  formula: realizationFormula,
} as const;

const bareRuleSequence = [
  "assumption",
  "universal_elimination",
  "assumption",
  "implication_elimination",
  "falsity_elimination",
  "implication_introduction",
  "assumption",
  "universal_elimination",
  "assumption",
  "implication_elimination",
  "falsity_elimination",
  "implication_introduction",
  "weakening",
  "weakening",
  "assumption",
  "implication_elimination",
  "implication_elimination",
  "implication_introduction",
  "universal_introduction",
  "assumption",
  "universal_elimination",
  "universal_elimination",
  "implication_elimination",
  "equality_symmetry",
  "implication_introduction",
  "universal_introduction",
  "assumption",
  "weakening",
  "weakening",
  "assumption",
  "implication_elimination",
  "implication_elimination",
  "implication_introduction",
  "assumption",
  "universal_elimination",
  "implication_elimination",
  "implication_introduction",
  "assumption",
  "implication_elimination",
  "implication_introduction",
  "universal_introduction",
  "assumption",
  "implication_elimination",
  "implication_introduction",
  "classical",
  "implication_introduction",
  "implication_introduction",
  "empty_set_axiom",
  "implication_elimination",
  "extensionality_axiom",
  "implication_elimination",
] as const;

test("inspection renders discriminated terms formulas nodes and Proof steps", async () => {
  const operations = await createFixtureCorpusOperations();
  const inspect = async (kind: "claim" | "proof" | "derived_object", identity: string) => {
    const response = await operations.invoke({
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      operation: "corpus_inspect",
      input: { generation: 1, kind, identity },
    });
    assert.ok("result" in response);
    return (response.result as { readonly canonicalContent: unknown })
      .canonicalContent;
  };
  const [claim, object, proof, bareProof] = await Promise.all([
    inspect("claim", REALIZATION_CLAIM_ID),
    inspect("derived_object", EMPTY_SET_OBJECT_ID),
    inspect("proof", REALIZATION_PROOF_ID),
    inspect("proof", UNIQUENESS_PROOF_ID),
  ]);
  const bare = bareProof as {
    readonly steps: readonly {
      readonly stepKind: string;
      readonly rule: string;
      readonly depth: number;
      readonly context: readonly unknown[];
      readonly conclusion: { readonly formulaKind: string };
    }[];
  };

  assert.deepEqual(
    {
      claim,
      object,
      proof,
      bareRuleSequence: bare.steps.map(({ rule }) => rule),
      bareStepsAreStructured: bare.steps.every(
        ({ stepKind, depth, context, conclusion }) =>
          stepKind === "proof_step" &&
          Number.isSafeInteger(depth) &&
          Array.isArray(context) &&
          typeof conclusion.formulaKind === "string",
      ),
      projectionsContainOpaqueBinary: [claim, object, proof, bareProof].some(
        (content) => JSON.stringify(content).includes('"encoding":"base64"'),
      ),
    },
    {
      claim: realizationClaim,
      object: {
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
      proof: {
        nodeKind: "proof",
        proofFormat: "corpus",
        claim: realizationClaim,
        steps: [
          {
            stepKind: "proof_step",
            stepIndex: 0,
            rule: "equality_reflexivity",
            depth: 0,
            context: [],
            conclusion: realizationFormula,
            term: objectTerm,
          },
        ],
      },
      bareRuleSequence,
      bareStepsAreStructured: true,
      projectionsContainOpaqueBinary: false,
    },
  );
});
