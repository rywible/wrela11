import type {
  CanonicalClaimNodeProjection,
  CanonicalDerivedObjectNodeProjection,
  CanonicalFormulaProjection,
  CanonicalProofNodeProjection,
  CanonicalProofStepProjection,
  CanonicalTermProjection,
  CorpusRecordReference,
} from "../corpus-record.ts";

type DerivedObjectReference = CorpusRecordReference & {
  readonly kind: "derived_object";
};
type StepInput<T> = T extends unknown
  ? Omit<T, "stepKind" | "stepIndex">
  : never;
type CanonicalProofStepInput = StepInput<CanonicalProofStepProjection>;

const boundVariable = (index: number): CanonicalTermProjection => ({
  termKind: "bound_variable",
  index,
});

const objectTerm = (
  reference: DerivedObjectReference,
): CanonicalTermProjection => ({
  termKind: "derived_object_reference",
  reference,
});

const membership = (
  element: CanonicalTermProjection,
  set: CanonicalTermProjection,
): CanonicalFormulaProjection => ({
  formulaKind: "membership",
  element,
  set,
});

const equality = (
  left: CanonicalTermProjection,
  right: CanonicalTermProjection,
): CanonicalFormulaProjection => ({
  formulaKind: "equality",
  left,
  right,
});

const falsity = (): CanonicalFormulaProjection => ({
  formulaKind: "falsity",
});

const implication = (
  antecedent: CanonicalFormulaProjection,
  consequent: CanonicalFormulaProjection,
): CanonicalFormulaProjection => ({
  formulaKind: "implication",
  antecedent,
  consequent,
});

const universal = (
  body: CanonicalFormulaProjection,
): CanonicalFormulaProjection => ({
  formulaKind: "universal",
  body,
});

const negation = (formula: CanonicalFormulaProjection) =>
  implication(formula, falsity());

const conjunction = (
  left: CanonicalFormulaProjection,
  right: CanonicalFormulaProjection,
) => negation(implication(left, negation(right)));

const equivalence = (
  left: CanonicalFormulaProjection,
  right: CanonicalFormulaProjection,
) => conjunction(implication(left, right), implication(right, left));

const existential = (body: CanonicalFormulaProjection) =>
  negation(universal(negation(body)));

function exactUnique(characterization: CanonicalFormulaProjection) {
  return existential(
    conjunction(
      characterization,
      universal(
        implication(
          characterization,
          equality(boundVariable(0), boundVariable(1)),
        ),
      ),
    ),
  );
}

function liftTerm(
  term: CanonicalTermProjection,
  amount: number,
  cutoff: number,
): CanonicalTermProjection {
  if (term.termKind === "derived_object_reference") {
    return term;
  }
  return boundVariable(term.index < cutoff ? term.index : term.index + amount);
}

function liftFormula(
  formula: CanonicalFormulaProjection,
  amount: number,
  cutoff = 0,
): CanonicalFormulaProjection {
  switch (formula.formulaKind) {
    case "membership":
      return membership(
        liftTerm(formula.element, amount, cutoff),
        liftTerm(formula.set, amount, cutoff),
      );
    case "equality":
      return equality(
        liftTerm(formula.left, amount, cutoff),
        liftTerm(formula.right, amount, cutoff),
      );
    case "falsity":
      return falsity();
    case "implication":
      return implication(
        liftFormula(formula.antecedent, amount, cutoff),
        liftFormula(formula.consequent, amount, cutoff),
      );
    case "universal":
      return universal(liftFormula(formula.body, amount, cutoff + 1));
  }
}

class ProjectionTape {
  readonly steps: CanonicalProofStepProjection[] = [];

  add(step: CanonicalProofStepInput): number {
    const stepIndex = this.steps.length;
    this.steps.push({
      stepKind: "proof_step",
      stepIndex,
      ...step,
    } as CanonicalProofStepProjection);
    return stepIndex;
  }

  assume(
    depth: number,
    context: readonly CanonicalFormulaProjection[],
    contextIndex: number,
  ) {
    const conclusion = context[contextIndex];
    if (conclusion === undefined) {
      throw new Error("fixture assumption index is out of range");
    }
    return this.add({
      rule: "assumption",
      depth,
      context,
      conclusion,
      contextIndex,
    });
  }

  weakenEnd(
    premise: number,
    depth: number,
    context: readonly CanonicalFormulaProjection[],
    conclusion: CanonicalFormulaProjection,
    insertedFormula: CanonicalFormulaProjection,
  ) {
    return this.add({
      rule: "weakening",
      depth,
      context: [...context, insertedFormula],
      conclusion,
      premise,
      insertionIndex: context.length,
      insertedFormula,
    });
  }

