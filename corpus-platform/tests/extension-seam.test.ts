import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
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
        "corpus_graph",
        "corpus_inspect",
        "corpus_status",
        "fixture_echo",
      ],
      mcpToolNames: [
        "corpus_graph",
        "corpus_inspect",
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
        "corpus_graph",
        "corpus_inspect",
        "corpus_status",
        "fixture_echo",
      ],
    },
  );
});
