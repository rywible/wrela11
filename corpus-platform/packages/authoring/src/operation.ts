import {
  AUTHORING_PROTOCOL_VERSION,
  isJsonRecord,
  type CompatibilityDiagnosticCode,
  type CoreDiagnosticCode,
  type DiagnosticEnvelope,
  type OperationEnvelope,
  type OperationDiagnostic,
  type SuccessEnvelope,
} from "../../protocol/src/index.ts";

import {
  checkWriteCompatibility,
  isWriteCompatibilityMetadata,
  traceCompatibility,
  type WriteCompatibilityRequirement,
} from "./compatibility.ts";
import type { CorpusState } from "./state.ts";
import type { CorpusOperationDependencies } from "./catalog.ts";

const UNAVAILABLE_OPERATION_DEPENDENCIES: CorpusOperationDependencies =
  Object.freeze({
    catalog: Object.freeze({
      bind() {
        return { kind: "conflict" as const, current: null };
      },
      resolve() {
        return null;
      },
      readSnapshot() {
        return { revision: 0, bindings: [] };
      },
    }),
    officialSnapshot: Object.freeze({
      contains() {
        return false;
      },
    }),
  });

export type OperationResources = Readonly<Record<string, unknown>>;

export interface OperationContext {
  readonly state: CorpusState;
  readonly supportedCapabilities: readonly string[];
  readonly requestContext: OperationRequestContext;
  readonly catalog: CorpusOperationDependencies["catalog"];
  readonly officialSnapshot: CorpusOperationDependencies["officialSnapshot"];
  readonly resources: OperationResources;
}

export type OperationTransport = "core" | "cli" | "http" | "mcp";

export interface AuthenticatedRequestContext {
  readonly subject: string;
}

export interface OperationRequestContext {
  readonly transport: OperationTransport;
  readonly authenticated: AuthenticatedRequestContext | null;
}

export interface OperationDescriptor {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly writeCompatibility?: WriteCompatibilityRequirement;
}

export interface OperationDefinition<Input = unknown, Result = unknown> {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly writeCompatibility?: WriteCompatibilityRequirement;
  readonly accepts: (input: unknown) => input is Input;
  readonly execute: (
    input: Input,
    context: OperationContext,
  ) => OperationExecution<Result> | Promise<OperationExecution<Result>>;
}

export interface OperationSuccess<Result> {
  readonly kind: "success";
  readonly result: Result;
}

export interface OperationDomainDiagnostic {
  readonly kind: "diagnostic";
  readonly code: string;
  readonly stage: string;
  readonly diagnostic: OperationDiagnostic;
}

export type OperationExecution<Result> =
  | OperationSuccess<Result>
  | OperationDomainDiagnostic;

export interface CorpusOperations {
  readonly list: () => readonly OperationDescriptor[];
  readonly invoke: (
    request: unknown,
    requestContext?: OperationRequestContext,
  ) => Promise<OperationEnvelope>;
}

const DEFAULT_CORE_REQUEST_CONTEXT: OperationRequestContext = Object.freeze({
  transport: "core",
  authenticated: null,
});

function diagnostic(
  state: CorpusState,
  operation: string | null,
  code: CoreDiagnosticCode | CompatibilityDiagnosticCode,
  stage: string,
  path: readonly (string | number)[],
  explanation: string,
  details: { readonly expected?: string; readonly actual?: unknown } = {},
): DiagnosticEnvelope {
  const normalizedDetails =
    "actual" in details && details.actual === undefined
      ? { ...details, actual: null }
      : details;

  return {
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation,
    outcome: {
      kind: "diagnostic",
      code,
    },
    stage,
    observedCorpusRoot: state.officialCorpus.root,
    diagnostic: {
      path,
      ...normalizedDetails,
      explanation,
    },
  };
}

