import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  InMemorySearchOverlayStore,
  SearchOverlay,
  createFixtureCorpusOperations,
  createFixtureSearchOverlay,
  type SearchOverlaySource,
} from "@wrela/corpus-platform";

const OFFICIAL_CORPUS_ROOT =
  "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f";
const EMPTY_CORPUS_ROOT =
  "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const FIXTURE_INDEX_GENERATION =
  "sha256:fb4bfa66bdec212282c277c0b91dbf0da68ba9ca847e3d0afcc5fae7c9a64c1e";
const EMPTY_SET = {
  kind: "derived_object",
  identity:
    "6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032",
} as const;
const SUCCESSOR = {
  kind: "derived_object",
  identity:
    "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
} as const;

function request(operation: string, input: unknown = {}) {
  return {
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation,
    input,
  };
}

test("deleting the active index makes search unavailable without changing exact source reads", async () => {
  const fixture = await createFixtureSearchOverlay();
  const operations = await createFixtureCorpusOperations({
    searchOverlay: fixture.overlay,
  });
  const beforeFormal = await fixture.source.inspectExact(EMPTY_SET);
  const beforeName = await fixture.source.resolveExactName(
    { kind: "public" },
    "fixture/unbound-empty-set",
  );

  const available = await operations.invoke(request("corpus_index_status"));
  assert.equal(available.outcome.kind, "success");
  if (!("result" in available)) {
    assert.fail("corpus_index_status returned a diagnostic");
  }
  const availableResult = available.result as {
    readonly availability: string;
    readonly currentSource: unknown;
    readonly activeIndex: {
      readonly indexGeneration: string;
      readonly contentDigest: string;
      readonly sourceCorpusRoot: string;
      readonly catalogRevision: number;
      readonly searchOverlaySchema: string;
      readonly buildConfiguration: unknown;
      readonly documentCount: number;
    } | null;
  };
  assert.ok(availableResult.activeIndex);
  assert.match(
    availableResult.activeIndex.indexGeneration,
    /^sha256:[0-9a-f]{64}$/,
  );
  assert.equal(
    availableResult.activeIndex.indexGeneration,
    FIXTURE_INDEX_GENERATION,
  );
  assert.deepEqual(availableResult, {
    availability: "available",
    currentSource: {
      corpusRoot: OFFICIAL_CORPUS_ROOT,
      catalogRevision: 0,
      searchOverlaySchema: "1",
    },
    activeIndex: {
      indexGeneration: availableResult.activeIndex.indexGeneration,
      contentDigest: availableResult.activeIndex.indexGeneration,
      sourceCorpusRoot: OFFICIAL_CORPUS_ROOT,
      catalogRevision: 0,
      searchOverlaySchema: "1",
      buildConfiguration: {
        maxDocuments: 1_000,
        maxCatalogBindings: 32_000,
        maxBindingsPerDocument: 32,
        maxIdentityBytes: 256,
        maxProjectIdentityBytes: 256,
        maxCatalogKeyBytes: 512,
        maxDisplayLabelBytes: 512,
        maxSourceBytesPerDocument: 16_384,
        maxSourceBytesPerGeneration: 4_194_304,
        maxTokensPerDocument: 128,
        maxTokenBytes: 64,
        maxQueryBytes: 256,
        maxCursorBytes: 1_024,
        maxPageSize: 50,
      },
      documentCount: 5,
    },
  });

  const deleted = await operations.invoke(request("corpus_delete_index"));
  const unavailable = await operations.invoke(request("corpus_index_status"));
  const search = await operations.invoke(
    request("corpus_search", {
      mode: "exact",
      query: EMPTY_SET.identity,
      limit: 10,
    }),
  );
  const afterFormal = await fixture.source.inspectExact(EMPTY_SET);
  const afterName = await fixture.source.resolveExactName(
    { kind: "public" },
    "fixture/unbound-empty-set",
  );

  assert.deepEqual(deleted, {
    authoringProtocolVersion: "1.0",
    operation: "corpus_delete_index",
    outcome: { kind: "success", code: "ok" },
    stage: "complete",
    observedCorpusRoot: OFFICIAL_CORPUS_ROOT,
    result: {
      deletedIndexGeneration: availableResult.activeIndex.indexGeneration,
      index: {
        availability: "unavailable",
        currentSource: {
          corpusRoot: OFFICIAL_CORPUS_ROOT,
          catalogRevision: 0,
          searchOverlaySchema: "1",
        },
        activeIndex: null,
      },
    },
  });
  assert.deepEqual(
    {
      unavailable:
        "result" in unavailable ? unavailable.result : unavailable.outcome,
      search: {
        outcome: search.outcome,
        stage: search.stage,
        observedCorpusRoot: search.observedCorpusRoot,
      },
      exactSourceReadsUnchanged: {
        formal: [beforeFormal, afterFormal],
        name: [beforeName, afterName],
      },
    },
    {
      unavailable: {
        availability: "unavailable",
        currentSource: {
          corpusRoot: OFFICIAL_CORPUS_ROOT,
          catalogRevision: 0,
          searchOverlaySchema: "1",
        },
        activeIndex: null,
      },
      search: {
        outcome: { kind: "diagnostic", code: "index_unavailable" },
        stage: "search",
        observedCorpusRoot: OFFICIAL_CORPUS_ROOT,
      },
      exactSourceReadsUnchanged: {
        formal: [EMPTY_SET, EMPTY_SET],
        name: [null, null],
      },
    },
  );
});

