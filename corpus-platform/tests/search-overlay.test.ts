import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";

const OFFICIAL_CORPUS_ROOT =
  "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f";
const FIXTURE_INDEX_GENERATION =
  "sha256:fb4bfa66bdec212282c277c0b91dbf0da68ba9ca847e3d0afcc5fae7c9a64c1e";
const EMPTY_SET_OBJECT_ID =
  "6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032";
const UNIQUENESS_CLAIM_ID =
  "100c7f340a44f7c889c70e43d340305e94446b70a34233214d949011396d3c0f";
const REALIZATION_CLAIM_ID =
  "2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa";
const UNIQUENESS_PROOF_ID =
  "e2e7dcf686062e3c9ad3ff0a6b918f9d92b0b6663fd263f1bb5cf7889f4b3b2c";
const REALIZATION_PROOF_ID =
  "273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c";

test("exact search returns one deterministic result from a source-bound immutable index", async () => {
  const operations = await createFixtureCorpusOperations();

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_search",
    input: {
      mode: "exact",
      query: EMPTY_SET_OBJECT_ID,
      limit: 10,
    },
  });

  assert.equal(response.outcome.kind, "success");
  if (!("result" in response)) {
    assert.fail("corpus_search returned a diagnostic");
  }

  const result = response.result as {
    readonly source: {
      readonly corpusRoot: string;
      readonly catalogRevision: number;
      readonly searchOverlaySchema: string;
      readonly indexGeneration: string;
    };
    readonly page: {
      readonly limit: number;
      readonly totalResults: number;
      readonly returnedResults: number;
      readonly nextCursor: string | null;
    };
    readonly results: readonly unknown[];
  };

  assert.match(result.source.indexGeneration, /^sha256:[0-9a-f]{64}$/);
  assert.equal(result.source.indexGeneration, FIXTURE_INDEX_GENERATION);
  assert.deepEqual(
    {
      source: {
        corpusRoot: result.source.corpusRoot,
        catalogRevision: result.source.catalogRevision,
        searchOverlaySchema: result.source.searchOverlaySchema,
      },
      page: result.page,
      results: result.results,
    },
    {
      source: {
        corpusRoot: OFFICIAL_CORPUS_ROOT,
        catalogRevision: 0,
        searchOverlaySchema: "1",
      },
      page: {
        limit: 10,
        totalResults: 1,
        returnedResults: 1,
        nextCursor: null,
      },
      results: [
        {
          target: {
            kind: "derived_object",
            identity: EMPTY_SET_OBJECT_ID,
          },
          bindings: [],
        },
      ],
    },
  );
});

test("prefix search uses stable source ordering", async () => {
  const operations = await createFixtureCorpusOperations();

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_search",
    input: {
      mode: "prefix",
      query: "2",
      limit: 10,
    },
  });

  assert.equal(response.outcome.kind, "success");
  if (!("result" in response)) {
    assert.fail("corpus_search returned a diagnostic");
  }

  const result = response.result as {
    readonly page: unknown;
    readonly results: readonly unknown[];
  };
  assert.deepEqual({ page: result.page, results: result.results }, {
    page: {
      limit: 10,
      totalResults: 2,
      returnedResults: 2,
      nextCursor: null,
    },
    results: [
      { target: { kind: "claim", identity: REALIZATION_CLAIM_ID }, bindings: [] },
      { target: { kind: "proof", identity: REALIZATION_PROOF_ID }, bindings: [] },
    ],
  });
});

test("token search uses native formal kinds and keeps stable ordering", async () => {
  const operations = await createFixtureCorpusOperations();

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_search",
    input: {
      mode: "token",
      query: "CLAIM",
      limit: 10,
    },
  });

  assert.equal(response.outcome.kind, "success");
  if (!("result" in response)) {
    assert.fail("corpus_search returned a diagnostic");
  }
  const result = response.result as {
    readonly page: unknown;
    readonly results: readonly unknown[];
  };

  assert.deepEqual(
    { page: result.page, results: result.results },
    {
      page: {
        limit: 10,
        totalResults: 2,
        returnedResults: 2,
        nextCursor: null,
      },
      results: [
        { target: { kind: "claim", identity: UNIQUENESS_CLAIM_ID }, bindings: [] },
        { target: { kind: "claim", identity: REALIZATION_CLAIM_ID }, bindings: [] },
      ],
    },
  );
});