export function createOperationService(
  state: CorpusState,
  definitions: readonly OperationDefinition<any, any>[],
  dependencies: CorpusOperationDependencies = UNAVAILABLE_OPERATION_DEPENDENCIES,
  resources: OperationResources = {},
): CorpusOperations {
  traceCompatibility(state);

  // The discovered contribution set is heterogeneous. Each contribution keeps
  // its input guard beside the typed executor and is erased only here.
  const operations = new Map<string, OperationDefinition<any, any>>();

  for (const definition of definitions) {
    const writeCompatibility = definition.writeCompatibility;
    if (!isWriteCompatibilityMetadata(writeCompatibility)) {
      throw new Error(
        `invalid writeCompatibility metadata for operation ${definition.name}`,
      );
    }
    if (operations.has(definition.name)) {
      throw new Error(`duplicate operation contribution: ${definition.name}`);
    }
    const retainedDefinition = Object.freeze({
      ...definition,
      ...(writeCompatibility === undefined
        ? {}
        : {
            writeCompatibility: Object.freeze({
              searchOverlaySchema: writeCompatibility.searchOverlaySchema,
            }),
          }),
    });
    operations.set(retainedDefinition.name, retainedDefinition);
  }

  const supportedCapabilities = Object.freeze([...operations.keys()].sort());
  const descriptors = Object.freeze(
    supportedCapabilities.map((name) => {
      const definition = operations.get(name);
      if (definition === undefined) {
        throw new Error(`missing operation contribution: ${name}`);
      }
      return Object.freeze({
        name: definition.name,
        description: definition.description,
        inputSchema: definition.inputSchema,
        ...(definition.writeCompatibility === undefined
          ? {}
          : { writeCompatibility: definition.writeCompatibility }),
      });
    }),
  );

  return {
    list() {
      return descriptors;
    },
    async invoke(
      request: unknown,
      requestContext = DEFAULT_CORE_REQUEST_CONTEXT,
    ): Promise<OperationEnvelope> {
      if (!isJsonRecord(request)) {
        return diagnostic(
          state,
          null,
          "invalid_request",
          "request_validation",
          [],
          "The operation request must be a JSON object.",
          { expected: "object", actual: request },
        );
      }

      const operation =
        typeof request.operation === "string" ? request.operation : null;

      if (
        request.extensions !== undefined &&
        !isJsonRecord(request.extensions)
      ) {
        return diagnostic(
          state,
          operation,
          "invalid_request",
          "request_validation",
          ["extensions"],
          "The optional request extensions must be a JSON object.",
          { expected: "object", actual: request.extensions },
        );
      }

      if (request.authoringProtocolVersion !== AUTHORING_PROTOCOL_VERSION) {
        return diagnostic(
          state,
          operation,
          "unsupported_authoring_protocol",
          "request_validation",
          ["authoringProtocolVersion"],
          "The request targets an unsupported Authoring Protocol version.",
          {
            expected: AUTHORING_PROTOCOL_VERSION,
            actual: request.authoringProtocolVersion,
          },
        );
      }

      if (operation === null) {
        return diagnostic(
          state,
          null,
          "invalid_request",
          "request_validation",
          ["operation"],
          "The operation name must be a string.",
          { expected: "string", actual: request.operation },
        );
      }

      const definition = operations.get(operation);
      if (definition === undefined) {
        return diagnostic(
          state,
          operation,
          "operation_not_supported",
          "request_validation",
          ["operation"],
          "The requested operation is not supported.",
          {
            expected: supportedCapabilities.join(","),
            actual: operation,
          },
        );
      }

      if (definition.writeCompatibility !== undefined) {
        const compatibilityFailure = checkWriteCompatibility(
          state,
          definition.writeCompatibility,
          request.writePreconditions,
        );
        if (compatibilityFailure !== null) {
          return diagnostic(
            state,
            operation,
            compatibilityFailure.code,
            "compatibility_validation",
            compatibilityFailure.path,
            compatibilityFailure.explanation,
            {
              expected: compatibilityFailure.expected,
              actual: compatibilityFailure.actual,
            },
          );
        }
      }

      if (!("input" in request)) {
        return diagnostic(
          state,
          operation,
          "invalid_operation_input",
          "request_validation",
          ["input"],
          "The operation input does not match its public contract.",
          { expected: `${operation} input`, actual: request.input },
        );
      }

      let acceptsInput: boolean;

      try {
        acceptsInput = definition.accepts(request.input);
      } catch {
        return diagnostic(
          state,
          operation,
          "operation_failed",
          "operation_execution",
          [],
          "The operation could not be completed.",
        );
      }

      if (!acceptsInput) {
        return diagnostic(
          state,
          operation,
          "invalid_operation_input",
          "request_validation",
          ["input"],
          "The operation input does not match its public contract.",
          { expected: `${operation} input`, actual: request.input },
        );
      }

      let execution: OperationExecution<unknown>;

      try {
        execution = await definition.execute(request.input, {
          state,
          supportedCapabilities,
          requestContext,
          catalog: dependencies.catalog,
          officialSnapshot: dependencies.officialSnapshot,
          resources,
        });
      } catch {
        return diagnostic(
          state,
          operation,
          "operation_failed",
          "operation_execution",
          [],
          "The operation could not be completed.",
        );
      }

      if (execution.kind === "diagnostic") {
        return {
          authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
          operation,
          outcome: {
            kind: "diagnostic",
            code: execution.code,
          },
          stage: execution.stage,
          observedCorpusRoot: state.officialCorpus.root,
          diagnostic: execution.diagnostic,
        };
      }

      const envelope: SuccessEnvelope = {
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        operation,
        outcome: {
          kind: "success",
          code: "ok",
        },
        stage: "complete",
        observedCorpusRoot: state.officialCorpus.root,
        result: execution.result,
      };

      return envelope;
    },
  };
}