  introduceImplication(
    premise: number,
    depth: number,
    context: readonly CanonicalFormulaProjection[],
    antecedent: CanonicalFormulaProjection,
    consequent: CanonicalFormulaProjection,
  ) {
    return this.add({
      rule: "implication_introduction",
      depth,
      context,
      conclusion: implication(antecedent, consequent),
      premise,
    });
  }

  eliminateImplication(
    majorPremise: number,
    minorPremise: number,
    depth: number,
    context: readonly CanonicalFormulaProjection[],
    conclusion: CanonicalFormulaProjection,
  ) {
    return this.add({
      rule: "implication_elimination",
      depth,
      context,
      conclusion,
      majorPremise,
      minorPremise,
    });
  }

  introduceUniversal(
    premise: number,
    depth: number,
    context: readonly CanonicalFormulaProjection[],
    body: CanonicalFormulaProjection,
  ) {
    return this.add({
      rule: "universal_introduction",
      depth,
      context,
      conclusion: universal(body),
      premise,
    });
  }

  eliminateUniversal(
    premise: number,
    depth: number,
    context: readonly CanonicalFormulaProjection[],
    conclusion: CanonicalFormulaProjection,
    term: CanonicalTermProjection,
  ) {
    return this.add({
      rule: "universal_elimination",
      depth,
      context,
      conclusion,
      premise,
      term,
    });
  }
}