test("identical rebuilds publish byte-identical immutable content and restore query order", async () => {
  const fixture = await createFixtureSearchOverlay();
  const operations = await createFixtureCorpusOperations({
    searchOverlay: fixture.overlay,
  });
  const query = request("corpus_search", {
    mode: "token",
    query: "claim",
    limit: 10,
  });
  const before = await operations.invoke(query);
  await operations.invoke(request("corpus_delete_index"));

  const firstRebuild = await operations.invoke(
    request("corpus_rebuild_index"),
  );
  assert.equal(firstRebuild.outcome.kind, "success");
  if (!("result" in firstRebuild)) {
    assert.fail("first corpus_rebuild_index returned a diagnostic");
  }
  const firstResult = firstRebuild.result as {
    readonly rebuiltIndexGeneration: string;
    readonly contentDigest: string;
    readonly contentByteLength: number;
    readonly index: unknown;
  };
  const firstGeneration = await fixture.store.readGeneration(
    firstResult.rebuiltIndexGeneration,
  );
  assert.ok(firstGeneration);

  const secondRebuild = await operations.invoke(
    request("corpus_rebuild_index"),
  );
  assert.equal(secondRebuild.outcome.kind, "success");
  if (!("result" in secondRebuild)) {
    assert.fail("second corpus_rebuild_index returned a diagnostic");
  }
  const secondResult = secondRebuild.result as typeof firstResult;
  const secondGeneration = await fixture.store.readGeneration(
    secondResult.rebuiltIndexGeneration,
  );
  assert.ok(secondGeneration);
  const after = await operations.invoke(query);

  assert.deepEqual(
    {
      first: {
        indexGeneration: firstResult.rebuiltIndexGeneration,
        contentDigest: firstResult.contentDigest,
        contentByteLength: firstResult.contentByteLength,
      },
      second: {
        indexGeneration: secondResult.rebuiltIndexGeneration,
        contentDigest: secondResult.contentDigest,
        contentByteLength: secondResult.contentByteLength,
      },
    },
    {
      first: {
        indexGeneration: FIXTURE_INDEX_GENERATION,
        contentDigest: FIXTURE_INDEX_GENERATION,
        contentByteLength: 2_466,
      },
      second: {
        indexGeneration: FIXTURE_INDEX_GENERATION,
        contentDigest: FIXTURE_INDEX_GENERATION,
        contentByteLength: 2_466,
      },
    },
  );
  assert.deepEqual(
    firstGeneration.contentBytes,
    secondGeneration.contentBytes,
  );
  assert.deepEqual(
    {
      queryOrder: {
        before: "result" in before ? before.result : before.outcome,
        after: "result" in after ? after.result : after.outcome,
      },
      observedRoots: [
        firstRebuild.observedCorpusRoot,
        secondRebuild.observedCorpusRoot,
        after.observedCorpusRoot,
      ],
    },
    {
      queryOrder: {
        before: "result" in before ? before.result : before.outcome,
        after: "result" in before ? before.result : before.outcome,
      },
      observedRoots: [
        OFFICIAL_CORPUS_ROOT,
        OFFICIAL_CORPUS_ROOT,
        OFFICIAL_CORPUS_ROOT,
      ],
    },
  );
});

