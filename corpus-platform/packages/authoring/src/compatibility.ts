import {
  AUTHORING_PROTOCOL_VERSION,
  isJsonRecord,
  type CompatibilityDiagnosticCode,
} from "../../protocol/src/index.ts";

import { resolveCompatibilityDeclaration } from "./declaration-registry.ts";

import type {
  CompatibilitySelections,
  CorpusState,
  SemanticRootContext,
} from "./state.ts";

export interface WriteCompatibilityRequirement {
  readonly searchOverlaySchema: "required" | "not_applicable";
}

export function isWriteCompatibilityMetadata(
  value: unknown,
): value is WriteCompatibilityRequirement | undefined {
  if (value === undefined) {
    return true;
  }

  if (!isJsonRecord(value) || Object.keys(value).length !== 1) {
    return false;
  }

  const schemaProperty = Object.getOwnPropertyDescriptor(
    value,
    "searchOverlaySchema",
  );
  return (
    schemaProperty !== undefined &&
    "value" in schemaProperty &&
    (schemaProperty.value === "required" ||
      schemaProperty.value === "not_applicable")
  );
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

  if (value.extensions !== undefined && !isJsonRecord(value.extensions)) {
    return {
      code: "invalid_write_preconditions",
      path: ["writePreconditions", "extensions"],
      expected: "object",
      actual: value.extensions,
      explanation:
        "The optional write-precondition extensions must be a JSON object.",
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

  const kernelReleaseManifest = resolveCompatibilityDeclaration(
    state.compatibilityDeclarations,
    state.compatibilitySelections.checkerContract.identity,
  );
  if (
    !isJsonRecord(kernelReleaseManifest) ||
    kernelReleaseManifest.kind !== "kernel-release-manifest" ||
    typeof kernelReleaseManifest.version !== "string" ||
    typeof kernelReleaseManifest.checkerContractId !== "string" ||
    typeof kernelReleaseManifest.foundationRoot !== "string" ||
    typeof kernelReleaseManifest.processProtocolVersion !== "string"
  ) {
    throw new Error(
      "The Checker Contract selector does not resolve to a kernel release manifest.",
    );
  }
  if (
    kernelReleaseManifest.checkerContractId !==
    state.compatibility.checkerContract.id
  ) {
    throw new Error(
      `The kernel release manifest resolves to Checker Contract ${kernelReleaseManifest.checkerContractId}, not ${state.compatibility.checkerContract.id}.`,
    );
  }
  if (kernelReleaseManifest.foundationRoot !== state.foundationRoot) {
    throw new Error(
      `The kernel release manifest resolves to Foundation Root ${kernelReleaseManifest.foundationRoot}, not ${state.foundationRoot}.`,
    );
  }
  if (
    kernelReleaseManifest.version !== state.kernelRelease.version ||
    kernelReleaseManifest.processProtocolVersion !==
      state.kernelRelease.processProtocolVersion
  ) {
    throw new Error(
      "The active kernel release identity does not match its retained manifest.",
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

  const authoringDeclaration = resolveCompatibilityDeclaration(
    state.compatibilityDeclarations,
    state.compatibilitySelections.authoringProtocol.identity,
  );
  if (
    !isJsonRecord(authoringDeclaration) ||
    authoringDeclaration.kind !== "authoring-protocol" ||
    typeof authoringDeclaration.version !== "string"
  ) {
    throw new Error(
      "The Authoring Protocol selector does not resolve to an Authoring Protocol declaration.",
    );
  }
  if (
    authoringDeclaration.version !==
    state.compatibility.authoringProtocol.version
  ) {
    throw new Error(
      `The Authoring Protocol declaration resolves to version ${authoringDeclaration.version}, not ${state.compatibility.authoringProtocol.version}.`,
    );
  }
  if (authoringDeclaration.version !== AUTHORING_PROTOCOL_VERSION) {
    throw new Error(
      `The Authoring Protocol declaration is not implemented by this host: ${authoringDeclaration.version}.`,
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

  const searchDeclaration = resolveCompatibilityDeclaration(
    state.compatibilityDeclarations,
    state.compatibilitySelections.searchOverlay.identity,
  );
  if (
    !isJsonRecord(searchDeclaration) ||
    searchDeclaration.kind !== "search-overlay-schema" ||
    typeof searchDeclaration.schema !== "string"
  ) {
    throw new Error(
      "The Search Overlay selector does not resolve to a Search Overlay schema declaration.",
    );
  }
  if (searchDeclaration.schema !== state.compatibility.searchOverlay.schema) {
    throw new Error(
      `The Search Overlay declaration resolves to schema ${searchDeclaration.schema}, not ${state.compatibility.searchOverlay.schema}.`,
    );
  }

  if (
    state.semanticRootContext.availability !== "constructible" &&
    state.semanticRootContext.availability !== "hosted"
  ) {
    throw new Error(
      "Semantic Root availability must be constructible or hosted.",
    );
  }

  let semanticRootManifestVersion: string;
  let semanticRoot: string;
  let endorsement: SemanticRootContext["endorsement"];

  switch (state.semanticRootContext.endorsement.status) {
    case "not_endorsed": {
      if (
        state.compatibilitySelections.semanticRootManifest.kind !==
        "semantic_root_manifest"
      ) {
        throw new Error(
          "A Wrela release declaration selector requires an explicit endorsement.",
        );
      }

      const manifest = resolveCompatibilityDeclaration(
        state.compatibilityDeclarations,
        state.compatibilitySelections.semanticRootManifest.identity,
      );
      if (
        !isJsonRecord(manifest) ||
        manifest.kind !== "semantic-root-manifest" ||
        typeof manifest.version !== "string" ||
        typeof manifest.semanticRoot !== "string"
      ) {
        throw new Error(
          "The Semantic Root Manifest selector does not resolve to a Semantic Root Manifest declaration.",
        );
      }
      if (
        manifest.version !== state.compatibility.semanticRootManifest.version
      ) {
        throw new Error(
          `The Semantic Root Manifest declaration resolves to version ${manifest.version}, not ${state.compatibility.semanticRootManifest.version}.`,
        );
      }
      if (manifest.semanticRoot !== state.pinnedSemanticRoot) {
        throw new Error(
          "The Semantic Root Manifest declaration does not select the pinned Semantic Root.",
        );
      }

      semanticRootManifestVersion = manifest.version;
      semanticRoot = manifest.semanticRoot;
      endorsement = { status: "not_endorsed" };
      break;
    }
    case "endorsed": {
      if (
        state.compatibilitySelections.semanticRootManifest.kind !==
        "wrela_release_declaration"
      ) {
        throw new Error(
          "An endorsed Semantic Root must be selected by a verified Wrela release declaration.",
        );
      }
      if (
        state.semanticRootContext.endorsement.releaseDeclaration.kind !==
          "wrela_release_declaration" ||
        state.semanticRootContext.endorsement.releaseDeclaration.identity !==
          state.compatibilitySelections.semanticRootManifest.identity
      ) {
        throw new Error(
          "The Semantic Root Manifest was selected by a different retained Wrela release declaration.",
        );
      }

      const releaseDeclaration = resolveCompatibilityDeclaration(
        state.compatibilityDeclarations,
        state.compatibilitySelections.semanticRootManifest.identity,
      );
      if (
        !isJsonRecord(releaseDeclaration) ||
        typeof releaseDeclaration.wrelaVersion !== "string" ||
        typeof releaseDeclaration.semanticRoot !== "string" ||
        typeof releaseDeclaration.semanticRootManifestVersion !== "string"
      ) {
        throw new Error(
          "The Semantic Root Manifest selector does not resolve to a Wrela release declaration.",
        );
      }
      if (
        releaseDeclaration.wrelaVersion !==
        state.semanticRootContext.endorsement.wrelaVersion
      ) {
        throw new Error(
          `The Wrela release declaration resolves to version ${releaseDeclaration.wrelaVersion}, not ${state.semanticRootContext.endorsement.wrelaVersion}.`,
        );
      }
      if (
        releaseDeclaration.semanticRoot !==
          state.semanticRootContext.endorsement.semanticRoot ||
        releaseDeclaration.semanticRoot !== state.pinnedSemanticRoot
      ) {
        throw new Error(
          "The Wrela release declaration does not select the pinned Semantic Root.",
        );
      }
      if (
        releaseDeclaration.semanticRootManifestVersion !==
          state.semanticRootContext.endorsement.semanticRootManifestVersion ||
        releaseDeclaration.semanticRootManifestVersion !==
          state.compatibility.semanticRootManifest.version
      ) {
        throw new Error(
          "The Wrela release declaration uses a different Semantic Root Manifest version.",
        );
      }

      semanticRootManifestVersion =
        releaseDeclaration.semanticRootManifestVersion;
      semanticRoot = releaseDeclaration.semanticRoot;
      endorsement = {
        status: "endorsed",
        wrelaVersion: releaseDeclaration.wrelaVersion,
        semanticRoot: releaseDeclaration.semanticRoot,
        semanticRootManifestVersion:
          releaseDeclaration.semanticRootManifestVersion,
        releaseDeclaration:
          state.compatibilitySelections.semanticRootManifest,
      };
      break;
    }
    default:
      throw new Error("The Semantic Root endorsement state is invalid.");
  }

  return {
    checkerContract: {
      id: kernelReleaseManifest.checkerContractId,
      selectedBy: state.compatibilitySelections.checkerContract,
    },
    authoringProtocol: {
      version: authoringDeclaration.version,
      selectedBy: state.compatibilitySelections.authoringProtocol,
    },
    semanticRootManifest: {
      version: semanticRootManifestVersion,
      selectedBy: state.compatibilitySelections.semanticRootManifest,
    },
    searchOverlay: {
      schema: searchDeclaration.schema,
      selectedBy: state.compatibilitySelections.searchOverlay,
    },
    semanticRoot: {
      root: semanticRoot,
      availability: state.semanticRootContext.availability,
      endorsement,
    },
  };
}