function emptySetUniquenessSteps(
  characterization: CanonicalFormulaProjection,
): readonly CanonicalProofStepProjection[] {
  const tape = new ProjectionTape();
  const goal = exactUnique(characterization);
  const extensionality = universal(
    universal(
      implication(
        universal(
          equivalence(
            membership(boundVariable(0), boundVariable(2)),
            membership(boundVariable(0), boundVariable(1)),
          ),
        ),
        equality(boundVariable(1), boundVariable(0)),
      ),
    ),
  );
  const emptyExists = existential(characterization);
  const goalImpliesFalse = implication(goal, falsity());
  const foundationContext = [emptyExists, extensionality, goalImpliesFalse];
  const emptyAtX = characterization;
  const noWitness = universal(
    implication(
      conjunction(
        emptyAtX,
        universal(
          implication(
            emptyAtX,
            equality(boundVariable(0), boundVariable(1)),
          ),
        ),
      ),
      falsity(),
    ),
  );
  const witnessContext = [...foundationContext, emptyAtX];
  const noWitnessContext = [...witnessContext, noWitness];
  const otherEmptyContext = [
    ...noWitnessContext.map((formula) => liftFormula(formula, 1)),
    emptyAtX,
  ];
  const elementContext = otherEmptyContext.map((formula) =>
    liftFormula(formula, 1),
  );
  const elementInX = membership(boundVariable(0), boundVariable(2));
  const elementInY = membership(boundVariable(0), boundVariable(1));
  const notElementInX = negation(elementInX);
  const notElementInY = negation(elementInY);

  const assumeElementInXContext = [...elementContext, elementInX];
  const emptyX = tape.assume(3, assumeElementInXContext, 3);
  const notInX = tape.eliminateUniversal(
    emptyX,
    3,
    assumeElementInXContext,
    notElementInX,
    boundVariable(0),
  );
  const inX = tape.assume(
    3,
    assumeElementInXContext,
    assumeElementInXContext.length - 1,
  );
  const contradictionFromX = tape.eliminateImplication(
    notInX,
    inX,
    3,
    assumeElementInXContext,
    falsity(),
  );
  const inYFromFalse = tape.add({
    rule: "falsity_elimination",
    depth: 3,
    context: assumeElementInXContext,
    conclusion: elementInY,
    premise: contradictionFromX,
  });
  const xMembershipImpliesY = tape.introduceImplication(
    inYFromFalse,
    3,
    elementContext,
    elementInX,
    elementInY,
  );

  const assumeElementInYContext = [...elementContext, elementInY];
  const emptyY = tape.assume(3, assumeElementInYContext, 5);
  const notInY = tape.eliminateUniversal(
    emptyY,
    3,
    assumeElementInYContext,
    notElementInY,
    boundVariable(0),
  );
  const inY = tape.assume(
    3,
    assumeElementInYContext,
    assumeElementInYContext.length - 1,
  );
  const contradictionFromY = tape.eliminateImplication(
    notInY,
    inY,
    3,
    assumeElementInYContext,
    falsity(),
  );
  const inXFromFalse = tape.add({
    rule: "falsity_elimination",
    depth: 3,
    context: assumeElementInYContext,
    conclusion: elementInX,
    premise: contradictionFromY,
  });
  const yMembershipImpliesX = tape.introduceImplication(
    inXFromFalse,
    3,
    elementContext,
    elementInY,
    elementInX,
  );

  const forward = implication(elementInX, elementInY);
  const reverse = implication(elementInY, elementInX);
  const equivalenceDenial = implication(forward, negation(reverse));
  const denialContext = [...elementContext, equivalenceDenial];
  const forwardWeakened = tape.weakenEnd(
    xMembershipImpliesY,
    3,
    elementContext,
    forward,
    equivalenceDenial,
  );
  const reverseWeakened = tape.weakenEnd(
    yMembershipImpliesX,
    3,
    elementContext,
    reverse,
    equivalenceDenial,
  );
  const denialAssumption = tape.assume(
    3,
    denialContext,
    denialContext.length - 1,
  );
  const reverseDenial = tape.eliminateImplication(
    denialAssumption,
    forwardWeakened,
    3,
    denialContext,
    negation(reverse),
  );
  const equivalenceContradiction = tape.eliminateImplication(
    reverseDenial,
    reverseWeakened,
    3,
    denialContext,
    falsity(),
  );
  const membershipEquivalence = equivalence(elementInX, elementInY);
  const equivalenceProof = tape.introduceImplication(
    equivalenceContradiction,
    3,
    elementContext,
    equivalenceDenial,
    falsity(),
  );
  const allElementsEquivalent = tape.introduceUniversal(
    equivalenceProof,
    2,
    otherEmptyContext,
    membershipEquivalence,
  );

  const extensionalityAssumption = tape.assume(2, otherEmptyContext, 1);
  const afterX = universal(
    implication(
      universal(
        equivalence(
          membership(boundVariable(0), boundVariable(3)),
          membership(boundVariable(0), boundVariable(1)),
        ),
      ),
      equality(boundVariable(2), boundVariable(0)),
    ),
  );
  const extensionalityAtX = tape.eliminateUniversal(
    extensionalityAssumption,
    2,
    otherEmptyContext,
    afterX,
    boundVariable(1),
  );
  const extensionalityAtXyFormula = implication(
    universal(equivalence(elementInX, elementInY)),
    equality(boundVariable(1), boundVariable(0)),
  );
  const extensionalityAtXy = tape.eliminateUniversal(
    extensionalityAtX,
    2,
    otherEmptyContext,
    extensionalityAtXyFormula,
    boundVariable(0),
  );
  const xEqualsY = tape.eliminateImplication(
    extensionalityAtXy,
    allElementsEquivalent,
    2,
    otherEmptyContext,
    equality(boundVariable(1), boundVariable(0)),
  );
  const yEqualsX = tape.add({
    rule: "equality_symmetry",
    depth: 2,
    context: otherEmptyContext,
    conclusion: equality(boundVariable(0), boundVariable(1)),
    premise: xEqualsY,
  });
  const liftedNoWitnessContext = noWitnessContext.map((formula) =>
    liftFormula(formula, 1),
  );
  const emptyYImpliesEquality = tape.introduceImplication(
    yEqualsX,
    2,
    liftedNoWitnessContext,
    emptyAtX,
    equality(boundVariable(0), boundVariable(1)),
  );
  const uniqueWitness = universal(
    implication(
      emptyAtX,
      equality(boundVariable(0), boundVariable(1)),
    ),
  );
  const uniquenessProof = tape.introduceUniversal(
    emptyYImpliesEquality,
    1,
    noWitnessContext,
    implication(
      emptyAtX,
      equality(boundVariable(0), boundVariable(1)),
    ),
  );

  const conjunctionDenial = implication(emptyAtX, negation(uniqueWitness));
  const conjunctionContext = [...noWitnessContext, conjunctionDenial];
  const emptyXAssumption = tape.assume(1, noWitnessContext, 3);
  const emptyXWeakened = tape.weakenEnd(
    emptyXAssumption,
    1,
    noWitnessContext,
    emptyAtX,
    conjunctionDenial,
  );
  const uniquenessWeakened = tape.weakenEnd(
    uniquenessProof,
    1,
    noWitnessContext,
    uniqueWitness,
    conjunctionDenial,
  );
  const conjunctionDenialAssumption = tape.assume(
    1,
    conjunctionContext,
    conjunctionContext.length - 1,
  );
  const uniquenessDenial = tape.eliminateImplication(
    conjunctionDenialAssumption,
    emptyXWeakened,
    1,
    conjunctionContext,
    negation(uniqueWitness),
  );
  const conjunctionContradiction = tape.eliminateImplication(
    uniquenessDenial,
    uniquenessWeakened,
    1,
    conjunctionContext,
    falsity(),
  );
  const witnessAndUnique = conjunction(emptyAtX, uniqueWitness);
  const witnessAndUniqueProof = tape.introduceImplication(
    conjunctionContradiction,
    1,
    noWitnessContext,
    conjunctionDenial,
    falsity(),
  );
  const noWitnessAssumption = tape.assume(1, noWitnessContext, 4);
  const witnessDenial = tape.eliminateUniversal(
    noWitnessAssumption,
    1,
    noWitnessContext,
    negation(witnessAndUnique),
    boundVariable(0),
  );
  const witnessContradiction = tape.eliminateImplication(
    witnessDenial,
    witnessAndUniqueProof,
    1,
    noWitnessContext,
    falsity(),
  );
  const goalFromWitness = tape.introduceImplication(
    witnessContradiction,
    1,
    witnessContext,
    noWitness,
    falsity(),
  );
  const negatedGoalAssumption = tape.assume(1, witnessContext, 2);
  const falseFromWitness = tape.eliminateImplication(
    negatedGoalAssumption,
    goalFromWitness,
    1,
    witnessContext,
    falsity(),
  );
  const emptyXImpliesFalse = tape.introduceImplication(
    falseFromWitness,
    1,
    foundationContext,
    emptyAtX,
    falsity(),
  );
  const everyEmptyCandidateFalse = tape.introduceUniversal(
    emptyXImpliesFalse,
    0,
    foundationContext,
    implication(emptyAtX, falsity()),
  );
  const emptyExistsAssumption = tape.assume(0, foundationContext, 0);
  const foundationContradiction = tape.eliminateImplication(
    emptyExistsAssumption,
    everyEmptyCandidateFalse,
    0,
    foundationContext,
    falsity(),
  );
  const doubleNegatedGoal = tape.introduceImplication(
    foundationContradiction,
    0,
    [emptyExists, extensionality],
    goalImpliesFalse,
    falsity(),
  );
  const goalUnderFoundation = tape.add({
    rule: "classical",
    depth: 0,
    context: [emptyExists, extensionality],
    conclusion: goal,
    premise: doubleNegatedGoal,
  });
  const extensionalityImpliesGoal = tape.introduceImplication(
    goalUnderFoundation,
    0,
    [emptyExists],
    extensionality,
    goal,
  );
  const foundationImpliesGoal = tape.introduceImplication(
    extensionalityImpliesGoal,
    0,
    [],
    emptyExists,
    implication(extensionality, goal),
  );
  const emptySetAxiom = tape.add({
    rule: "empty_set_axiom",
    depth: 0,
    context: [],
    conclusion: emptyExists,
  });
  const goalFromExtensionality = tape.eliminateImplication(
    foundationImpliesGoal,
    emptySetAxiom,
    0,
    [],
    implication(extensionality, goal),
  );
  const extensionalityAxiom = tape.add({
    rule: "extensionality_axiom",
    depth: 0,
    context: [],
    conclusion: extensionality,
  });
  tape.eliminateImplication(
    goalFromExtensionality,
    extensionalityAxiom,
    0,
    [],
    goal,
  );

  return tape.steps;
}

