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
          },
          extensions: {
            type: "object",
            additionalProperties: true,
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

test("literal MCP schema lets unsupported string versions reach the shared diagnostic", async () => {
  const operations = await createFixtureCorpusOperations();
  const tool = createLiteralMcpTools(operations).find(
    ({ name }) => name === "corpus_status",
  );
  assert.ok(tool);

  const schema = tool.inputSchema as {
    readonly properties: {
      readonly authoringProtocolVersion: {
        readonly type?: unknown;
        readonly const?: unknown;
      };
    };
  };
  const versionSchema = schema.properties.authoringProtocolVersion;
  const schemaAcceptsUnsupportedVersion =
    versionSchema.type === "string" &&
    (!("const" in versionSchema) || versionSchema.const === "2.0");
  const response = await tool.invoke({
    authoringProtocolVersion: "2.0",
    input: {},
  });

  assert.deepEqual(
    {
      versionSchema,
      schemaAcceptsUnsupportedVersion,
      outcome: response.structuredContent.outcome,
      stage: response.structuredContent.stage,
    },
    {
      versionSchema: {
        type: "string",
      },
      schemaAcceptsUnsupportedVersion: true,
      outcome: {
        kind: "diagnostic",
        code: "unsupported_authoring_protocol",
      },
      stage: "request_validation",
    },
  );
});
