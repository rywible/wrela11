import type { CorpusInspectionSnapshot } from "./corpus-record.ts";
import type { CompatibilityDeclarationRegistry } from "./declaration-registry.ts";

export interface KernelReleaseIdentity {
  readonly version: string;
  readonly manifestDigest: string;
  readonly processProtocolVersion: string;
  readonly requiredCheckers: {
    readonly rust: {
      readonly artifactDigest: string;
    };
    readonly go: {
      readonly artifactDigest: string;
    };
  };
}

export interface CorpusCompatibility {
  readonly checkerContract: {
    readonly id: string;
  };
  readonly authoringProtocol: {
    readonly version: string;
  };
  readonly semanticRootManifest: {
    readonly version: string;
  };
  readonly searchOverlay: {
    readonly schema: string;
  };
}

export type CompatibilitySelectorKind =
  | "kernel_release_manifest"
  | "authoring_protocol_declaration"
  | "semantic_root_manifest"
  | "wrela_release_declaration"
  | "search_overlay_schema_declaration";

export interface ImmutableCompatibilitySelector<
  Kind extends CompatibilitySelectorKind = CompatibilitySelectorKind,
> {
  readonly kind: Kind;
  readonly identity: string;
}

export interface CompatibilitySelections<
  SemanticRootSelectorKind extends
    | "semantic_root_manifest"
    | "wrela_release_declaration" =
    | "semantic_root_manifest"
    | "wrela_release_declaration",
> {
  readonly checkerContract: ImmutableCompatibilitySelector<"kernel_release_manifest">;
  readonly authoringProtocol: ImmutableCompatibilitySelector<"authoring_protocol_declaration">;
  readonly semanticRootManifest: ImmutableCompatibilitySelector<SemanticRootSelectorKind>;
  readonly searchOverlay: ImmutableCompatibilitySelector<"search_overlay_schema_declaration">;
}

export interface WrelaReleaseEndorsement {
  readonly status: "endorsed";
  readonly wrelaVersion: string;
  readonly semanticRoot: string;
  readonly semanticRootManifestVersion: string;
  readonly releaseDeclaration: ImmutableCompatibilitySelector<"wrela_release_declaration">;
}

export interface UnendorsedSemanticRoot {
  readonly status: "not_endorsed";
}

export interface EndorsedSemanticRootContext {
  readonly availability: "constructible" | "hosted";
  readonly endorsement: WrelaReleaseEndorsement;
}

export interface UnendorsedSemanticRootContext {
  readonly availability: "constructible" | "hosted";
  readonly endorsement: UnendorsedSemanticRoot;
}

export type SemanticRootContext =
  | EndorsedSemanticRootContext
  | UnendorsedSemanticRootContext;

interface CorpusStateBase {
  readonly compatibilityDeclarations: CompatibilityDeclarationRegistry;
  readonly compatibility: CorpusCompatibility;
  readonly kernelRelease: KernelReleaseIdentity;
  readonly foundationRoot: string;
  readonly pinnedSemanticRoot: string;
  readonly officialCorpus: {
    readonly root: string;
    readonly headGeneration: number;
  };
  readonly inspectionSnapshots: readonly CorpusInspectionSnapshot[];
}

export type CorpusState = CorpusStateBase &
  (
    | {
        readonly compatibilitySelections: CompatibilitySelections<"wrela_release_declaration">;
        readonly semanticRootContext: EndorsedSemanticRootContext;
      }
    | {
        readonly compatibilitySelections: CompatibilitySelections<"semantic_root_manifest">;
        readonly semanticRootContext: UnendorsedSemanticRootContext;
      }
  );