test("rebuild fails closed when its deterministic source exceeds the document bound", async () => {
  const formalRecords = Array.from({ length: 1_001 }, (_, index) => ({
    kind: "claim" as const,
    identity: index.toString(16).padStart(64, "0"),
  }));
  const source: SearchOverlaySource = {
    readSnapshot() {
      return {
        corpusRoot: EMPTY_CORPUS_ROOT,
        catalogRevision: 3,
        formalRecords,
        catalogBindings: [],
      };
    },
    inspectExact() {
      return null;
    },
    resolveExactName() {
      return null;
    },
  };
  const overlay = new SearchOverlay(
    source,
    new InMemorySearchOverlayStore(),
    "1",
  );
  const operations = await createFixtureCorpusOperations({ searchOverlay: overlay });

  const response = await operations.invoke(request("corpus_rebuild_index"));

  assert.deepEqual(response, {
    authoringProtocolVersion: "1.0",
    operation: "corpus_rebuild_index",
    outcome: { kind: "diagnostic", code: "search_source_out_of_bounds" },
    stage: "search_index_build",
    observedCorpusRoot: OFFICIAL_CORPUS_ROOT,
    diagnostic: {
      path: ["formalRecords"],
      expected: "at most 1000 records",
      actual: 1001,
      explanation:
        "The Search Overlay source exceeds the deterministic document bound.",
    },
  });
});

test("rebuild fails closed when one search document exceeds its binding bound", async () => {
  const target = SUCCESSOR;
  const source: SearchOverlaySource = {
    readSnapshot() {
      return {
        corpusRoot: EMPTY_CORPUS_ROOT,
        catalogRevision: 33,
        formalRecords: [target],
        catalogBindings: Array.from({ length: 33 }, (_, index) => ({
          scope: { kind: "project" as const, project: "binding-bound" },
          key: `examples/nat/successor-${index.toString().padStart(2, "0")}`,
          target,
        })),
      };
    },
    inspectExact() {
      return target;
    },
    resolveExactName() {
      return null;
    },
  };
  const overlay = new SearchOverlay(
    source,
    new InMemorySearchOverlayStore(),
    "1",
  );
  const operations = await createFixtureCorpusOperations({ searchOverlay: overlay });

  const response = await operations.invoke(request("corpus_rebuild_index"));

  assert.equal(response.outcome.kind, "diagnostic");
  if (!("diagnostic" in response)) {
    assert.fail("out-of-bounds rebuild unexpectedly succeeded");
  }
  assert.deepEqual(
    {
      code: response.outcome.code,
      stage: response.stage,
      path: response.diagnostic.path,
      expected: response.diagnostic.expected,
      actual: response.diagnostic.actual,
    },
    {
      code: "search_source_out_of_bounds",
      stage: "search_index_build",
      path: ["catalogBindings"],
      expected: "at most 32 bindings per formal record",
      actual: 33,
    },
  );
});

test("Regression Case: rebuild rejects an oversized source field before normalization", async () => {
  const oversizedLabel = "x".repeat(2_000_000);
  const source: SearchOverlaySource = {
    readSnapshot() {
      return {
        corpusRoot: EMPTY_CORPUS_ROOT,
        catalogRevision: 4,
        formalRecords: [SUCCESSOR],
        catalogBindings: [
          {
            scope: { kind: "public" as const },
            key: "wrela11/nat/successor",
            displayLabel: oversizedLabel,
            target: SUCCESSOR,
          },
        ],
      };
    },
    inspectExact() {
      return SUCCESSOR;
    },
    resolveExactName() {
      return null;
    },
  };
  const overlay = new SearchOverlay(
    source,
    new InMemorySearchOverlayStore(),
    "1",
  );
  const operations = await createFixtureCorpusOperations({
    searchOverlay: overlay,
  });

  const response = await operations.invoke(request("corpus_rebuild_index"));

  assert.equal(response.outcome.kind, "diagnostic");
  if (!("diagnostic" in response)) {
    assert.fail("oversized source field unexpectedly built an index");
  }
  assert.deepEqual(
    {
      code: response.outcome.code,
      stage: response.stage,
      path: response.diagnostic.path,
      expected: response.diagnostic.expected,
      actual: response.diagnostic.actual,
    },
    {
      code: "search_source_out_of_bounds",
      stage: "search_index_build",
      path: ["catalogBindings", 0, "displayLabel"],
      expected: "at most 512 UTF-8 bytes",
      actual: 2_000_000,
    },
  );
});