test("search pagination uses an explicit stable cursor", async () => {
  const operations = await createFixtureCorpusOperations();
  const firstRequest = {
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_search",
    input: {
      mode: "token",
      query: "proof",
      limit: 1,
    },
  } as const;

  const first = await operations.invoke(firstRequest);
  assert.equal(first.outcome.kind, "success");
  if (!("result" in first)) {
    assert.fail("first corpus_search page returned a diagnostic");
  }
  const firstResult = first.result as {
    readonly page: {
      readonly nextCursor: string | null;
    };
    readonly results: readonly unknown[];
  };
  assert.equal(typeof firstResult.page.nextCursor, "string");

  const secondRequest = {
    ...firstRequest,
    input: {
      ...firstRequest.input,
      cursor: firstResult.page.nextCursor,
    },
  };
  const [second, replay] = await Promise.all([
    operations.invoke(secondRequest),
    operations.invoke(secondRequest),
  ]);
  assert.deepEqual(second, replay);
  assert.equal(second.outcome.kind, "success");
  if (!("result" in second)) {
    assert.fail("second corpus_search page returned a diagnostic");
  }

  const secondResult = second.result as {
    readonly page: unknown;
    readonly results: readonly unknown[];
  };
  assert.deepEqual(
    {
      firstPage: firstResult.page,
      firstResults: firstResult.results,
      secondPage: secondResult.page,
      secondResults: secondResult.results,
    },
    {
      firstPage: {
        limit: 1,
        totalResults: 2,
        returnedResults: 1,
        nextCursor: firstResult.page.nextCursor,
      },
      firstResults: [
        { target: { kind: "proof", identity: REALIZATION_PROOF_ID }, bindings: [] },
      ],
      secondPage: {
        limit: 1,
        totalResults: 2,
        returnedResults: 1,
        nextCursor: null,
      },
      secondResults: [
        { target: { kind: "proof", identity: UNIQUENESS_PROOF_ID }, bindings: [] },
      ],
    },
  );
});

test("search rejects query and page bounds with stable structured diagnostics", async () => {
  const operations = await createFixtureCorpusOperations();
  const cases = [
    {
      input: { mode: "token", query: "", limit: 10 },
      code: "invalid_search_query",
      path: ["input", "query"],
      expected: "a query containing at least one ASCII letter or digit",
      actual: "",
    },
    {
      input: { mode: "exact", query: "x".repeat(257), limit: 10 },
      code: "search_query_too_large",
      path: ["input", "query"],
      expected: "at most 256 UTF-8 bytes",
      actual: 257,
    },
    {
      input: { mode: "prefix", query: "wrela11", limit: 51 },
      code: "search_page_size_out_of_bounds",
      path: ["input", "limit"],
      expected: "an integer from 1 through 50",
      actual: 51,
    },
  ] as const;

  const responses = await Promise.all(
    cases.map(({ input }) =>
      operations.invoke({
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        operation: "corpus_search",
        input,
      }),
    ),
  );

  assert.deepEqual(
    responses.map((response) => {
      assert.equal(response.outcome.kind, "diagnostic");
      if (!("diagnostic" in response)) {
        assert.fail("bounded corpus_search unexpectedly succeeded");
      }
      return {
        code: response.outcome.code,
        stage: response.stage,
        path: response.diagnostic.path,
        expected: response.diagnostic.expected,
        actual: response.diagnostic.actual,
      };
    }),
    cases.map(({ code, path, expected, actual }) => ({
      code,
      stage: "search",
      path,
      expected,
      actual,
    })),
  );
});

test("search cursors are bound to their immutable generation, query, and valid offset", async () => {
  const operations = await createFixtureCorpusOperations();
  const first = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_search",
    input: { mode: "token", query: "claim", limit: 1 },
  });
  assert.equal(first.outcome.kind, "success");
  if (!("result" in first)) {
    assert.fail("first cursor page returned a diagnostic");
  }
  const cursor = (first.result as {
    readonly page: { readonly nextCursor: string | null };
  }).page.nextCursor;
  assert.ok(cursor);
  const decoded = JSON.parse(
    Buffer.from(cursor, "base64url").toString("utf8"),
  ) as Record<string, unknown>;
  const outOfRangeCursor = Buffer.from(
    JSON.stringify({ ...decoded, offset: 99 }),
    "utf8",
  ).toString("base64url");

  const responses = await Promise.all([
    operations.invoke({
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      operation: "corpus_search",
      input: {
        mode: "token",
        query: "proof",
        limit: 1,
        cursor,
      },
    }),
    operations.invoke({
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      operation: "corpus_search",
      input: {
        mode: "token",
        query: "claim",
        limit: 1,
        cursor: outOfRangeCursor,
      },
    }),
  ]);

  assert.deepEqual(
    responses.map((response) => ({
      outcome: response.outcome,
      stage: response.stage,
      path:
        "diagnostic" in response ? response.diagnostic.path : undefined,
    })),
    [
      {
        outcome: { kind: "diagnostic", code: "invalid_search_cursor" },
        stage: "search",
        path: ["input", "cursor"],
      },
      {
        outcome: { kind: "diagnostic", code: "invalid_search_cursor" },
        stage: "search",
        path: ["input", "cursor"],
      },
    ],
  );
});
