import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
  type OperationRequestContext,
} from "@wrela/corpus-platform";
import { runJsonCli } from "@wrela/corpus-platform/cli";
import { createCorpusHttpServer } from "@wrela/corpus-platform/http";
import { createLiteralMcpTools } from "@wrela/corpus-platform/mcp";

function successfulRequestContext(value: unknown): unknown {
  const envelope = value as {
    readonly result?: { readonly requestContext?: unknown };
  };
  return envelope.result?.requestContext;
}

test("CLI HTTP and MCP hand authenticated request context to contributed operations", async (context) => {
  const operations = await createFixtureCorpusOperations({
    additionalOperationDirectories: [
      new URL("./fixtures/context-operations/", import.meta.url),
    ],
  });
  const contexts = {
    core: {
      transport: "core",
      authenticated: { subject: "fixture-agent" },
    },
    cli: {
      transport: "cli",
      authenticated: { subject: "fixture-agent" },
    },
    http: {
      transport: "http",
      authenticated: { subject: "fixture-agent" },
    },
    mcp: {
      transport: "mcp",
      authenticated: { subject: "fixture-agent" },
    },
  } as const satisfies Record<string, OperationRequestContext>;
  const request = {
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "fixture_context",
    input: {},
    requestContext: {
      transport: "core",
      authenticated: { subject: "spoofed-json-subject" },
    },
  };

  const core = await operations.invoke(request, contexts.core);
  const cli = await runJsonCli(
    operations,
    JSON.stringify(request),
    contexts.cli,
  );

  const server = createCorpusHttpServer(operations, {
    resolveRequestContext() {
      return contexts.http;
    },
  });
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  context.after(() => server.close());
  const address = server.address() as AddressInfo;
  const httpResponse = await fetch(
    `http://127.0.0.1:${address.port}/operations/fixture_context`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        authoringProtocolVersion: request.authoringProtocolVersion,
        input: request.input,
        requestContext: request.requestContext,
      }),
    },
  );
  const http = await httpResponse.json();

  const tool = createLiteralMcpTools(operations, {
    resolveRequestContext() {
      return contexts.mcp;
    },
  }).find(({ name }) => name === "fixture_context");
  assert.ok(tool);
  const mcp = await tool.invoke({
    authoringProtocolVersion: request.authoringProtocolVersion,
    input: request.input,
  });

  assert.deepEqual(
    {
      core: successfulRequestContext(core),
      cli: successfulRequestContext(JSON.parse(cli.stdout)),
      http: successfulRequestContext(http),
      mcp: successfulRequestContext(mcp.structuredContent),
    },
    contexts,
  );
});
