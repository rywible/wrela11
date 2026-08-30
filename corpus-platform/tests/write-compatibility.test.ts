import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  COMPATIBILITY_DIAGNOSTIC_CODES,
  FIXTURE_CORPUS_STATE,
  createOperationService,
  type OperationDefinition,
  type WriteCompatibilityRequirement,
} from "@wrela/corpus-platform";
import { runJsonCli } from "@wrela/corpus-platform/cli";
import { createCorpusHttpServer } from "@wrela/corpus-platform/http";
import {
  createLiteralMcpTools,
  invokeLiteralMcpTool,
} from "@wrela/corpus-platform/mcp";

interface FixtureWriteInput {
  readonly value: string;
}

const matchingWritePreconditions = {
  checkerContractId:
    "1432546f23540c788088e2c5a0bd6ba9adb6eaa72db0cd1200dbd3f2498e1b65",
  foundationRoot:
    "522b9bd8f0461e1db27dfa301c299628676893e67afe9615b38275ceb16cd17e",
  semanticRootManifestVersion: "1",
  semanticRoot:
    "e9270d1ae9e62e7b9efe7c703b5d7e1494fe5e7fcd45bf3a44e977e99841ee93",
  searchOverlaySchema: "1",
} as const;

const corpusRoot =
  "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

function createFixtureWriteService(
  searchOverlaySchema: WriteCompatibilityRequirement["searchOverlaySchema"] =
    "required",
) {
  let executions = 0;
  const operation: OperationDefinition<FixtureWriteInput> = {
    name: "fixture_write",
    description: "Exercise compatibility validation before a fixture write.",
    inputSchema: {
      type: "object",
      properties: {
        value: { type: "string" },
      },
      required: ["value"],
      additionalProperties: false,
    },
    writeCompatibility: { searchOverlaySchema },
    accepts(input: unknown): input is FixtureWriteInput {
      return (
        typeof input === "object" &&
        input !== null &&
        "value" in input &&
        typeof input.value === "string"
      );
    },
    execute(input) {
      executions += 1;
      return {
        kind: "success",
        result: { value: input.value },
      };
    },
  };

  return {
    operations: createOperationService(FIXTURE_CORPUS_STATE, [operation]),
    executions: () => executions,
  };
}

