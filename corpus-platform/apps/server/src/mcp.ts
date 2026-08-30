import {
  AUTHORING_PROTOCOL_VERSION,
  type CorpusOperations,
  type OperationEnvelope,
} from "@wrela/corpus-platform";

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createLiteralMcpTools(
  operations: CorpusOperations,
): readonly LiteralMcpTool[] {
  return operations.list().map((descriptor) => ({
    name: descriptor.name,
    description: descriptor.description,
    inputSchema: {
      type: "object",
      properties: {
        authoringProtocolVersion: {
          type: "string",
          const: AUTHORING_PROTOCOL_VERSION,
        },
        input: descriptor.inputSchema,
      },
      required: ["authoringProtocolVersion", "input"],
      additionalProperties: false,
    },
    async invoke(input: unknown): Promise<LiteralMcpToolResult> {
      const request = isRecord(input)
        ? {
            authoringProtocolVersion: input.authoringProtocolVersion,
            operation: descriptor.name,
            input: input.input,
          }
        : input;
      const envelope = await operations.invoke(request);

      return {
        structuredContent: envelope,
        content: [
          {
            type: "text",
            text: JSON.stringify(envelope),
          },
        ],
      };
    },
  }));
}
