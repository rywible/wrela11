import {
  isWriteCompatibilityMetadata,
  type CorpusOperations,
  type OperationEnvelope,
  type OperationRequestContext,
} from "@wrela/corpus-platform";
import { isJsonRecord } from "@wrela/corpus-platform/protocol";

export interface LiteralMcpAdapterOptions {
  readonly resolveRequestContext?: (
    toolName: string,
    input: unknown,
  ) => OperationRequestContext | Promise<OperationRequestContext>;
}

const DEFAULT_MCP_REQUEST_CONTEXT: OperationRequestContext = Object.freeze({
  transport: "mcp",
  authenticated: null,
});

export interface LiteralMcpToolResult {
  readonly structuredContent: OperationEnvelope;
  readonly content: readonly [
    {
      readonly type: "text";
      readonly text: string;
    },
  ];
}

export interface LiteralMcpTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly invoke: (input: unknown) => Promise<LiteralMcpToolResult>;
}

export async function invokeLiteralMcpTool(
  operations: CorpusOperations,
  toolName: string,
  input: unknown,
  options: LiteralMcpAdapterOptions = {},
): Promise<LiteralMcpToolResult> {
  const request = isJsonRecord(input)
    ? {
        authoringProtocolVersion: input.authoringProtocolVersion,
        operation: toolName,
        extensions: input.extensions,
        writePreconditions: input.writePreconditions,
        input: input.input,
      }
    : input;
  const requestContext =
    (await options.resolveRequestContext?.(toolName, input)) ??
    DEFAULT_MCP_REQUEST_CONTEXT;
  const envelope = await operations.invoke(request, requestContext);

  return {
    structuredContent: envelope,
    content: [
      {
        type: "text",
        text: JSON.stringify(envelope),
      },
    ],
  };
}

export function createLiteralMcpTools(
  operations: CorpusOperations,
  options: LiteralMcpAdapterOptions = {},
): readonly LiteralMcpTool[] {
  return operations.list().map((descriptor) => {
    const writeCompatibility = descriptor.writeCompatibility;
    if (!isWriteCompatibilityMetadata(writeCompatibility)) {
      throw new Error(
        `invalid writeCompatibility metadata for operation ${descriptor.name}`,
      );
    }
    const writePreconditionFields = [
      "checkerContractId",
      "foundationRoot",
      "semanticRootManifestVersion",
      "semanticRoot",
      ...(writeCompatibility?.searchOverlaySchema === "required"
        ? ["searchOverlaySchema"]
        : []),
    ];
    const writePreconditions =
      writeCompatibility === undefined
        ? {}
        : {
            writePreconditions: {
              type: "object",
              properties: Object.fromEntries(
                [
                  ...writePreconditionFields.map((field) => [
                    field,
                    { type: "string" },
                  ]),
                  [
                    "extensions",
                    { type: "object", additionalProperties: true },
                  ],
                ],
              ),
              required: writePreconditionFields,
              additionalProperties: false,
            },
          };

    return {
      name: descriptor.name,
      description: descriptor.description,
      inputSchema: {
        type: "object",
        properties: {
          authoringProtocolVersion: {
            type: "string",
          },
          extensions: {
            type: "object",
            additionalProperties: true,
          },
          ...writePreconditions,
          input: descriptor.inputSchema,
        },
        required: [
          "authoringProtocolVersion",
          ...(writeCompatibility === undefined
            ? []
            : ["writePreconditions"]),
          "input",
        ],
        additionalProperties: false,
      },
      async invoke(input: unknown): Promise<LiteralMcpToolResult> {
        return invokeLiteralMcpTool(
          operations,
          descriptor.name,
          input,
          options,
        );
      },
    };
  });
}
