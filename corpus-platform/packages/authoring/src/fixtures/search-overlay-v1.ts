import {
  InMemorySearchOverlayStore,
  SearchOverlay,
  type CatalogScope,
  type SearchCatalogBinding,
  type SearchFormalRecord,
  type SearchOverlaySource,
  type SearchOverlaySourceSnapshot,
  type SearchTarget,
} from "../search-overlay.ts";
import { FIXTURE_CORPUS_STATE } from "./status-v1.ts";

const FORMAL_RECORDS = [
  {
    kind: "claim",
    identity:
      "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  },
  {
    kind: "derived_object",
    identity:
      "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  },
  {
    kind: "proof",
    identity:
      "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
  },
] as const satisfies readonly SearchFormalRecord[];

const CATALOG_BINDINGS = [
  {
    scope: "public",
    key: "wrela11/nat/addition",
    displayLabel: "Natural number addition",
    target: FORMAL_RECORDS[0],
  },
  {
    scope: "public",
    key: "wrela11/nat/successor",
    displayLabel: "Natural number successor",
    target: FORMAL_RECORDS[1],
  },
  {
    scope: "project",
    key: "examples/nat/successor-proof",
    displayLabel: "Successor witness proof",
    target: FORMAL_RECORDS[2],
  },
] as const satisfies readonly SearchCatalogBinding[];

function sameTarget(left: SearchTarget, right: SearchTarget): boolean {
  return left.kind === right.kind && left.identity === right.identity;
}

export function createFixtureSearchOverlaySource(): SearchOverlaySource {
  const snapshot: SearchOverlaySourceSnapshot = {
    corpusRoot: FIXTURE_CORPUS_STATE.officialCorpus.root,
    catalogRevision: 3,
    formalRecords: FORMAL_RECORDS,
    catalogBindings: CATALOG_BINDINGS,
  };

  return {
    readSnapshot() {
      return structuredClone(snapshot);
    },
    inspectExact(target) {
      const record =
        snapshot.formalRecords.find((record) => sameTarget(record, target)) ??
        null;
      return record === null ? null : structuredClone(record);
    },
    resolveExactName(scope: CatalogScope, key: string) {
      const binding =
        snapshot.catalogBindings.find(
          (binding) => binding.scope === scope && binding.key === key,
        ) ?? null;
      return binding === null ? null : structuredClone(binding);
    },
  };
}

export async function createFixtureSearchOverlay() {
  const source = createFixtureSearchOverlaySource();
  const store = new InMemorySearchOverlayStore();
  const overlay = new SearchOverlay(
    source,
    store,
    FIXTURE_CORPUS_STATE.compatibility.searchOverlay.schema,
  );
  await overlay.rebuild();
  return { source, store, overlay };
}
