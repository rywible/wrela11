import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  FIXTURE_CORPUS_STATE,
  createFixtureCorpusOperations,
  createOperationService,
  type OperationDefinition,
} from "@wrela/corpus-platform";
import { createLiteralMcpTools } from "@wrela/corpus-platform/mcp";

test("a feature-local operation is discovered without a central registry edit", async () => {
  const operations = await createFixtureCorpusOperations({
    additionalOperationDirectories: [
      new URL("./fixtures/operations/", import.meta.url),
    ],
  });

  const extension = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "fixture_echo",
    input: {
      value: "hello",
    },
  });
  const status = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_status",
    input: {},
  });
  if (!("result" in status)) {
    assert.fail("corpus_status returned a diagnostic");
  }

  assert.deepEqual(
    {
      operationNames: operations.list().map(({ name }) => name),
      mcpToolNames: createLiteralMcpTools(operations).map(({ name }) => name),
      extension,
      statusCapabilities: (
        status.result as { readonly supportedCapabilities: readonly string[] }
      ).supportedCapabilities,
    },
    {
      operationNames: [
        "corpus_bind_name",
        "corpus_delete_index",
        "corpus_graph",
        "corpus_index_status",
        "corpus_inspect",
        "corpus_rebuild_index",
        "corpus_resolve_name",
        "corpus_search",
        "corpus_status",
        "fixture_echo",
      ],
      mcpToolNames: [
        "corpus_bind_name",
        "corpus_delete_index",
        "corpus_graph",
        "corpus_index_status",
        "corpus_inspect",
        "corpus_rebuild_index",
        "corpus_resolve_name",
        "corpus_search",
        "corpus_status",
        "fixture_echo",
      ],
      extension: {
        authoringProtocolVersion: "1.0",
        operation: "fixture_echo",
        outcome: {
          kind: "success",
          code: "ok",
        },
        stage: "complete",
        observedCorpusRoot:
          "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
        result: {
          echoed: "hello",
        },
      },
      statusCapabilities: [
        "corpus_bind_name",
        "corpus_delete_index",
        "corpus_graph",
        "corpus_index_status",
        "corpus_inspect",
        "corpus_rebuild_index",
        "corpus_resolve_name",
        "corpus_search",
        "corpus_status",
        "fixture_echo",
      ],
    },
  );
});

test("the existing two-argument operation-service seam remains compatible", async () => {
  const fixture: OperationDefinition<Record<string, never>, string> = {
    name: "fixture_compatibility",
    description: "Characterize the original operation-service construction seam.",
    inputSchema: { type: "object", additionalProperties: false },
    accepts(input): input is Record<string, never> {
      return (
        typeof input === "object" &&
        input !== null &&
        !Array.isArray(input) &&
        Object.keys(input).length === 0
      );
    },
    execute() {
      return { kind: "success", result: "compatible" };
    },
  };
  const operations = createOperationService(FIXTURE_CORPUS_STATE, [fixture]);

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "fixture_compatibility",
    input: {},
  });

  assert.deepEqual(
    {
      outcome: response.outcome,
      result: "result" in response ? response.result : null,
    },
    {
      outcome: { kind: "success", code: "ok" },
      result: "compatible",
    },
  );
});

test("discovery rejects malformed write compatibility metadata before exposure", async () => {
  await assert.rejects(
    createFixtureCorpusOperations({
      additionalOperationDirectories: [
        new URL("./fixtures/malformed-operations/", import.meta.url),
      ],
    }),
    /fixture-malformed\.operation\.mjs does not export a valid operation contribution/,
  );
});

test("discovery rejects accessor metadata before it can downgrade a write", async () => {
  await assert.rejects(
    createFixtureCorpusOperations({
      additionalOperationDirectories: [
        new URL("./fixtures/accessor-operations/", import.meta.url),
      ],
    }),
    /fixture-accessor\.operation\.mjs does not export a valid operation contribution/,
  );
});
