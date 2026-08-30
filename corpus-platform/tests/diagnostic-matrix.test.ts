import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  CORE_DIAGNOSTIC_CODES,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";
import { runJsonCli } from "@wrela/corpus-platform/cli";
import { createCorpusHttpServer } from "@wrela/corpus-platform/http";
import { invokeLiteralMcpTool } from "@wrela/corpus-platform/mcp";

function stableDiagnostic(value: unknown) {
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

test("every public diagnostic has identical stable meanings across all four surfaces", async (context) => {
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
  const corpusRoot =
    "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f";
  const cases = [
    {
      name: "invalid request",
      coreRequest: null,
      cliInput: "{",
      httpPath: "corpus_status",
      httpBody: "{",
      mcpName: "corpus_status",
      mcpInput: null,
      httpStatus: 400,
      expected: {
        authoringProtocolVersion: "1.0",
        operation: null,
        outcome: { kind: "diagnostic", code: "invalid_request" },
        stage: "request_validation",
        observedCorpusRoot: corpusRoot,
        diagnostic: {
          path: [],
          expected: "object",
          actual: null,
        },
      },
    },
    {
      name: "unsupported protocol",
      coreRequest: {
        authoringProtocolVersion: "2.0",
        operation: "corpus_status",
        input: {},
      },
      cliInput: JSON.stringify({
        authoringProtocolVersion: "2.0",
        operation: "corpus_status",
        input: {},
      }),
      httpPath: "corpus_status",
      httpBody: JSON.stringify({
        authoringProtocolVersion: "2.0",
        input: {},
      }),
      mcpName: "corpus_status",
      mcpInput: {
        authoringProtocolVersion: "2.0",
        input: {},
      },
      httpStatus: 400,
      expected: {
        authoringProtocolVersion: "1.0",
        operation: "corpus_status",
        outcome: {
          kind: "diagnostic",
          code: "unsupported_authoring_protocol",
        },
        stage: "request_validation",
        observedCorpusRoot: corpusRoot,
        diagnostic: {
          path: ["authoringProtocolVersion"],
          expected: "1.0",
          actual: "2.0",
        },
      },
    },
    {
      name: "missing protocol",
      coreRequest: {
        operation: "corpus_status",
        input: {},
      },
      cliInput: JSON.stringify({
        operation: "corpus_status",
        input: {},
      }),
      httpPath: "corpus_status",
      httpBody: JSON.stringify({
        input: {},
      }),
      mcpName: "corpus_status",
      mcpInput: {
        input: {},
      },
      httpStatus: 400,
      expected: {
        authoringProtocolVersion: "1.0",
        operation: "corpus_status",
        outcome: {
          kind: "diagnostic",
          code: "unsupported_authoring_protocol",
        },
        stage: "request_validation",
        observedCorpusRoot: corpusRoot,
        diagnostic: {
          path: ["authoringProtocolVersion"],
          expected: "1.0",
          actual: null,
        },
      },
    },
    {
      name: "unsupported operation",
      coreRequest: {
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        operation: "missing_operation",
        input: {},
      },
      cliInput: JSON.stringify({
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        operation: "missing_operation",
        input: {},
      }),
      httpPath: "missing_operation",
      httpBody: JSON.stringify({
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        input: {},
      }),
      mcpName: "missing_operation",
      mcpInput: {
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        input: {},
      },
      httpStatus: 404,
      expected: {
        authoringProtocolVersion: "1.0",
        operation: "missing_operation",
        outcome: {
          kind: "diagnostic",
          code: "operation_not_supported",
        },
        stage: "request_validation",
        observedCorpusRoot: corpusRoot,
        diagnostic: {
          path: ["operation"],
          expected:
            "corpus_bind_name,corpus_delete_index,corpus_graph,corpus_index_status,corpus_inspect,corpus_rebuild_index,corpus_resolve_name,corpus_search,corpus_status,fixture_outcome",
          actual: "missing_operation",
        },
      },
    },
    {
      name: "invalid operation input",
      coreRequest: {
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        operation: "corpus_status",
        input: { unexpected: true },
      },
      cliInput: JSON.stringify({
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        operation: "corpus_status",
        input: { unexpected: true },
      }),
      httpPath: "corpus_status",
      httpBody: JSON.stringify({
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        input: { unexpected: true },
      }),
      mcpName: "corpus_status",
      mcpInput: {
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        input: { unexpected: true },
      },
      httpStatus: 400,
      expected: {
        authoringProtocolVersion: "1.0",
        operation: "corpus_status",
        outcome: {
          kind: "diagnostic",
          code: "invalid_operation_input",
        },
        stage: "request_validation",
        observedCorpusRoot: corpusRoot,
        diagnostic: {
          path: ["input"],
          expected: "corpus_status input",
          actual: { unexpected: true },
        },
      },
    },
    {
      name: "domain diagnostic",
      coreRequest: {
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        operation: "fixture_outcome",
        input: { behavior: "domain_diagnostic" },
      },
      cliInput: JSON.stringify({
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        operation: "fixture_outcome",
        input: { behavior: "domain_diagnostic" },
      }),
      httpPath: "fixture_outcome",
      httpBody: JSON.stringify({
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        input: { behavior: "domain_diagnostic" },
      }),
      mcpName: "fixture_outcome",
      mcpInput: {
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        input: { behavior: "domain_diagnostic" },
      },
      httpStatus: 400,
      expected: {
        authoringProtocolVersion: "1.0",
        operation: "fixture_outcome",
        outcome: {
          kind: "diagnostic",
          code: "fixture_domain_rejected",
        },
        stage: "operation_execution",
        observedCorpusRoot: corpusRoot,
        diagnostic: {
          path: ["input", "behavior"],
          expected: "accepted fixture behavior",
          actual: "domain_diagnostic",
        },
      },
    },
    {
      name: "operation failure",
      coreRequest: {
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        operation: "fixture_outcome",
        input: { behavior: "throw" },
      },
      cliInput: JSON.stringify({
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        operation: "fixture_outcome",
        input: { behavior: "throw" },
      }),
      httpPath: "fixture_outcome",
      httpBody: JSON.stringify({
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        input: { behavior: "throw" },
      }),
      mcpName: "fixture_outcome",
      mcpInput: {
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        input: { behavior: "throw" },
      },
      httpStatus: 500,
      expected: {
        authoringProtocolVersion: "1.0",
        operation: "fixture_outcome",
        outcome: { kind: "diagnostic", code: "operation_failed" },
        stage: "operation_execution",
        observedCorpusRoot: corpusRoot,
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
    const core = await operations.invoke(regression.coreRequest);
    const cli = await runJsonCli(operations, regression.cliInput);
    const httpResponse = await fetch(
      `http://127.0.0.1:${address.port}/operations/${regression.httpPath}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: regression.httpBody,
      },
    );
    const http = await httpResponse.json();
    const mcp = await invokeLiteralMcpTool(
      operations,
      regression.mcpName,
      regression.mcpInput,
    );

    observed.push({
      name: regression.name,
      core: stableDiagnostic(core),
      cliExitCode: cli.exitCode,
      cliStderr: cli.stderr,
      cli: stableDiagnostic(JSON.parse(cli.stdout)),
      httpStatus: httpResponse.status,
      http: stableDiagnostic(http),
      mcp: stableDiagnostic(mcp.structuredContent),
    });
  }

  assert.deepEqual(
    {
      observed,
      coveredCoreCodes: CORE_DIAGNOSTIC_CODES.filter((code) =>
        cases.some(({ expected }) => expected.outcome.code === code),
      ),
    },
    {
      observed: cases.map((regression) => ({
        name: regression.name,
        core: regression.expected,
        cliExitCode: 1,
        cliStderr: "",
        cli: regression.expected,
        httpStatus: regression.httpStatus,
        http: regression.expected,
        mcp: regression.expected,
      })),
      coveredCoreCodes: CORE_DIAGNOSTIC_CODES,
    },
  );
});
