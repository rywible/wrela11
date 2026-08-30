import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  COMPATIBILITY_DIAGNOSTIC_CODES,
  FIXTURE_CORPUS_STATE,
  InMemorySearchOverlayStore,
  SearchOverlay,
  createFixtureCorpusOperations,
  createFixtureSearchOverlaySource,
  createOperationService,
  type CorpusOperations,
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

const corpusRoot = FIXTURE_CORPUS_STATE.officialCorpus.root;

function mcpHostAccepts(schema: unknown, value: unknown): boolean {
  if (typeof schema !== "object" || schema === null || Array.isArray(schema)) {
    return true;
  }

  const typedSchema = schema as Readonly<Record<string, unknown>>;
  if (typedSchema.type === "string") {
    return typeof value === "string";
  }
  if (typedSchema.type !== "object") {
    return true;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const objectValue = value as Readonly<Record<string, unknown>>;
  const properties =
    typeof typedSchema.properties === "object" &&
    typedSchema.properties !== null &&
    !Array.isArray(typedSchema.properties)
      ? (typedSchema.properties as Readonly<Record<string, unknown>>)
      : {};
  const required = Array.isArray(typedSchema.required)
    ? typedSchema.required
    : [];

  for (const field of required) {
    if (typeof field === "string" && !(field in objectValue)) {
      return false;
    }
  }
  for (const [field, fieldValue] of Object.entries(objectValue)) {
    const fieldSchema = properties[field];
    if (fieldSchema === undefined) {
      if (typedSchema.additionalProperties === false) {
        return false;
      }
      continue;
    }
    if (!mcpHostAccepts(fieldSchema, fieldValue)) {
      return false;
    }
  }

  return true;
}

function createFixtureWriteService(
  searchOverlaySchema: WriteCompatibilityRequirement["searchOverlaySchema"] =
    "required",
) {
  let executions = 0;
  const writeCompatibility = { searchOverlaySchema };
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
    writeCompatibility,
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
    writeCompatibility,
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

test("validated write metadata cannot be weakened after service construction", async () => {
  const service = createFixtureWriteService();
  (
    service.writeCompatibility as {
      searchOverlaySchema: string;
    }
  ).searchOverlaySchema = "requred";
  const {
    searchOverlaySchema: _missingSearchOverlaySchema,
    ...incompletePreconditions
  } = matchingWritePreconditions;

  const response = await service.operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "fixture_write",
    writePreconditions: incompletePreconditions,
    input: { value: "must-not-run" },
  });

  assert.deepEqual(
    {
      descriptor: service.operations.list()[0]?.writeCompatibility,
      executions: service.executions(),
      response: stableDiagnostic(response),
    },
    {
      descriptor: { searchOverlaySchema: "required" },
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
          path: ["writePreconditions", "searchOverlaySchema"],
          expected: "string",
          actual: null,
        },
      },
    },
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

test("the explicit v1 extension bag passes every transport and MCP host schema validation", async (context) => {
  const service = createFixtureWriteService();
  const request = {
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "fixture_write",
    extensions: {
      futureRequestField: { retainedForFutureReaders: true },
    },
    writePreconditions: {
      ...matchingWritePreconditions,
      extensions: {
        futurePrecondition: "ignored-by-v1",
      },
    },
    input: { value: "stable" },
  };
  const mcpInput = {
    authoringProtocolVersion: request.authoringProtocolVersion,
    extensions: request.extensions,
    writePreconditions: request.writePreconditions,
    input: request.input,
  };
  const tool = createLiteralMcpTools(service.operations).find(
    ({ name }) => name === "fixture_write",
  );
  assert.ok(tool);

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
      body: JSON.stringify(mcpInput),
    },
  );
  const http = (await httpResponse.json()) as { readonly outcome: unknown };
  const mcp = await tool.invoke(mcpInput);

  assert.deepEqual(
    {
      schemaAccepts: mcpHostAccepts(tool.inputSchema, mcpInput),
      executions: service.executions(),
      core: core.outcome,
      cli: JSON.parse(cli.stdout).outcome,
      http: http.outcome,
      mcp: mcp.structuredContent.outcome,
    },
    {
      schemaAccepts: true,
      executions: 4,
      core: { kind: "success", code: "ok" },
      cli: { kind: "success", code: "ok" },
      http: { kind: "success", code: "ok" },
      mcp: { kind: "success", code: "ok" },
    },
  );
});

