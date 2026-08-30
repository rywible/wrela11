import {
  AUTHORING_PROTOCOL_VERSION,
  FIXTURE_CORPUS_STATE,
  type OperationRequest,
  type WritePreconditions,
} from "@wrela/corpus-platform";

const FORMAL_WRITE_PRECONDITIONS: WritePreconditions = Object.freeze({
  checkerContractId: FIXTURE_CORPUS_STATE.compatibility.checkerContract.id,
  foundationRoot: FIXTURE_CORPUS_STATE.foundationRoot,
  semanticRootManifestVersion:
    FIXTURE_CORPUS_STATE.compatibility.semanticRootManifest.version,
  semanticRoot: FIXTURE_CORPUS_STATE.pinnedSemanticRoot,
});

const SEARCH_WRITE_PRECONDITIONS: WritePreconditions = Object.freeze({
  ...FORMAL_WRITE_PRECONDITIONS,
  searchOverlaySchema: FIXTURE_CORPUS_STATE.compatibility.searchOverlay.schema,
});

export function fixtureWritePreconditions(
  operation: string,
): WritePreconditions | undefined {
  switch (operation) {
    case "corpus_bind_name":
      return FORMAL_WRITE_PRECONDITIONS;
    case "corpus_delete_index":
    case "corpus_rebuild_index":
      return SEARCH_WRITE_PRECONDITIONS;
    default:
      return undefined;
  }
}

export function fixtureOperationRequest(
  operation: string,
  input: unknown,
): OperationRequest {
  const writePreconditions = fixtureWritePreconditions(operation);
  return {
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation,
    ...(writePreconditions === undefined ? {} : { writePreconditions }),
    input,
  };
}
