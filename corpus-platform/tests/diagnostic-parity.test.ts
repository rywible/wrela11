import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import type { AddressInfo } from "node:net";
import test from "node:test";

import { createFixtureCorpusOperations } from "@wrela/corpus-platform";
import { createCorpusHttpServer } from "@wrela/corpus-platform/http";
import { createLiteralMcpTools } from "@wrela/corpus-platform/mcp";

const cliPath = new URL("../apps/cli/src/main.ts", import.meta.url);

test("all public adapters preserve the invalid_request diagnostic envelope", async (context) => {
  const operations = await createFixtureCorpusOperations();
  const expected = await operations.invoke(null);

  const cli = spawnSync(process.execPath, [cliPath.pathname], {
    encoding: "utf8",
    input: "{",
  });

  const server = createCorpusHttpServer(operations);
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  context.after(() => server.close());
  const address = server.address() as AddressInfo;
  const http = await fetch(
    `http://127.0.0.1:${address.port}/operations/corpus_status`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: "{",
    },
  );

  const statusTool = createLiteralMcpTools(operations).find(
    ({ name }) => name === "corpus_status",
  );
  assert.ok(statusTool);
  const mcp = await statusTool.invoke(null);

  assert.deepEqual(
    {
      coreCode: expected.outcome.code,
      cli: {
        status: cli.status,
        stderr: cli.stderr,
        body: cli.stdout === "" ? null : JSON.parse(cli.stdout),
      },
      http: {
        status: http.status,
        body: await http.json(),
      },
      mcp: mcp.structuredContent,
    },
    {
      coreCode: "invalid_request",
      cli: {
        status: 1,
        stderr: "",
        body: expected,
      },
      http: {
        status: 400,
        body: expected,
      },
      mcp: expected,
    },
  );
});

test("all public adapters preserve stable protocol-version diagnostic fields", async (context) => {
  const operations = await createFixtureCorpusOperations();
  const request = {
    authoringProtocolVersion: "2.0",
    operation: "corpus_status",
    input: {},
  };
  const core = await operations.invoke(request);

  const cli = spawnSync(process.execPath, [cliPath.pathname], {
    encoding: "utf8",
    input: JSON.stringify(request),
  });

  const server = createCorpusHttpServer(operations);
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  context.after(() => server.close());
  const address = server.address() as AddressInfo;
  const http = await fetch(
    `http://127.0.0.1:${address.port}/operations/corpus_status`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        authoringProtocolVersion: request.authoringProtocolVersion,
        input: request.input,
      }),
    },
  );

  const statusTool = createLiteralMcpTools(operations).find(
    ({ name }) => name === "corpus_status",
  );
  assert.ok(statusTool);
  const mcp = await statusTool.invoke({
    authoringProtocolVersion: request.authoringProtocolVersion,
    input: request.input,
  });

  function stableDiagnosticFields(value: unknown) {
    const envelope = value as {
      readonly authoringProtocolVersion: string;
      readonly operation: string | null;
      readonly outcome: { readonly kind: string; readonly code: string };
      readonly stage: string;
      readonly observedCorpusRoot: string;
      readonly diagnostic: {
        readonly path: readonly (string | number)[];
        readonly expected?: string;
        readonly actual?: unknown;
      };
    };

    return {
      authoringProtocolVersion: envelope.authoringProtocolVersion,
      operation: envelope.operation,
      outcome: envelope.outcome,
      stage: envelope.stage,
      observedCorpusRoot: envelope.observedCorpusRoot,
      diagnostic: {
        path: envelope.diagnostic.path,
        expected: envelope.diagnostic.expected,
        actual: envelope.diagnostic.actual,
      },
    };
  }

  const golden = {
    authoringProtocolVersion: "1.0",
    operation: "corpus_status",
    outcome: {
      kind: "diagnostic",
      code: "unsupported_authoring_protocol",
    },
    stage: "request_validation",
    observedCorpusRoot:
      "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    diagnostic: {
      path: ["authoringProtocolVersion"],
      expected: "1.0",
      actual: "2.0",
    },
  };

  assert.deepEqual(
    {
      cliStatus: cli.status,
      cliStderr: cli.stderr,
      core: stableDiagnosticFields(core),
      cli: stableDiagnosticFields(JSON.parse(cli.stdout)),
      httpStatus: http.status,
      http: stableDiagnosticFields(await http.json()),
      mcp: stableDiagnosticFields(mcp.structuredContent),
    },
    {
      cliStatus: 1,
      cliStderr: "",
      core: golden,
      cli: golden,
      httpStatus: 400,
      http: golden,
      mcp: golden,
    },
  );
});
