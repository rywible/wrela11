export {
  AUTHORING_PROTOCOL_VERSION,
  CORE_DIAGNOSTIC_CODES,
  type CoreDiagnosticCode,
  type DiagnosticEnvelope,
  type OperationEnvelope,
  type OperationRequest,
  type SuccessEnvelope,
} from "../../protocol/src/index.ts";
export {
  createOperationService,
  type AuthenticatedRequestContext,
  type CorpusOperations,
  type OperationContext,
  type OperationDescriptor,
  type OperationDomainDiagnostic,
  type OperationDefinition,
  type OperationExecution,
  type OperationRequestContext,
  type OperationSuccess,
  type OperationTransport,
} from "./operation.ts";
export {
  createDiscoveredOperationService,
  discoverOperationDefinitions,
} from "./operation-discovery.ts";
export {
  CATALOG_DIAGNOSTIC_CODES,
  CATALOG_TARGET_KINDS,
  createFixtureCatalogStore,
  type CatalogActor,
  type CatalogBindResult,
  type CatalogDiagnosticCode,
  type CatalogScope,
  type CatalogStore,
  type CatalogTargetKind,
  type CorpusOperationDependencies,
  type NameBinding,
  type OfficialSnapshotReader,
  type RequestedNameBinding,
} from "./catalog.ts";
export {
  type CorpusCompatibility,
  type CorpusState,
  type KernelReleaseIdentity,
} from "./state.ts";
export {
  OfficialHeadConflictError,
  OfficialPublicationIntegrityError,
  ObjectStorePreconditionFailed,
  createOfficialCorpusRepository,
  type CommitManifest,
  type CanonicalRecordInput,
  type CanonicalRecordReference,
  type ConditionalObjectStore,
  type FormalRecordKind,
  type GenesisPublicationInput,
  type ImmutableArtifactKind,
  type ImmutableArtifactReference,
  type ObjectWriteCondition,
  type NextPublicationInput,
  type OfficialCorpusRepository,
  type OfficialCorpusSnapshot,
  type OfficialHead,
  type OfficialPublicationMetadata,
  type OfficialPublicationIntegrityCode,
  type ResolvedImmutableArtifact,
  type SemanticRootMetadata,
  type StagedOfficialPublication,
  type PriorCommitManifest,
} from "./official-publication.ts";
export {
  CORPUS_IDENTITY_DOMAINS,
  CORPUS_RECORD_KINDS,
  type CanonicalBytes,
  type CanonicalClaimNodeProjection,
  type CanonicalDerivedObjectNodeProjection,
  type CanonicalFormulaProjection,
  type CanonicalNodeProjection,
  type CanonicalProofNodeProjection,
  type CanonicalProofStepProjection,
  type CanonicalTermProjection,
  type ClaimReference,
  type CheckerReplayEnvelope,
  type CheckerRequestBytes,
  type CertificationManifestContent,
  type CorpusAdmissionLocation,
  type DerivedObjectCertification,
  type CorpusInspectionRecord,
  type CorpusInspectionSnapshot,
  type CorpusIdentityDomain,
  type CorpusExternalReference,
  type CorpusGraphReference,
  type CorpusGraphAdjacencyIndex,
  type CorpusGraphEdge,
  type CorpusGraphEdgeMeaning,
  type CorpusRecordKind,
  type CorpusRecordIndex,
  type CorpusRecordReference,
  type EnvironmentProjection,
  type FormalObjectReference,
  type MechanismProjection,
  type ProofReference,
  type RealizationProjection,
  type SolveDemandProjection,
  type TargetProfileProjection,
} from "./corpus-record.ts";
export { FIXTURE_CORPUS_STATE } from "./fixtures/status-v1.ts";
export type {
  CorpusGraphBounds,
  CorpusGraphDirection,
  CorpusGraphInput,
  CorpusGraphNode,
  CorpusGraphResult,
  CorpusGraphTruncationReason,
} from "./operations/corpus-graph.operation.ts";
export { CORPUS_GRAPH_LIMITS } from "./operations/corpus-graph.operation.ts";
export type {
  CorpusInspectInput,
  CorpusInspectResult,
} from "./operations/corpus-inspect.operation.ts";
export type {
  CorpusBindNameInput,
  CorpusBindNameResult,
} from "./operations/corpus-bind-name.operation.ts";
export type {
  CorpusResolveNameInput,
  CorpusResolveNameResult,
} from "./operations/corpus-resolve-name.operation.ts";
export type {
  CorpusStatusInput,
  CorpusStatusResult,
} from "./operations/corpus-status.operation.ts";

import { createDiscoveredOperationService } from "./operation-discovery.ts";
import { FIXTURE_CORPUS_STATE } from "./fixtures/status-v1.ts";
import { createFixtureCorpusOperationDependencies } from "./fixtures/catalog-v1.ts";

export interface FixtureCorpusOperationOptions {
  readonly additionalOperationDirectories?: readonly URL[];
}

export async function createFixtureCorpusOperations(
  options: FixtureCorpusOperationOptions = {},
) {
  return createDiscoveredOperationService(
    FIXTURE_CORPUS_STATE,
    [
      new URL("./operations/", import.meta.url),
      ...(options.additionalOperationDirectories ?? []),
    ],
    createFixtureCorpusOperationDependencies(),
  );
}