test("the shared core rejects an array-valued request extension bag", async () => {
  const service = createFixtureWriteService();
  const response = await service.operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "fixture_write",
    extensions: [],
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
        outcome: { kind: "diagnostic", code: "invalid_request" },
        stage: "request_validation",
        observedCorpusRoot: corpusRoot,
        diagnostic: {
          path: ["extensions"],
          expected: "object",
          actual: [],
        },
      },
    },
  );
});

test("write compatibility rejects an array-valued precondition extension bag", async () => {
  const service = createFixtureWriteService();
  const response = await service.operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "fixture_write",
    writePreconditions: {
      ...matchingWritePreconditions,
      extensions: [],
    },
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
          path: ["writePreconditions", "extensions"],
          expected: "object",
          actual: [],
        },
      },
    },
  );
});

test("all adapters agree that extension bags cannot be arrays", async (context) => {
  const service = createFixtureWriteService();
  const tool = createLiteralMcpTools(service.operations).find(
    ({ name }) => name === "fixture_write",
  );
  assert.ok(tool);
  const cases = [
    {
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      extensions: [],
      writePreconditions: matchingWritePreconditions,
      input: { value: "must-not-run" },
    },
    {
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      writePreconditions: {
        ...matchingWritePreconditions,
        extensions: [],
      },
      input: { value: "must-not-run" },
    },
  ];

  const server = createCorpusHttpServer(service.operations);
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  context.after(() => server.close());
  const address = server.address() as AddressInfo;
  const observed = [];

  for (const input of cases) {
    const core = await service.operations.invoke({
      ...input,
      operation: "fixture_write",
    });
    const cli = await runJsonCli(
      service.operations,
      JSON.stringify({ ...input, operation: "fixture_write" }),
    );
    const httpResponse = await fetch(
      `http://127.0.0.1:${address.port}/operations/fixture_write`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      },
    );
    const http = await httpResponse.json();
    const mcp = await tool.invoke(input);

    observed.push({
      schemaAccepts: mcpHostAccepts(tool.inputSchema, input),
      core: stableDiagnostic(core),
      cli: stableDiagnostic(JSON.parse(cli.stdout)),
      httpStatus: httpResponse.status,
      http: stableDiagnostic(http),
      mcp: stableDiagnostic(mcp.structuredContent),
    });
  }

  for (const { core, cli, http, mcp } of observed) {
    assert.deepEqual(cli, core);
    assert.deepEqual(http, core);
    assert.deepEqual(mcp, core);
  }
  assert.deepEqual(
    {
      executions: service.executions(),
      schemaAccepts: observed.map(({ schemaAccepts }) => schemaAccepts),
      codes: observed.map(({ core }) =>
        (core as { readonly outcome: { readonly code: string } }).outcome.code,
      ),
      httpStatuses: observed.map(({ httpStatus }) => httpStatus),
    },
    {
      executions: 0,
      schemaAccepts: [false, false],
      codes: ["invalid_request", "invalid_write_preconditions"],
      httpStatuses: [400, 400],
    },
  );
});

