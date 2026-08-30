export const CORPUS_RECORD_KINDS = [
  "claim",
  "proof",
  "derived_object",
  "certification_manifest",
] as const;

export type CorpusRecordKind = (typeof CORPUS_RECORD_KINDS)[number];

export const CORPUS_IDENTITY_DOMAINS = {
  claim: "WRELA-CLAIM-ID-V1",
  proof: "WRELA-PROOF-ID-V1",
  derived_object: "WRELA-FORMAL-OBJECT-ID-V1",
  certification_manifest: "WRELA-CERTIFICATION-MANIFEST-ID-V1",
} as const satisfies Record<CorpusRecordKind, string>;

export type CorpusIdentityDomain =
  (typeof CORPUS_IDENTITY_DOMAINS)[CorpusRecordKind];

export interface CorpusRecordReference {
  readonly kind: CorpusRecordKind;
  readonly identity: string;
}

export type ClaimReference = CorpusRecordReference & { readonly kind: "claim" };
export type ProofReference = CorpusRecordReference & { readonly kind: "proof" };
export type FormalObjectReference = CorpusRecordReference & {
  readonly kind: "derived_object";
};

export interface CanonicalBytes {
  readonly mediaType:
    | "application/vnd.wrela.checker-contract-v1"
    | "application/vnd.wrela.checker-request-v1"
    | "application/vnd.wrela.certification-manifest-v1+json";
  readonly encoding: "base64";
  readonly byteLength: number;
  readonly data: string;
}

export type CheckerRequestBytes = CanonicalBytes & {
  readonly mediaType: "application/vnd.wrela.checker-request-v1";
};

export interface CorpusAdmissionLocation {
  readonly generation: number;
  readonly journalLeafIndex: number;
  readonly requestPath: readonly (string | number)[];
}

export interface DerivedObjectCertification {
  readonly certifiedObject: FormalObjectReference;
  readonly uniquenessClaim: ClaimReference;
  readonly establishingProofs: readonly ProofReference[];
  readonly admission: CorpusAdmissionLocation;
  readonly canonicalBytes: CanonicalBytes;
}

export interface CheckerReplayEnvelope {
  readonly requestKind: "checker_request";
  readonly checkerContract: { readonly id: string };
  readonly processProtocolVersion: string;
  readonly expectedAcceptance: {
    readonly claim: ClaimReference;
    readonly proof: ProofReference;
  };
  readonly canonicalRequest: CheckerRequestBytes;
}

export interface SolveDemandProjection {
  readonly projectionKind: "solve_demand";
  readonly formalObject: FormalObjectReference;
  readonly allowedBehavior: FormalObjectReference;
  readonly precondition: { readonly kind: "none" };
}

export interface MechanismProjection {
  readonly projectionKind: "mechanism";
  readonly formalObject: FormalObjectReference;
  readonly operationalBehavior: FormalObjectReference;
}

export interface TargetProfileProjection {
  readonly projectionKind: "target_profile";
  readonly formalObject: FormalObjectReference;
  readonly targetModel: FormalObjectReference;
  readonly abi: FormalObjectReference;
  readonly valueRepresentation: FormalObjectReference;
  readonly hostProfile: FormalObjectReference;
  readonly environmentalAssumptions: FormalObjectReference;
}

export interface EnvironmentProjection {
  readonly projectionKind: "environment";
  readonly formalObject: FormalObjectReference;
  readonly eventTrace: FormalObjectReference;
}

export interface RealizationProjection {
  readonly projectionKind: "realization";
  readonly formalClaim: ClaimReference;
  readonly establishingProof: ProofReference;
  readonly solveDemand: SolveDemandProjection;
  readonly mechanism: MechanismProjection;
  readonly targetProfile: TargetProfileProjection;
  readonly environment: EnvironmentProjection;
  readonly satisfaction: {
    readonly projectionKind: "exact_behavior_equality";
    readonly mechanismBehavior: FormalObjectReference;
    readonly allowedBehavior: FormalObjectReference;
  };
}

export interface CertificationManifestContent {
  readonly nodeKind: "certification_manifest";
  readonly schema: "wrela-certification-manifest-v1";
  readonly source: CorpusRecordReference;
  readonly semanticRoot: {
    readonly manifestVersion: string;
    readonly identity: string;
  };
  readonly solveDemand: FormalObjectReference;
  readonly targetProfile: FormalObjectReference;
  readonly environment: FormalObjectReference;
  readonly mechanism: FormalObjectReference;
  readonly realizationClaim: ClaimReference;
  readonly establishingProof: ProofReference;
  readonly corpusRoot: string;
}

export type CanonicalTermProjection =
  | {
      readonly termKind: "bound_variable";
      readonly index: number;
    }
  | {
      readonly termKind: "derived_object_reference";
      readonly reference: FormalObjectReference;
    };

export type CanonicalFormulaProjection =
  | {
      readonly formulaKind: "membership";
      readonly element: CanonicalTermProjection;
      readonly set: CanonicalTermProjection;
    }
  | {
      readonly formulaKind: "equality";
      readonly left: CanonicalTermProjection;
      readonly right: CanonicalTermProjection;
    }
  | { readonly formulaKind: "falsity" }
  | {
      readonly formulaKind: "implication";
      readonly antecedent: CanonicalFormulaProjection;
      readonly consequent: CanonicalFormulaProjection;
    }
  | {
      readonly formulaKind: "universal";
      readonly body: CanonicalFormulaProjection;
    };

interface CanonicalProofStepBase {
  readonly stepKind: "proof_step";
  readonly stepIndex: number;
  readonly depth: number;
  readonly context: readonly CanonicalFormulaProjection[];
  readonly conclusion: CanonicalFormulaProjection;
}

