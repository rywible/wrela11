import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import type { AddressInfo } from "node:net";
import test from "node:test";

import {
  createFixtureCorpusOperations,
  type OperationEnvelope,
} from "@wrela/corpus-platform";
import { runJsonCli } from "@wrela/corpus-platform/cli";
import { createCorpusHttpServer } from "@wrela/corpus-platform/http";
import {
  createLiteralMcpTools,
  invokeLiteralMcpTool,
} from "@wrela/corpus-platform/mcp";
import { fixtureOperationRequest } from "./fixture-compatibility.ts";

const cliPath = new URL("../apps/cli/src/main.ts", import.meta.url);

interface WorkflowRequest {
  readonly operation: string;
  readonly input: unknown;
}

const WORKFLOW = [
  {
    operation: "corpus_search",
    input: { mode: "token", query: "claim", limit: 1 },
  },
  { operation: "corpus_delete_index", input: {} },
  {
    operation: "corpus_search",
    input: {
      mode: "exact",
      query:
        "6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032",
      limit: 10,
    },
  },
  { operation: "corpus_index_status", input: {} },
  { operation: "corpus_rebuild_index", input: {} },
  {
    operation: "corpus_search",
    input: { mode: "prefix", query: "2", limit: 10 },
  },
] as const satisfies readonly WorkflowRequest[];

function request({ operation, input }: WorkflowRequest) {
  return fixtureOperationRequest(operation, input);
}

test(
  "core JSON CLI HTTP and MCP preserve the complete Search Overlay workflow",
  { timeout: 5_000 },
  async (context) => {
    const coreOperations = await createFixtureCorpusOperations();
    const core: OperationEnvelope[] = [];
    for (const step of WORKFLOW) {
      core.push(await coreOperations.invoke(request(step)));
    }

    const cliOperations = await createFixtureCorpusOperations();
    const cli: OperationEnvelope[] = [];
    const cliExitCodes: number[] = [];
    for (const step of WORKFLOW) {
      const result = await runJsonCli(
        cliOperations,
        JSON.stringify(request(step)),
      );
      cli.push(JSON.parse(result.stdout) as OperationEnvelope);
      cliExitCodes.push(result.exitCode);
      assert.equal(result.stderr, "");
    }

    const httpOperations = await createFixtureCorpusOperations();
    const server = createCorpusHttpServer(httpOperations);
    server.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    context.after(() => server.close());
    const address = server.address() as AddressInfo;
    const http: OperationEnvelope[] = [];
    const httpStatuses: number[] = [];
    for (const step of WORKFLOW) {
      const operationRequest = request(step);
      const response = await fetch(
        `http://127.0.0.1:${address.port}/operations/${step.operation}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            authoringProtocolVersion:
              operationRequest.authoringProtocolVersion,
            writePreconditions: operationRequest.writePreconditions,
            input: operationRequest.input,
          }),
          signal: AbortSignal.timeout(1_000),
        },
      );
      http.push((await response.json()) as OperationEnvelope);
      httpStatuses.push(response.status);
    }

    const mcpOperations = await createFixtureCorpusOperations();
    const mcp: OperationEnvelope[] = [];
    for (const step of WORKFLOW) {
      const operationRequest = request(step);
      const response = await invokeLiteralMcpTool(
        mcpOperations,
        step.operation,
        {
          authoringProtocolVersion:
            operationRequest.authoringProtocolVersion,
          writePreconditions: operationRequest.writePreconditions,
          input: operationRequest.input,
        },
      );
      mcp.push(response.structuredContent);
    }

    assert.deepEqual(
      {
        cli,
        http,
        mcp,
        cliExitCodes,
        httpStatuses,
        mcpToolNames: createLiteralMcpTools(mcpOperations).map(
          ({ name }) => name,
        ),
      },
      {
        cli: core,
        http: core,
        mcp: core,
        cliExitCodes: [0, 0, 1, 0, 0, 0],
        httpStatuses: [200, 200, 400, 200, 200, 200],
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
        ],
      },
    );
  },
);

test("the JSON CLI executable performs deterministic Search Overlay queries without prose", async () => {
  const operationRequest = request(WORKFLOW[0]);
  const operations = await createFixtureCorpusOperations();
  const expected = await operations.invoke(operationRequest);

  const cli = spawnSync(process.execPath, [cliPath.pathname], {
    encoding: "utf8",
    input: `${JSON.stringify(operationRequest)}\n`,
    timeout: 2_000,
  });

  assert.deepEqual(
    {
      status: cli.status,
      stderr: cli.stderr,
      response: JSON.parse(cli.stdout),
    },
    {
      status: 0,
      stderr: "",
      response: expected,
    },
  );
});
