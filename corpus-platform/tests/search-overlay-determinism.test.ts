import assert from "node:assert/strict";
import test from "node:test";

import {
  InMemorySearchOverlayStore,
  SEARCH_OVERLAY_BUILD_CONFIGURATION,
  SearchOverlay,
  SearchOverlayBuildError,
  buildSearchIndexGeneration,
  type SearchOverlaySource,
  type SearchOverlaySourceSnapshot,
} from "@wrela/corpus-platform";

const EMPTY_CORPUS_ROOT =
  "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

function simulatedHostCaseTable(
  lowercasesA7ce: boolean,
): typeof String.prototype.toLowerCase {
  return function simulatedToLowerCase(this: string): string {
    const asciiFolded = String(this).replace(/[A-Z]/g, (character) =>
      String.fromCharCode(character.charCodeAt(0) + 32),
    );
    return lowercasesA7ce
      ? asciiFolded.replaceAll("\uA7CE", "\uA7CF")
      : asciiFolded;
  };
}

async function withHostCaseTable<T>(
  lowercasesA7ce: boolean,
  action: () => T | Promise<T>,
): Promise<T> {
  const original = String.prototype.toLowerCase;
  String.prototype.toLowerCase = simulatedHostCaseTable(lowercasesA7ce);
  try {
    return await action();
  } finally {
    String.prototype.toLowerCase = original;
  }
}

function captureBuildError(
  snapshot: SearchOverlaySourceSnapshot,
): SearchOverlayBuildError {
  try {
    buildSearchIndexGeneration(snapshot, "1");
  } catch (error) {
    assert.ok(error instanceof SearchOverlayBuildError);
    return error;
  }
  assert.fail("out-of-bounds source unexpectedly built an index");
}

test("Regression Case: schema 1 source and query normalization ignore the host Unicode case table", async () => {
  const target = {
    kind: "claim" as const,
    identity: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  };
  const snapshot: SearchOverlaySourceSnapshot = {
    corpusRoot: EMPTY_CORPUS_ROOT,
    catalogRevision: 1,
    formalRecords: [target],
    catalogBindings: [
      {
        scope: { kind: "public" },
        key: "examples/schema-owned-case",
        displayLabel: "\uA7CE A",
        target,
      },
    ],
  };
  const source: SearchOverlaySource = {
    readSnapshot() {
      return snapshot;
    },
    inspectExact(candidate) {
      return candidate.kind === target.kind &&
        candidate.identity === target.identity
        ? target
        : null;
    },
    resolveExactName() {
      return null;
    },
  };

  const oldTableGeneration = await withHostCaseTable(false, () =>
    buildSearchIndexGeneration(snapshot, "1"),
  );
  const newTableGeneration = await withHostCaseTable(true, () =>
    buildSearchIndexGeneration(snapshot, "1"),
  );
  assert.deepEqual(
    oldTableGeneration.contentBytes,
    newTableGeneration.contentBytes,
  );
  assert.ok(
    oldTableGeneration.content.documents[0]?.exactTerms.includes("\uA7CE a"),
  );

  const overlay = new SearchOverlay(
    source,
    new InMemorySearchOverlayStore(),
    "1",
  );
  await withHostCaseTable(false, () => overlay.rebuild());
  const search = await withHostCaseTable(true, () =>
    overlay.search({ mode: "exact", query: "\uA7CE A", limit: 10 }),
  );

  assert.equal(search.kind, "success");
  if (search.kind !== "success") {
    assert.fail("schema-owned exact search returned a diagnostic");
  }
  assert.equal(search.result.page.totalResults, 1);
});

