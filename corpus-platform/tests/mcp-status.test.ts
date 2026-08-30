import assert from "node:assert/strict";
import test from "node:test";

import { createLiteralMcpTools } from "@wrela/corpus-platform/mcp";
import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";

test("literal MCP corpus_status tool returns the core envelope as structured content", async () => {
  const operations = await createFixtureCorpusOperations();
  const tools = createLiteralMcpTools(operations);
  const tool = tools.find(({ name }) => name === "corpus_status");
  assert.ok(tool);

  const expected = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_status",
    input: {},
  });
  const result = await tool.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    input: {},
  });

  assert.deepEqual(
    {
      name: tool.name,
      inputSchema: tool.inputSchema,
      structuredContent: result.structuredContent,
    },
    {
      name: "corpus_status",
      inputSchema: {
        type: "object",
        properties: {
          authoringProtocolVersion: {
            type: "string",
            const: "1.0",
          },
          input: {
            type: "object",
            additionalProperties: false,
          },
        },
        required: ["authoringProtocolVersion", "input"],
        additionalProperties: false,
      },
      structuredContent: expected,
    },
  );
});