export type CanonicalProofStepProjection = CanonicalProofStepBase &
  (
    | { readonly rule: "assumption"; readonly contextIndex: number }
    | {
        readonly rule: "weakening";
        readonly premise: number;
        readonly insertionIndex: number;
        readonly insertedFormula: CanonicalFormulaProjection;
      }
    | {
        readonly rule: "contraction";
        readonly premise: number;
        readonly adjacentIndex: number;
      }
    | {
        readonly rule: "exchange";
        readonly premise: number;
        readonly adjacentIndex: number;
      }
    | { readonly rule: "falsity_elimination"; readonly premise: number }
    | { readonly rule: "implication_introduction"; readonly premise: number }
    | {
        readonly rule: "implication_elimination";
        readonly majorPremise: number;
        readonly minorPremise: number;
      }
    | { readonly rule: "classical"; readonly premise: number }
    | { readonly rule: "universal_introduction"; readonly premise: number }
    | {
        readonly rule: "universal_elimination";
        readonly premise: number;
        readonly term: CanonicalTermProjection;
      }
    | {
        readonly rule: "equality_reflexivity";
        readonly term: CanonicalTermProjection;
      }
    | { readonly rule: "equality_symmetry"; readonly premise: number }
    | {
        readonly rule: "equality_transitivity";
        readonly leftPremise: number;
        readonly rightPremise: number;
      }
    | {
        readonly rule: "equality_substitution";
        readonly equalityPremise: number;
        readonly predicatePremise: number;
        readonly template: CanonicalFormulaProjection;
      }
    | {
        readonly rule:
          | "extensionality_axiom"
          | "empty_set_axiom"
          | "pairing_axiom"
          | "union_axiom"
          | "power_set_axiom"
          | "infinity_axiom"
          | "foundation_axiom";
      }
    | {
        readonly rule: "separation_schema" | "replacement_schema";
        readonly parameterCount: number;
        readonly template: CanonicalFormulaProjection;
      }
    | {
        readonly rule: "accepted_claim";
        readonly claim: ClaimReference;
      }
  );

export interface CanonicalClaimNodeProjection {
  readonly nodeKind: "claim";
  readonly dependencies: readonly CorpusRecordReference[];
  readonly formula: CanonicalFormulaProjection;
}

export interface CanonicalDerivedObjectNodeProjection {
  readonly nodeKind: "derived_object";
  readonly dependencies: readonly CorpusRecordReference[];
  readonly characterization: CanonicalFormulaProjection;
}

export type CanonicalProofNodeProjection =
  | {
      readonly nodeKind: "proof";
      readonly proofFormat: "bare";
      readonly conclusion: CanonicalFormulaProjection;
      readonly steps: readonly CanonicalProofStepProjection[];
    }
  | {
      readonly nodeKind: "proof";
      readonly proofFormat: "corpus";
      readonly claim: CanonicalClaimNodeProjection;
      readonly steps: readonly CanonicalProofStepProjection[];
    };

export type CanonicalNodeProjection =
  | CanonicalClaimNodeProjection
  | CanonicalDerivedObjectNodeProjection
  | CanonicalProofNodeProjection
  | CertificationManifestContent;

export type CorpusExternalReference =
  | { readonly kind: "semantic_root"; readonly identity: string }
  | { readonly kind: "corpus_root"; readonly identity: string };

export type CorpusGraphReference =
  | CorpusRecordReference
  | CorpusExternalReference;

export type CorpusGraphEdgeMeaning =
  | "declares_claim_dependency"
  | "declares_derived_object_dependency"
  | "proof_establishes_claim"
  | "derived_object_certified_by_uniqueness_claim"
  | "manifest_binds_source"
  | "manifest_binds_semantic_root"
  | "manifest_binds_solve_demand"
  | "manifest_binds_target_profile"
  | "manifest_binds_environment"
  | "manifest_binds_mechanism"
  | "manifest_binds_realization_claim"
  | "manifest_binds_establishing_proof"
  | "manifest_binds_corpus_root";

export interface CorpusGraphEdge {
  readonly source: CorpusRecordReference;
  readonly target: CorpusGraphReference;
  readonly meaning: CorpusGraphEdgeMeaning;
  readonly contributesToSourceIdentity: boolean;
}

export interface CorpusRecordIndex {
  readonly byReference: Readonly<
    Record<string, CorpusInspectionRecord | undefined>
  >;
  readonly kindsByIdentity: Readonly<
    Record<string, readonly CorpusRecordKind[] | undefined>
  >;
}

export interface CorpusGraphAdjacencyIndex {
  readonly upstream: Readonly<
    Record<string, readonly CorpusGraphEdge[] | undefined>
  >;
  readonly downstream: Readonly<
    Record<string, readonly CorpusGraphEdge[] | undefined>
  >;
}

export interface CorpusInspectionRecord extends CorpusRecordReference {
  readonly canonicalContent: CanonicalNodeProjection;
  readonly canonicalBytes: CanonicalBytes;
  readonly admission?: CorpusAdmissionLocation;
  readonly declaredDependencies: readonly CorpusRecordReference[];
  readonly establishingProofs: readonly CorpusRecordReference[];
  readonly establishes?: CorpusRecordReference;
  readonly certification?: DerivedObjectCertification;
  readonly realization?: RealizationProjection;
  readonly replay?: CheckerReplayEnvelope;
  readonly publication?: {
    readonly kind: "certification_manifest";
    readonly generation: number;
    readonly manifestIndex: number;
  };
}

export interface CorpusInspectionSnapshot {
  readonly generation: number;
  readonly corpusRoot: string;
  readonly records: readonly CorpusInspectionRecord[];
  readonly recordIndex: CorpusRecordIndex;
  readonly graphIndex: CorpusGraphAdjacencyIndex;
}
