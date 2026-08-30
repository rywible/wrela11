import type { CorpusInspectionSnapshot } from "./corpus-record.ts";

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

export interface CorpusState {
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
