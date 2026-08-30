import {
  createFixtureCatalogStore,
  type CatalogScope,
  type CatalogStore,
  type NameBinding,
} from "../catalog.ts";
import {
  InMemorySearchOverlayStore,
  SearchOverlay,
  type SearchCatalogBinding,
  type SearchFormalRecord,
  type SearchOverlaySource,
  type SearchOverlaySourceSnapshot,
  type SearchTarget,
  type SearchTargetKind,
} from "../search-overlay.ts";
import { FIXTURE_CORPUS_STATE } from "./status-v1.ts";

function searchTargetKind(binding: NameBinding): SearchTargetKind {
  return binding.targetKind === "formal_object"
    ? "derived_object"
    : binding.targetKind;
}

function searchBinding(binding: NameBinding): SearchCatalogBinding {
  return {
    scope:
      binding.scope.kind === "public"
        ? { kind: "public" }
        : { kind: "project", project: binding.scope.project },
    key: binding.key,
    ...(binding.displayLabel === undefined
      ? {}
      : { displayLabel: binding.displayLabel }),
    target: {
      kind: searchTargetKind(binding),
      identity: binding.targetIdentity,
    },
  };
}

function sameTarget(left: SearchTarget, right: SearchTarget): boolean {
  return left.kind === right.kind && left.identity === right.identity;
}

export function createFixtureSearchOverlaySource(
  catalog: CatalogStore = createFixtureCatalogStore(),
): SearchOverlaySource {
  const inspectionSnapshot = FIXTURE_CORPUS_STATE.inspectionSnapshots.find(
    ({ generation, corpusRoot }) =>
      generation === FIXTURE_CORPUS_STATE.officialCorpus.headGeneration &&
      corpusRoot === FIXTURE_CORPUS_STATE.officialCorpus.root,
  );
  if (inspectionSnapshot === undefined) {
    throw new Error(
      "fixture search requires the exact official inspection snapshot",
    );
  }
  const formalRecords = inspectionSnapshot.records.flatMap<SearchFormalRecord>(
    (record) =>
      record.kind === "certification_manifest"
        ? []
        : [{ kind: record.kind, identity: record.identity }],
  );

  return {
    readSnapshot(): SearchOverlaySourceSnapshot {
      const catalogSnapshot = catalog.readSnapshot();
      return structuredClone({
        corpusRoot: inspectionSnapshot.corpusRoot,
        catalogRevision: catalogSnapshot.revision,
        formalRecords,
        catalogBindings: catalogSnapshot.bindings.map(searchBinding),
      });
    },
    inspectExact(target) {
      const record = formalRecords.find((candidate) =>
        sameTarget(candidate, target),
      );
      return record === undefined ? null : structuredClone(record);
    },
    resolveExactName(scope: CatalogScope, key: string) {
      const binding = catalog.resolve(scope, key);
      return binding === null ? null : structuredClone(searchBinding(binding));
    },
  };
}

export async function createFixtureSearchOverlay(
  catalog: CatalogStore = createFixtureCatalogStore(),
) {
  const source = createFixtureSearchOverlaySource(catalog);
  const store = new InMemorySearchOverlayStore();
  const overlay = new SearchOverlay(
    source,
    store,
    FIXTURE_CORPUS_STATE.compatibility.searchOverlay.schema,
  );
  await overlay.rebuild();
  return { source, store, overlay, catalog };
}
