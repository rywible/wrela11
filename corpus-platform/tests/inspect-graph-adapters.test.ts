import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import type { AddressInfo } from "node:net";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";
import { runJsonCli } from "@wrela/corpus-platform/cli";
import { createCorpusHttpServer } from "@wrela/corpus-platform/http";
import { createLiteralMcpTools } from "@wrela/corpus-platform/mcp";

const cliPath = new URL("../apps/cli/src/main.ts", import.meta.url);
const REALIZATION_CLAIM_ID =
  "2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa";
const REALIZATION_PROOF_ID =
  "273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c";
const CERTIFICATION_MANIFEST_ID =
  "8535046bcfa877a6eab4a37f7eae42801eb4e4ead37ead4967d88d873cc18098";

test("core JSON CLI HTTP and MCP preserve inspect and graph golden results", async (context) => {
  const operations = await createFixtureCorpusOperations();
  const server = createCorpusHttpServer(operations);
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  context.after(() => server.close());
  const address = server.address() as AddressInfo;
  const tools = createLiteralMcpTools(operations);
  const requests = [
    {
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      operation: "corpus_inspect",
      input: {
        generation: 1,
        kind: "claim",
        identity: REALIZATION_CLAIM_ID,
      },
    },
    {
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      operation: "corpus_inspect",
      input: {
        generation: 1,
        kind: "certification_manifest",
        identity: CERTIFICATION_MANIFEST_ID,
      },
    },
    {
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      operation: "corpus_inspect",
      input: {
        generation: 1,
        kind: "proof",
        identity: REALIZATION_PROOF_ID,
      },
    },
    {
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      operation: "corpus_graph",
      input: {
        generation: 1,
        node: {
          kind: "proof",
          identity: REALIZATION_PROOF_ID,
        },
        direction: "upstream",
        bounds: {
          maxDepth: 3,
          maxNodes: 10,
          maxEdges: 10,
          maxWork: 10,
        },
      },
    },
    {
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      operation: "corpus_graph",
      input: {
        generation: 1,
        node: {
          kind: "certification_manifest",
          identity: CERTIFICATION_MANIFEST_ID,
        },
        direction: "upstream",
        bounds: {
          maxDepth: 1,
          maxNodes: 20,
          maxEdges: 20,
          maxWork: 20,
        },
      },
    },
  ] as const;

  for (const request of requests) {
    const core = await operations.invoke(request);
    const cli = spawnSync(process.execPath, [cliPath.pathname], {
      encoding: "utf8",
      input: `${JSON.stringify(request)}\n`,
    });
    const httpResponse = await fetch(
      `http://127.0.0.1:${address.port}/operations/${request.operation}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          authoringProtocolVersion: request.authoringProtocolVersion,
          input: request.input,
        }),
      },
    );
    const tool = tools.find(({ name }) => name === request.operation);
    assert.ok(tool);
    const mcp = await tool.invoke({
      authoringProtocolVersion: request.authoringProtocolVersion,
      input: request.input,
    });

    assert.deepEqual(
      {
        operation: request.operation,
        core,
        cli: {
          status: cli.status,
          stderr: cli.stderr,
          envelope: JSON.parse(cli.stdout),
        },
        http: {
          status: httpResponse.status,
          contentType: httpResponse.headers.get("content-type"),
          envelope: await httpResponse.json(),
        },
        mcp: {
          structuredContent: mcp.structuredContent,
          textContent: JSON.parse(mcp.content[0].text),
        },
      },
      {
        operation: request.operation,
        core,
        cli: {
          status: 0,
          stderr: "",
          envelope: core,
        },
        http: {
          status: 200,
          contentType: "application/json; charset=utf-8",
          envelope: core,
        },
        mcp: {
          structuredContent: core,
          textContent: core,
        },
      },
    );
  }
});

test("inspection diagnostics retain their stable meaning through every adapter", async (context) => {
  const operations = await createFixtureCorpusOperations();
  const server = createCorpusHttpServer(operations);
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  context.after(() => server.close());
  const address = server.address() as AddressInfo;
  const tools = createLiteralMcpTools(operations);
  const bounds = {
    maxDepth: 1,
    maxNodes: 2,
    maxEdges: 1,
    maxWork: 1,
  };
  const cases = [
    {
      operation: "corpus_inspect",
      input: { generation: 1, kind: "claim", identity: "BAD" },
      code: "malformed_identity",
    },
    {
      operation: "corpus_inspect",
      input: {
        generation: 1,
        kind: "proof",
        identity: REALIZATION_CLAIM_ID,
      },
      code: "kind_mismatch",
    },
    {
      operation: "corpus_graph",
      input: {
        generation: 1,
        node: { kind: "claim", identity: "00".repeat(32) },
        direction: "upstream",
        bounds,
      },
      code: "unknown_identity",
    },
    {
      operation: "corpus_graph",
      input: {
        generation: 2,
        node: { kind: "proof", identity: REALIZATION_PROOF_ID },
        direction: "upstream",
        bounds,
      },
      code: "generation_unavailable",
    },
  ] as const;

  for (const fixture of cases) {
    const request = {
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      operation: fixture.operation,
      input: fixture.input,
    };
    const core = await operations.invoke(request);
    const cli = await runJsonCli(operations, JSON.stringify(request));
    const httpResponse = await fetch(
      `http://127.0.0.1:${address.port}/operations/${fixture.operation}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          authoringProtocolVersion: request.authoringProtocolVersion,
          input: request.input,
        }),
      },
    );
    const tool = tools.find(({ name }) => name === fixture.operation);
    assert.ok(tool);
    const mcp = await tool.invoke({
      authoringProtocolVersion: request.authoringProtocolVersion,
      input: request.input,
    });

    assert.deepEqual(
      {
        expectedCode: fixture.code,
        core,
        cli: {
          exitCode: cli.exitCode,
          stderr: cli.stderr,
          envelope: JSON.parse(cli.stdout),
        },
        http: {
          status: httpResponse.status,
          envelope: await httpResponse.json(),
        },
        mcp: mcp.structuredContent,
      },
      {
        expectedCode: core.outcome.code,
        core,
        cli: {
          exitCode: 1,
          stderr: "",
          envelope: core,
        },
        http: {
          status: 400,
          envelope: core,
        },
        mcp: core,
      },
    );
  }
});
