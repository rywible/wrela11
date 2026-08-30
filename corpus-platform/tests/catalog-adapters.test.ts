import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
  type OperationEnvelope,
} from "@wrela/corpus-platform";
import { runJsonCli } from "@wrela/corpus-platform/cli";
import { createCorpusHttpServer } from "@wrela/corpus-platform/http";
import { createLiteralMcpTools } from "@wrela/corpus-platform/mcp";

const CORPUS_ROOT =
  "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const CLAIM_ID =
  "bac4fc5e027099568f1c51d8893921bb3566682836bdf96a1a041e4f0695ec2b";
const PROOF_ID =
  "96f6849111ff7dc7aa0a0592dc6d94d279b4d5ff5e7840d85567df8bd307a828";
const FORMAL_OBJECT_ID =
  "6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032";

type Invoke = (
  operation: string,
  input: unknown,
) => Promise<OperationEnvelope>;

function operationRequest(operation: string, input: unknown) {
  return {
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation,
    input,
  };
}

async function exerciseCatalogContract(invoke: Invoke) {
  const scope = { kind: "public" } as const;
  const key = "wrela11/set/empty";
  const initialInput = {
    expectedCorpusRoot: CORPUS_ROOT,
    expectedRevision: null,
    scope,
    key,
    displayLabel: "∅",
    targetKind: "claim",
    targetIdentity: CLAIM_ID,
  };

  return [
    await invoke("corpus_bind_name", initialInput),
    await invoke("corpus_bind_name", initialInput),
    await invoke("corpus_resolve_name", { scope, key }),
    await invoke("corpus_bind_name", {
      ...initialInput,
      expectedRevision: 1,
      targetKind: "proof",
      targetIdentity: PROOF_ID,
    }),
    await invoke("corpus_bind_name", {
      ...initialInput,
      expectedRevision: 1,
      targetKind: "formal_object",
      targetIdentity: FORMAL_OBJECT_ID,
    }),
    await invoke("corpus_resolve_name", { scope, key, revision: 1 }),
  ];
}

test("core JSON CLI HTTP and MCP share one fixture-backed Name Binding contract", async (context) => {
  const coreOperations = await createFixtureCorpusOperations();
  const core = await exerciseCatalogContract((operation, input) =>
    coreOperations.invoke(operationRequest(operation, input), {
      transport: "core",
      authenticated: { subject: "contract-agent" },
    }),
  );

  const cliOperations = await createFixtureCorpusOperations();
  const cli = await exerciseCatalogContract(async (operation, input) => {
    const result = await runJsonCli(
      cliOperations,
      JSON.stringify(operationRequest(operation, input)),
      {
        transport: "cli",
        authenticated: { subject: "contract-agent" },
      },
    );
    return JSON.parse(result.stdout) as OperationEnvelope;
  });

  const httpOperations = await createFixtureCorpusOperations();
  const server = createCorpusHttpServer(httpOperations, {
    resolveRequestContext() {
      return {
        transport: "http",
        authenticated: { subject: "contract-agent" },
      };
    },
  });
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  context.after(() => server.close());
  const address = server.address() as AddressInfo;
  const http = await exerciseCatalogContract(async (operation, input) => {
    const response = await fetch(
      `http://127.0.0.1:${address.port}/operations/${operation}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
          input,
        }),
      },
    );
    return (await response.json()) as OperationEnvelope;
  });

  const mcpOperations = await createFixtureCorpusOperations();
  const tools = createLiteralMcpTools(mcpOperations, {
    resolveRequestContext() {
      return {
        transport: "mcp",
        authenticated: { subject: "contract-agent" },
      };
    },
  });
  const mcp = await exerciseCatalogContract(async (operation, input) => {
    const tool = tools.find(({ name }) => name === operation);
    assert.ok(tool);
    const result = await tool.invoke({
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      input,
    });
    return result.structuredContent;
  });

  assert.deepEqual({ cli, http, mcp }, { cli: core, http: core, mcp: core });
  assert.deepEqual(
    core.map((envelope) => ({
      operation: envelope.operation,
      outcome: envelope.outcome,
      stage: envelope.stage,
      disposition:
        "result" in envelope &&
        typeof envelope.result === "object" &&
        envelope.result !== null &&
        "disposition" in envelope.result
          ? envelope.result.disposition
          : null,
    })),
    [
      {
        operation: "corpus_bind_name",
        outcome: { kind: "success", code: "ok" },
        stage: "complete",
        disposition: "created",
      },
      {
        operation: "corpus_bind_name",
        outcome: { kind: "success", code: "ok" },
        stage: "complete",
        disposition: "unchanged",
      },
      {
        operation: "corpus_resolve_name",
        outcome: { kind: "success", code: "ok" },
        stage: "complete",
        disposition: null,
      },
      {
        operation: "corpus_bind_name",
        outcome: { kind: "success", code: "ok" },
        stage: "complete",
        disposition: "updated",
      },
      {
        operation: "corpus_bind_name",
        outcome: { kind: "diagnostic", code: "catalog_conflict" },
        stage: "catalog_update",
        disposition: null,
      },
      {
        operation: "corpus_resolve_name",
        outcome: { kind: "success", code: "ok" },
        stage: "complete",
        disposition: null,
      },
    ],
  );
});
