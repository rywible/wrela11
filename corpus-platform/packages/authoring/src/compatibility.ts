import {
  isJsonRecord,
  type CompatibilityDiagnosticCode,
} from "../../protocol/src/index.ts";

import type {
  CompatibilitySelections,
  CorpusState,
  SemanticRootContext,
} from "./state.ts";

export interface WriteCompatibilityRequirement {
  readonly searchOverlaySchema: "required" | "not_applicable";
}

export interface WriteCompatibilityFailure {
  readonly code: CompatibilityDiagnosticCode;
  readonly path: readonly (string | number)[];
  readonly expected: string;
  readonly actual: unknown;
  readonly explanation: string;
}

export interface CompatibilityTrace {
  readonly checkerContract: {
    readonly id: string;
    readonly selectedBy: CompatibilitySelections["checkerContract"];
  };
  readonly authoringProtocol: {
    readonly version: string;
    readonly selectedBy: CompatibilitySelections["authoringProtocol"];
  };
  readonly semanticRootManifest: {
    readonly version: string;
    readonly selectedBy: CompatibilitySelections["semanticRootManifest"];
  };
  readonly searchOverlay: {
    readonly schema: string;
    readonly selectedBy: CompatibilitySelections["searchOverlay"];
  };
  readonly semanticRoot: {
    readonly root: string;
    readonly availability: SemanticRootContext["availability"];
    readonly endorsement: SemanticRootContext["endorsement"];
  };
}

export function checkWriteCompatibility(
  state: CorpusState,
  requirement: WriteCompatibilityRequirement,
  value: unknown,
): WriteCompatibilityFailure | null {
  if (!isJsonRecord(value)) {
    return {
      code: "invalid_write_preconditions",
      path: ["writePreconditions"],
      expected: "object",
      actual: value,
      explanation: "A write must declare its compatibility preconditions.",
    };
  }

  // Corpus Root movement is handled by live-state rechecking, not migration or
  // a compatibility veto, so it deliberately does not appear in this list.
  const requiredFields = [
    "checkerContractId",
    "foundationRoot",
    "semanticRootManifestVersion",
    "semanticRoot",
    ...(requirement.searchOverlaySchema === "required"
      ? (["searchOverlaySchema"] as const)
      : []),
  ] as const;

  for (const field of requiredFields) {
    if (typeof value[field] !== "string") {
      return {
        code: "invalid_write_preconditions",
        path: ["writePreconditions", field],
        expected: "string",
        actual: value[field],
        explanation: "Each required write precondition must be a string.",
      };
    }
  }

  const exactExpectations: readonly {
    readonly field: (typeof requiredFields)[number];
    readonly expected: string;
    readonly code: CompatibilityDiagnosticCode;
    readonly explanation: string;
  }[] = [
    {
      field: "checkerContractId",
      expected: state.compatibility.checkerContract.id,
      code: "checker_contract_mismatch",
      explanation: "The write targets a different Checker Contract.",
    },
    {
      field: "foundationRoot",
      expected: state.foundationRoot,
      code: "foundation_root_mismatch",
      explanation: "The write targets a different Foundation Root.",
    },
    {
      field: "semanticRootManifestVersion",
      expected: state.compatibility.semanticRootManifest.version,
      code: "semantic_root_manifest_version_mismatch",
      explanation:
        "The write targets a different Semantic Root Manifest version.",
    },
    {
      field: "semanticRoot",
      expected: state.pinnedSemanticRoot,
      code: "semantic_root_mismatch",
      explanation: "The write targets a different Semantic Root.",
    },
    ...(requirement.searchOverlaySchema === "required"
      ? [
          {
            field: "searchOverlaySchema" as const,
            expected: state.compatibility.searchOverlay.schema,
            code: "search_overlay_schema_mismatch" as const,
            explanation:
              "The write targets a different Search Overlay schema.",
          },
        ]
      : []),
  ];

  for (const expectation of exactExpectations) {
    if (value[expectation.field] !== expectation.expected) {
      return {
        code: expectation.code,
        path: ["writePreconditions", expectation.field],
        expected: expectation.expected,
        actual: value[expectation.field],
        explanation: expectation.explanation,
      };
    }
  }

  return null;
}

export function traceCompatibility(state: CorpusState): CompatibilityTrace {
  if (
    state.compatibilitySelections.checkerContract.kind !==
      "kernel_release_manifest" ||
    state.compatibilitySelections.checkerContract.identity !==
      state.kernelRelease.manifestDigest
  ) {
    throw new Error(
      "The Checker Contract selector is not the active kernel release manifest.",
    );
  }

  if (
    state.compatibilitySelections.authoringProtocol.kind !==
    "authoring_protocol_declaration"
  ) {
    throw new Error(
      "The Authoring Protocol selector is not an Authoring Protocol declaration.",
    );
  }

  if (
    state.compatibilitySelections.searchOverlay.kind !==
    "search_overlay_schema_declaration"
  ) {
    throw new Error(
      "The Search Overlay selector is not a Search Overlay schema declaration.",
    );
  }

  if (
    state.semanticRootContext.endorsement.status === "not_endorsed" &&
    state.compatibilitySelections.semanticRootManifest.kind ===
      "wrela_release_declaration"
  ) {
    throw new Error(
      "A Wrela release declaration selector requires an explicit endorsement.",
    );
  }

  if (
    state.semanticRootContext.endorsement.status === "endorsed" &&
    state.semanticRootContext.endorsement.semanticRoot !==
      state.pinnedSemanticRoot
  ) {
    throw new Error(
      "The Wrela release declaration does not select the pinned Semantic Root.",
    );
  }

  if (
    state.semanticRootContext.endorsement.status === "endorsed" &&
    state.semanticRootContext.endorsement.semanticRootManifestVersion !==
      state.compatibility.semanticRootManifest.version
  ) {
    throw new Error(
      "The Wrela release declaration uses a different Semantic Root Manifest version.",
    );
  }

  if (
    state.semanticRootContext.endorsement.status === "endorsed" &&
    state.semanticRootContext.endorsement.releaseDeclaration.identity !==
      state.compatibilitySelections.semanticRootManifest.identity
  ) {
    throw new Error(
      "The Semantic Root Manifest was selected by a different retained Wrela release declaration.",
    );
  }

  return {
    checkerContract: {
      ...state.compatibility.checkerContract,
      selectedBy: state.compatibilitySelections.checkerContract,
    },
    authoringProtocol: {
      ...state.compatibility.authoringProtocol,
      selectedBy: state.compatibilitySelections.authoringProtocol,
    },
    semanticRootManifest: {
      ...state.compatibility.semanticRootManifest,
      selectedBy: state.compatibilitySelections.semanticRootManifest,
    },
    searchOverlay: {
      ...state.compatibility.searchOverlay,
      selectedBy: state.compatibilitySelections.searchOverlay,
    },
    semanticRoot: {
      root: state.pinnedSemanticRoot,
      availability: state.semanticRootContext.availability,
      endorsement: state.semanticRootContext.endorsement,
    },
  };
}