test("every built-in fixture write rejects missing compatibility preconditions before work", async () => {
  const operations = await createFixtureCorpusOperations();
  const beforeIndex = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_index_status",
    input: {},
  });
  const bindingKey = "fixture/compatibility-guard";
  const responses = [
    await operations.invoke({
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      operation: "corpus_bind_name",
      input: {
        expectedCorpusRoot: corpusRoot,
        expectedRevision: null,
        scope: { kind: "public" },
        key: bindingKey,
        targetKind: "claim",
        targetIdentity:
          "100c7f340a44f7c889c70e43d340305e94446b70a34233214d949011396d3c0f",
      },
    }),
    await operations.invoke({
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      operation: "corpus_delete_index",
      input: {},
    }),
    await operations.invoke({
      authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
      operation: "corpus_rebuild_index",
      input: {},
    }),
  ];
  const afterIndex = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_index_status",
    input: {},
  });
  const unresolvedBinding = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_resolve_name",
    input: { scope: { kind: "public" }, key: bindingKey },
  });

  assert.deepEqual(
    operations
      .list()
      .filter(({ writeCompatibility }) => writeCompatibility !== undefined)
      .map(({ name, writeCompatibility }) => ({ name, writeCompatibility })),
    [
      {
        name: "corpus_bind_name",
        writeCompatibility: { searchOverlaySchema: "not_applicable" },
      },
      {
        name: "corpus_delete_index",
        writeCompatibility: { searchOverlaySchema: "required" },
      },
      {
        name: "corpus_rebuild_index",
        writeCompatibility: { searchOverlaySchema: "required" },
      },
    ],
  );
  assert.deepEqual(
    responses.map((response) => ({
      operation: response.operation,
      outcome: response.outcome,
      stage: response.stage,
      path: "diagnostic" in response ? response.diagnostic.path : null,
    })),
    ["corpus_bind_name", "corpus_delete_index", "corpus_rebuild_index"].map(
      (operation) => ({
        operation,
        outcome: {
          kind: "diagnostic",
          code: "invalid_write_preconditions",
        },
        stage: "compatibility_validation",
        path: ["writePreconditions"],
      }),
    ),
  );
  assert.deepEqual(afterIndex, beforeIndex);
  assert.deepEqual(unresolvedBinding.outcome, {
    kind: "diagnostic",
    code: "catalog_name_not_found",
  });
});

test("fixture composition rejects a Search Overlay resource for another schema", async () => {
  const mismatchedOverlay = new SearchOverlay(
    createFixtureSearchOverlaySource(),
    new InMemorySearchOverlayStore(),
    "2",
  );

  await assert.rejects(
    createFixtureCorpusOperations({ searchOverlay: mismatchedOverlay }),
    /fixture Search Overlay schema 2 does not match active schema 1/,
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
      extensions: {
        type: "object",
        additionalProperties: true,
      },
      writePreconditions: {
        type: "object",
        properties: {
          checkerContractId: { type: "string" },
          foundationRoot: { type: "string" },
          semanticRootManifestVersion: { type: "string" },
          semanticRoot: { type: "string" },
          searchOverlaySchema: { type: "string" },
          extensions: {
            type: "object",
            additionalProperties: true,
          },
        },
        required: [
          "checkerContractId",
          "foundationRoot",
          "semanticRootManifestVersion",
          "semanticRoot",
          "searchOverlaySchema",
        ],
        additionalProperties: false,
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

test("service construction rejects null write compatibility metadata", () => {
  const malformedOperation = {
    name: "fixture_malformed_write",
    description: "Malformed write metadata must never reach an adapter.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
    },
    writeCompatibility: null,
    accepts(input: unknown) {
      return typeof input === "object" && input !== null;
    },
    execute() {
      return { kind: "success", result: {} } as const;
    },
  } as unknown as OperationDefinition;

  assert.throws(
    () => createOperationService(FIXTURE_CORPUS_STATE, [malformedOperation]),
    /invalid writeCompatibility metadata for operation fixture_malformed_write/,
  );
});

test("the MCP adapter rejects malformed descriptor metadata before exposing a tool", () => {
  const malformedOperations = {
    list() {
      return [
        {
          name: "fixture_malformed_write",
          description: "Malformed write metadata must never reach a tool.",
          inputSchema: { type: "object" },
          writeCompatibility: {
            searchOverlaySchema: "requred",
          },
        },
      ];
    },
    async invoke() {
      throw new Error("must not be invoked");
    },
  } as unknown as CorpusOperations;

  assert.throws(
    () => createLiteralMcpTools(malformedOperations),
    /invalid writeCompatibility metadata for operation fixture_malformed_write/,
  );
});
