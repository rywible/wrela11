import {
  AUTHORING_PROTOCOL_VERSION,
  type DiagnosticEnvelope,
  type DiagnosticOutcome,
  type OperationEnvelope,
  type SuccessEnvelope,
} from "../../protocol/src/index.ts";

import type { CorpusState } from "./state.ts";

export interface OperationContext {
  readonly state: CorpusState;
  readonly supportedCapabilities: readonly string[];
}

export interface OperationDescriptor {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
}

export interface OperationDefinition<Input = unknown, Result = unknown> {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly accepts: (input: unknown) => input is Input;
  readonly execute: (
    input: Input,
    context: OperationContext,
  ) => Result | Promise<Result>;
}

export interface CorpusOperations {
  readonly list: () => readonly OperationDescriptor[];
  readonly invoke: (request: unknown) => Promise<OperationEnvelope>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function diagnostic(
  state: CorpusState,
  operation: string | null,
  code: DiagnosticOutcome["code"],
  path: readonly (string | number)[],
  explanation: string,
  details: { readonly expected?: string; readonly actual?: unknown } = {},
): DiagnosticEnvelope {
  return {
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation,
    outcome: {
      kind: "diagnostic",
      code,
    },
    stage: "request_validation",
    observedCorpusRoot: state.officialCorpus.root,
    diagnostic: {
      path,
      ...details,
      explanation,
    },
  };
}

export function createOperationService(
  state: CorpusState,
  definitions: readonly OperationDefinition<any, any>[],
): CorpusOperations {
  // The discovered contribution set is heterogeneous. Each contribution keeps
  // its input guard beside the typed executor and is erased only here.
  const operations = new Map<string, OperationDefinition<any, any>>();

  for (const definition of definitions) {
    if (operations.has(definition.name)) {
      throw new Error(`duplicate operation contribution: ${definition.name}`);
    }
    operations.set(definition.name, definition);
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
      });
    }),
  );

  return {
    list() {
      return descriptors;
    },
    async invoke(request: unknown): Promise<OperationEnvelope> {
      if (!isRecord(request)) {
        return diagnostic(
          state,
          null,
          "invalid_request",
          [],
          "The operation request must be a JSON object.",
          { expected: "object", actual: request },
        );
      }

      const operation =
        typeof request.operation === "string" ? request.operation : null;

      if (request.authoringProtocolVersion !== AUTHORING_PROTOCOL_VERSION) {
        return diagnostic(
          state,
          operation,
          "unsupported_authoring_protocol",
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
          ["operation"],
          "The requested operation is not supported.",
          {
            expected: supportedCapabilities.join(","),
            actual: operation,
          },
        );
      }

      if (!("input" in request) || !definition.accepts(request.input)) {
        return diagnostic(
          state,
          operation,
          "invalid_operation_input",
          ["input"],
          "The operation input does not match its public contract.",
          { expected: `${operation} input`, actual: request.input },
        );
      }

      const result = await definition.execute(request.input, {
        state,
        supportedCapabilities,
      });
      const envelope: SuccessEnvelope = {
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        operation,
        outcome: {
          kind: "success",
          code: "ok",
        },
        stage: "complete",
        observedCorpusRoot: state.officialCorpus.root,
        result,
      };

      return envelope;
    },
  };
}