export function createCanonicalFixtureProjections(
  emptySetObject: DerivedObjectReference,
): {
  readonly uniquenessClaim: CanonicalClaimNodeProjection;
  readonly uniquenessProof: CanonicalProofNodeProjection;
  readonly emptySetObject: CanonicalDerivedObjectNodeProjection;
  readonly realizationClaim: CanonicalClaimNodeProjection;
  readonly realizationProof: CanonicalProofNodeProjection;
} {
  const emptyCharacterization = universal(
    negation(membership(boundVariable(0), boundVariable(1))),
  );
  const uniquenessFormula = exactUnique(emptyCharacterization);
  const realizationTerm = objectTerm(emptySetObject);
  const realizationFormula = equality(realizationTerm, realizationTerm);
  const realizationClaim: CanonicalClaimNodeProjection = {
    nodeKind: "claim",
    dependencies: [emptySetObject],
    formula: realizationFormula,
  };

  return {
    uniquenessClaim: {
      nodeKind: "claim",
      dependencies: [],
      formula: uniquenessFormula,
    },
    uniquenessProof: {
      nodeKind: "proof",
      proofFormat: "bare",
      conclusion: uniquenessFormula,
      steps: emptySetUniquenessSteps(emptyCharacterization),
    },
    emptySetObject: {
      nodeKind: "derived_object",
      dependencies: [],
      characterization: emptyCharacterization,
    },
    realizationClaim,
    realizationProof: {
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
          term: realizationTerm,
        },
      ],
    },
  };
}
