import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";
import { runJsonCli } from "@wrela/corpus-platform/cli";
import { createCorpusHttpServer } from "@wrela/corpus-platform/http";
import { createLiteralMcpTools } from "@wrela/corpus-platform/mcp";

function stableEnvelope(value: unknown) {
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

test("contributed domain diagnostics and thrown failures remain structured across public surfaces", async (context) => {
  const operations = await createFixtureCorpusOperations({
    additionalOperationDirectories: [
      new URL("./fixtures/outcome-operations/", import.meta.url),
    ],
  });
  const server = createCorpusHttpServer(operations);
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  context.after(() => server.close());
  const address = server.address() as AddressInfo;
  const tool = createLiteralMcpTools(operations).find(
    ({ name }) => name === "fixture_outcome",
  );
  assert.ok(tool);

  const cases = [
    {
      behavior: "domain_diagnostic",
      httpStatus: 400,
      diagnostic: {
        authoringProtocolVersion: "1.0",
        operation: "fixture_outcome",
        outcome: {
          kind: "diagnostic",
          code: "fixture_domain_rejected",
        },
        stage: "operation_execution",
        observedCorpusRoot:
          "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
        diagnostic: {
          path: ["input", "behavior"],
          expected: "accepted fixture behavior",
          actual: "domain_diagnostic",
        },
      },
    },
    {
      behavior: "throw",
      httpStatus: 500,
      diagnostic: {
        authoringProtocolVersion: "1.0",
        operation: "fixture_outcome",
        outcome: {
          kind: "diagnostic",
          code: "operation_failed",
        },
        stage: "operation_execution",
        observedCorpusRoot:
          "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
        diagnostic: {
          path: [],
          expected: undefined,
          actual: undefined,
        },
      },
    },
  ] as const;
  const observed = [];

  for (const regression of cases) {
    const request = {
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      operation: "fixture_outcome",
      input: {
        behavior: regression.behavior,
      },
    };
    const core = await operations.invoke(request);
    const cli = await runJsonCli(operations, JSON.stringify(request));
    const httpResponse = await fetch(
      `http://127.0.0.1:${address.port}/operations/fixture_outcome`,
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
    const http = await httpResponse.json();
    const mcp = await tool.invoke({
      authoringProtocolVersion: request.authoringProtocolVersion,
      input: request.input,
    });
    const serialized = [
      JSON.stringify(core),
      cli.stdout,
      JSON.stringify(http),
      JSON.stringify(mcp.structuredContent),
    ].join("\n");

    observed.push({
      behavior: regression.behavior,
      core: stableEnvelope(core),
      cliExitCode: cli.exitCode,
      cliStderr: cli.stderr,
      cli: stableEnvelope(JSON.parse(cli.stdout)),
      httpStatus: httpResponse.status,
      http: stableEnvelope(http),
      mcp: stableEnvelope(mcp.structuredContent),
      leakedFailure: serialized.includes("SECRET_FIXTURE_FAILURE"),
    });
  }

  assert.deepEqual(
    observed,
    cases.map((regression) => ({
      behavior: regression.behavior,
      core: regression.diagnostic,
      cliExitCode: 1,
      cliStderr: "",
      cli: regression.diagnostic,
      httpStatus: regression.httpStatus,
      http: regression.diagnostic,
      mcp: regression.diagnostic,
      leakedFailure: false,
    })),
  );
});

test("a throwing contributed input guard is contained across public surfaces", async (context) => {
  const operations = await createFixtureCorpusOperations({
    additionalOperationDirectories: [
      new URL("./fixtures/outcome-operations/", import.meta.url),
    ],
  });
  const server = createCorpusHttpServer(operations);
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  context.after(() => server.close());
  const address = server.address() as AddressInfo;
  const tool = createLiteralMcpTools(operations).find(
    ({ name }) => name === "fixture_outcome",
  );
  assert.ok(tool);

  const input = { behavior: "guard_throw" };
  const request = {
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "fixture_outcome",
    input,
  };
  const httpRequest = fetch(
    `http://127.0.0.1:${address.port}/operations/fixture_outcome`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        input,
      }),
    },
  ).then(async (response) => ({
    status: response.status,
    body: await response.json(),
  }));
  const settled = await Promise.allSettled([
    operations.invoke(request),
    runJsonCli(operations, JSON.stringify(request)),
    httpRequest,
    tool.invoke({
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      input,
    }),
  ]);

  assert.deepEqual(
    settled.map(({ status }) => status),
    ["fulfilled", "fulfilled", "fulfilled", "fulfilled"],
  );
  const [core, cli, http, mcp] = settled.map((result) => {
    assert.equal(result.status, "fulfilled");
    return result.value;
  });
  const expected = {
    authoringProtocolVersion: "1.0",
    operation: "fixture_outcome",
    outcome: {
      kind: "diagnostic",
      code: "operation_failed",
    },
    stage: "operation_execution",
    observedCorpusRoot:
      "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
    diagnostic: {
      path: [],
      explanation: "The operation could not be completed.",
    },
  };

  assert.deepEqual(core, expected);
  assert.deepEqual(cli, {
    exitCode: 1,
    stdout: `${JSON.stringify(expected)}\n`,
    stderr: "",
  });
  assert.deepEqual(http, { status: 500, body: expected });
  assert.deepEqual(mcp, {
    structuredContent: expected,
    content: [{ type: "text", text: JSON.stringify(expected) }],
  });
  assert.equal(
    JSON.stringify({ core, cli, http, mcp }).includes("SECRET_GUARD_FAILURE"),
    false,
  );
});