function stableDiagnostic(value: unknown) {
  const envelope = value as {
    readonly authoringProtocolVersion: string;
    readonly operation: string | null;
    readonly outcome: { readonly kind: string; readonly code: string };
    readonly stage: string;
    readonly observedCorpusRoot: string;
    readonly diagnostic?: {
      readonly path: readonly (string | number)[];
      readonly expected?: string;
      readonly actual?: unknown;
    };
  };

  if (envelope.diagnostic === undefined) {
    return envelope;
  }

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

const exactMismatchCases = [
  {
    name: "Checker Contract ID",
    field: "checkerContractId",
    code: "checker_contract_mismatch",
    expected: matchingWritePreconditions.checkerContractId,
    actual:
      "731ac76e099b73e37d85f68a7c04fc818e20b706ba7a5c83076b36f874b78e02",
  },
  {
    name: "Foundation Root",
    field: "foundationRoot",
    code: "foundation_root_mismatch",
    expected: matchingWritePreconditions.foundationRoot,
    actual:
      "6b467e43c600f83ef8e51651e8c22101a54a96041a7a9b23086d1f211389cc27",
  },
  {
    name: "Semantic Root Manifest version",
    field: "semanticRootManifestVersion",
    code: "semantic_root_manifest_version_mismatch",
    expected: matchingWritePreconditions.semanticRootManifestVersion,
    actual: "2",
  },
  {
    name: "Semantic Root",
    field: "semanticRoot",
    code: "semantic_root_mismatch",
    expected: matchingWritePreconditions.semanticRoot,
    actual:
      "0f21ea8427782ac74c2a94e6308efc64d9b5f0b138b5736b84df21c859dd28bf",
  },
  {
    name: "Search Overlay schema",
    field: "searchOverlaySchema",
    code: "search_overlay_schema_mismatch",
    expected: matchingWritePreconditions.searchOverlaySchema,
    actual: "2",
  },
] as const;

test("each exact compatibility mismatch prevents a fixture-backed write with a distinct diagnostic", async () => {
  const observed = [];

  for (const regression of exactMismatchCases) {
    const service = createFixtureWriteService();
    const response = await service.operations.invoke({
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      operation: "fixture_write",
      writePreconditions: {
        ...matchingWritePreconditions,
        [regression.field]: regression.actual,
      },
      input: { value: "must-not-run" },
    });
    observed.push({
      name: regression.name,
      executions: service.executions(),
      response: stableDiagnostic(response),
    });
  }

  assert.deepEqual(
    observed,
    exactMismatchCases.map((regression) => ({
      name: regression.name,
      executions: 0,
      response: {
        authoringProtocolVersion: "1.0",
        operation: "fixture_write",
        outcome: { kind: "diagnostic", code: regression.code },
        stage: "compatibility_validation",
        observedCorpusRoot: corpusRoot,
        diagnostic: {
          path: ["writePreconditions", regression.field],
          expected: regression.expected,
          actual: regression.actual,
        },
      },
    })),
  );
});

test("a fixture-backed write requires a declared string for every relevant precondition", async () => {
  const fields = [
    "checkerContractId",
    "foundationRoot",
    "semanticRootManifestVersion",
    "semanticRoot",
    "searchOverlaySchema",
  ] as const;
  const observed = [];

  for (const field of fields) {
    const service = createFixtureWriteService();
    const response = await service.operations.invoke({
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      operation: "fixture_write",
      writePreconditions: {
        ...matchingWritePreconditions,
        [field]: 42,
      },
      input: { value: "must-not-run" },
    });
    observed.push({
      executions: service.executions(),
      response: stableDiagnostic(response),
    });
  }

  assert.deepEqual(
    observed,
    fields.map((field) => ({
      executions: 0,
      response: {
        authoringProtocolVersion: "1.0",
        operation: "fixture_write",
        outcome: {
          kind: "diagnostic",
          code: "invalid_write_preconditions",
        },
        stage: "compatibility_validation",
        observedCorpusRoot: corpusRoot,
        diagnostic: {
          path: ["writePreconditions", field],
          expected: "string",
          actual: 42,
        },
      },
    })),
  );
});

test("a fixture-backed write cannot omit its compatibility preconditions", async () => {
  const service = createFixtureWriteService();
  const response = await service.operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "fixture_write",
    input: { value: "must-not-run" },
  });

  assert.deepEqual(
    { executions: service.executions(), response: stableDiagnostic(response) },
    {
      executions: 0,
      response: {
        authoringProtocolVersion: "1.0",
        operation: "fixture_write",
        outcome: {
          kind: "diagnostic",
          code: "invalid_write_preconditions",
        },
        stage: "compatibility_validation",
        observedCorpusRoot: corpusRoot,
        diagnostic: {
          path: ["writePreconditions"],
          expected: "object",
          actual: null,
        },
      },
    },
  );
});

test("matching exact versions and roots allow the fixture-backed write", async () => {
  const service = createFixtureWriteService();
  const response = await service.operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "fixture_write",
    writePreconditions: matchingWritePreconditions,
    input: { value: "written" },
  });

  assert.deepEqual(
    { executions: service.executions(), response },
    {
      executions: 1,
      response: {
        authoringProtocolVersion: "1.0",
        operation: "fixture_write",
        outcome: { kind: "success", code: "ok" },
        stage: "complete",
        observedCorpusRoot: corpusRoot,
        result: { value: "written" },
      },
    },
  );
});

test("a new Authoring Protocol major is rejected before a fixture-backed write", async () => {
  const service = createFixtureWriteService();
  const response = await service.operations.invoke({
    authoringProtocolVersion: "2.0",
    operation: "fixture_write",
    writePreconditions: matchingWritePreconditions,
    input: { value: "must-not-run" },
  });

  assert.deepEqual(
    { executions: service.executions(), response: stableDiagnostic(response) },
    {
      executions: 0,
      response: {
        authoringProtocolVersion: "1.0",
        operation: "fixture_write",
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
  );
});

test("additive fields within Authoring Protocol v1 preserve existing write meaning", async () => {
  const service = createFixtureWriteService();
  const baseline = await service.operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "fixture_write",
    writePreconditions: matchingWritePreconditions,
    input: { value: "stable" },
  });
  const withAdditions = await service.operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "fixture_write",
    compatibleAddition: { retainedForFutureReaders: true },
    writePreconditions: {
      ...matchingWritePreconditions,
      compatibleAddition: "ignored-by-v1",
    },
    input: { value: "stable" },
  });

  assert.deepEqual(
    { executions: service.executions(), withAdditions },
    { executions: 2, withAdditions: baseline },
  );
});

