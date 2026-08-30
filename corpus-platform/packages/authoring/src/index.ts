export {
  AUTHORING_PROTOCOL_VERSION,
  COMPATIBILITY_DIAGNOSTIC_CODES,
  CORE_DIAGNOSTIC_CODES,
  type CompatibilityDiagnosticCode,
  type CoreDiagnosticCode,
  type DiagnosticEnvelope,
  type OperationEnvelope,
  type OperationRequest,
  type ProtocolExtensions,
  type SuccessEnvelope,
  type WritePreconditions,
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
  type OperationResources,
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
  type CatalogSnapshot,
  type CatalogStore,
  type CatalogTargetKind,
  type CorpusOperationDependencies,
  type NameBinding,
  type OfficialSnapshotReader,
  type RequestedNameBinding,
} from "./catalog.ts";
export {
  checkWriteCompatibility,
  isWriteCompatibilityMetadata,
  traceCompatibility,
  type CompatibilityTrace,
  type WriteCompatibilityFailure,
  type WriteCompatibilityRequirement,
} from "./compatibility.ts";
export {
  type CompatibilitySelections,
  type CorpusCompatibility,
  type CorpusState,
  type ImmutableCompatibilitySelector,
  type KernelReleaseIdentity,
  type SemanticRootContext,
  type WrelaReleaseEndorsement,
} from "./state.ts";
export type { CompatibilityDeclarationRegistry } from "./declaration-registry.ts";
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
export {
  buildSearchIndexGeneration,
  InMemorySearchOverlayStore,
  SearchOverlay,
  SearchHeadConflictError,
  SearchOverlayBuildError,
  type CorpusSearchExecution,
  type CorpusSearchInput,
  type CorpusSearchResult,
  type CorpusDeleteIndexExecution,
  type CorpusDeleteIndexResult,
  type CorpusIndexStatusResult,
  type CorpusRebuildIndexResult,
  type SearchCatalogBinding,
  type SearchFormalRecord,
  type SearchHeadSnapshot,
  type SearchIndexContent,
  type SearchIndexDocument,
  type SearchIndexGeneration,
  type SearchOverlaySource,
  type SearchOverlaySourceSnapshot,
  type SearchOverlayStore,
  type SearchOverlayBuildConfiguration,
  type SearchResult,
  type SearchTarget,
  type SearchTargetKind,
  SEARCH_OVERLAY_BUILD_CONFIGURATION,
  SEARCH_OVERLAY_HEAD_UPDATE_ATTEMPTS,
} from "./search-overlay.ts";
export { FIXTURE_CORPUS_STATE } from "./fixtures/status-v1.ts";
export {
  createFixtureSearchOverlay,
  createFixtureSearchOverlaySource,
} from "./fixtures/search-overlay-v1.ts";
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
import { createFixtureSearchOverlay } from "./fixtures/search-overlay-v1.ts";
import { FIXTURE_CORPUS_STATE } from "./fixtures/status-v1.ts";
import { createFixtureCorpusOperationDependencies } from "./fixtures/catalog-v1.ts";
import type { SearchOverlay } from "./search-overlay.ts";

export interface FixtureCorpusOperationOptions {
  readonly additionalOperationDirectories?: readonly URL[];
  readonly searchOverlay?: SearchOverlay;
}

export async function createFixtureCorpusOperations(
  options: FixtureCorpusOperationOptions = {},
) {
  const dependencies = createFixtureCorpusOperationDependencies();
  const overlay =
    options.searchOverlay ??
    (await createFixtureSearchOverlay(dependencies.catalog)).overlay;
  const expectedSearchOverlaySchema =
    FIXTURE_CORPUS_STATE.compatibility.searchOverlay.schema;
  if (overlay.schema !== expectedSearchOverlaySchema) {
    throw new Error(
      `fixture Search Overlay schema ${overlay.schema} does not match active schema ${expectedSearchOverlaySchema}`,
    );
  }
  return createDiscoveredOperationService(
    FIXTURE_CORPUS_STATE,
    [
      new URL("./operations/", import.meta.url),
      ...(options.additionalOperationDirectories ?? []),
    ],
    dependencies,
    {
      searchOverlay: overlay,
    },
  );
}