test("Regression Case: every emitted cursor accepts a maximum-byte query on its next page", async () => {
  const query = "\u0001".repeat(
    SEARCH_OVERLAY_BUILD_CONFIGURATION.maxQueryBytes,
  );
  const targets = ["a", "b"].map((character) => ({
    kind: "claim" as const,
    identity: character.repeat(64),
  }));
  const snapshot: SearchOverlaySourceSnapshot = {
    corpusRoot: EMPTY_CORPUS_ROOT,
    catalogRevision: 2,
    formalRecords: targets,
    catalogBindings: targets.map((target, index) => ({
      scope: { kind: "project" as const, project: "cursor-fixture" },
      key: `examples/cursor-bound/${index}`,
      displayLabel: query,
      target,
    })),
  };
  const source: SearchOverlaySource = {
    readSnapshot() {
      return snapshot;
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
  await overlay.rebuild();

  const first = await overlay.search({ mode: "exact", query, limit: 1 });
  assert.equal(first.kind, "success");
  if (first.kind !== "success") {
    assert.fail("first maximum-query page returned a diagnostic");
  }
  const cursor = first.result.page.nextCursor;
  assert.ok(cursor);
  const cursorBytes = Buffer.byteLength(cursor, "utf8");
  assert.equal(
    cursorBytes <= SEARCH_OVERLAY_BUILD_CONFIGURATION.maxCursorBytes,
    true,
    `emitted ${cursorBytes} cursor bytes above the public bound`,
  );

  const second = await overlay.search({
    mode: "exact",
    query,
    limit: 1,
    cursor,
  });
  assert.equal(second.kind, "success");
  if (second.kind !== "success") {
    assert.fail("an emitted cursor was rejected on its next page");
  }
  assert.deepEqual(
    {
      totalResults: second.result.page.totalResults,
      returnedResults: second.result.page.returnedResults,
      nextCursor: second.result.page.nextCursor,
    },
    { totalResults: 2, returnedResults: 1, nextCursor: null },
  );
});

test("cursor query digests distinguish canonical JSON strings with the same UTF-8 replacement bytes", async () => {
  const targets = ["c", "d"].map((character) => ({
    kind: "claim" as const,
    identity: character.repeat(64),
  }));
  const snapshot: SearchOverlaySourceSnapshot = {
    corpusRoot: EMPTY_CORPUS_ROOT,
    catalogRevision: 3,
    formalRecords: targets,
    catalogBindings: targets.flatMap((target, index) => [
      {
        scope: { kind: "project" as const, project: "query-fixture" },
        key: `examples/canonical-query/${index}/surrogate`,
        displayLabel: "\uD800",
        target,
      },
      {
        scope: { kind: "project" as const, project: "query-fixture" },
        key: `examples/canonical-query/${index}/replacement`,
        displayLabel: "\uFFFD",
        target,
      },
    ]),
  };
  const source: SearchOverlaySource = {
    readSnapshot() {
      return snapshot;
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
  await overlay.rebuild();
  const first = await overlay.search({
    mode: "exact",
    query: "\uD800",
    limit: 1,
  });
  assert.equal(first.kind, "success");
  if (first.kind !== "success") {
    assert.fail("canonical query fixture returned a diagnostic");
  }
  const cursor = first.result.page.nextCursor;
  assert.ok(cursor);

  const replayedForAnotherString = await overlay.search({
    mode: "exact",
    query: "\uFFFD",
    limit: 1,
    cursor,
  });
  assert.deepEqual(replayedForAnotherString, {
    kind: "diagnostic",
    code: "invalid_search_cursor",
    path: ["input", "cursor"],
    explanation:
      "The search cursor is malformed or belongs to another index or query.",
  });
});

test("recorded pre-normalization document and generation byte bounds stop source amplification", () => {
  const documentTarget = {
    kind: "claim" as const,
    identity: "e".repeat(64),
  };
  const documentError = captureBuildError({
    corpusRoot: EMPTY_CORPUS_ROOT,
    catalogRevision: 4,
    formalRecords: [documentTarget],
    catalogBindings: Array.from({ length: 32 }, (_, index) => ({
      scope: { kind: "project" as const, project: "document-bound" },
      key: `k${index.toString().padStart(2, "0")}/${"x".repeat(496)}`,
      displayLabel: "y".repeat(100),
      target: documentTarget,
    })),
  });
  assert.deepEqual(
    {
      path: documentError.path,
      expected: documentError.expected,
      exceedsBound:
        documentError.actual >
        SEARCH_OVERLAY_BUILD_CONFIGURATION.maxSourceBytesPerDocument,
    },
    {
      path: ["formalRecords", 0],
      expected: "at most 16384 UTF-8 source bytes per document",
      exceedsBound: true,
    },
  );

  const generationTargets = Array.from({ length: 1_000 }, (_, index) => ({
    kind: "claim" as const,
    identity: index.toString(16).padStart(64, "0"),
  }));
  const generationError = captureBuildError({
    corpusRoot: EMPTY_CORPUS_ROOT,
    catalogRevision: 5,
    formalRecords: generationTargets,
    catalogBindings: generationTargets.flatMap((target, targetIndex) =>
      Array.from({ length: 7 }, (_, bindingIndex) => ({
        scope: { kind: "project" as const, project: "generation-bound" },
        key:
          `g${targetIndex.toString(16).padStart(3, "0")}/${bindingIndex}/` +
          "x".repeat(293),
        displayLabel: "z".repeat(300),
        target,
      })),
    ),
  });
  assert.deepEqual(
    {
      path: generationError.path,
      expected: generationError.expected,
      exceedsBound:
        generationError.actual >
        SEARCH_OVERLAY_BUILD_CONFIGURATION.maxSourceBytesPerGeneration,
    },
    {
      path: ["source"],
      expected: "at most 4194304 UTF-8 source bytes per generation",
      exceedsBound: true,
    },
  );
});