test("a write does not acquire an unrelated Search Overlay schema precondition", async () => {
  const service = createFixtureWriteService("not_applicable");
  const {
    searchOverlaySchema: _unrelatedSearchSchema,
    ...formalPreconditions
  } = matchingWritePreconditions;
  const response = await service.operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "fixture_write",
    writePreconditions: formalPreconditions,
    input: { value: "written" },
  });

  assert.deepEqual(
    { executions: service.executions(), outcome: response.outcome },
    { executions: 1, outcome: { kind: "success", code: "ok" } },
  );
});

test("core CLI HTTP and MCP preserve the same write compatibility diagnostic", async (context) => {
  const service = createFixtureWriteService();
  const request = {
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "fixture_write",
    writePreconditions: {
      ...matchingWritePreconditions,
      semanticRoot:
        "0f21ea8427782ac74c2a94e6308efc64d9b5f0b138b5736b84df21c859dd28bf",
    },
    input: { value: "must-not-run" },
  };
  const core = await service.operations.invoke(request);
  const cli = await runJsonCli(service.operations, JSON.stringify(request));

  const server = createCorpusHttpServer(service.operations);
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  context.after(() => server.close());
  const address = server.address() as AddressInfo;
  const httpResponse = await fetch(
    `http://127.0.0.1:${address.port}/operations/fixture_write`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        authoringProtocolVersion: request.authoringProtocolVersion,
        writePreconditions: request.writePreconditions,
        input: request.input,
      }),
    },
  );
  const http = await httpResponse.json();
  const mcp = await invokeLiteralMcpTool(
    service.operations,
    "fixture_write",
    {
      authoringProtocolVersion: request.authoringProtocolVersion,
      writePreconditions: request.writePreconditions,
      input: request.input,
    },
  );

  const expected = stableDiagnostic(core);
  assert.deepEqual(
    {
      executions: service.executions(),
      cliExitCode: cli.exitCode,
      cli: stableDiagnostic(JSON.parse(cli.stdout)),
      httpStatus: httpResponse.status,
      http: stableDiagnostic(http),
      mcp: stableDiagnostic(mcp.structuredContent),
    },
    {
      executions: 0,
      cliExitCode: 1,
      cli: expected,
      httpStatus: 400,
      http: expected,
      mcp: expected,
    },
  );
});

test("a literal MCP write tool declares every relevant precondition", () => {
  const service = createFixtureWriteService();
  const tool = createLiteralMcpTools(service.operations).find(
    ({ name }) => name === "fixture_write",
  );
  assert.ok(tool);

  assert.deepEqual(tool.inputSchema, {
    type: "object",
    properties: {
      authoringProtocolVersion: { type: "string" },
      writePreconditions: {
        type: "object",
        properties: {
          checkerContractId: { type: "string" },
          foundationRoot: { type: "string" },
          semanticRootManifestVersion: { type: "string" },
          semanticRoot: { type: "string" },
          searchOverlaySchema: { type: "string" },
        },
        required: [
          "checkerContractId",
          "foundationRoot",
          "semanticRootManifestVersion",
          "semanticRoot",
          "searchOverlaySchema",
        ],
      },
      input: {
        type: "object",
        properties: { value: { type: "string" } },
        required: ["value"],
        additionalProperties: false,
      },
    },
    required: ["authoringProtocolVersion", "writePreconditions", "input"],
    additionalProperties: false,
  });
});

test("write compatibility diagnostics have distinct stable codes", () => {
  assert.deepEqual(COMPATIBILITY_DIAGNOSTIC_CODES, [
    "invalid_write_preconditions",
    ...exactMismatchCases.map(({ code }) => code),
  ]);
});
