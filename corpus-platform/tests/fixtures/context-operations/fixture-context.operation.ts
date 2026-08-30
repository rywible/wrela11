import type { OperationDefinition } from "@wrela/corpus-platform";

type FixtureContextInput = Record<string, never>;

function accepts(input: unknown): input is FixtureContextInput {
  return (
    typeof input === "object" &&
    input !== null &&
    !Array.isArray(input) &&
    Object.keys(input).length === 0
  );
}

export const operation: OperationDefinition<FixtureContextInput> = {
  name: "fixture_context",
  description: "Return the request context received by a contributed operation.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
  },
  accepts,
  execute(_input, context) {
    return {
      kind: "success",
      result: {
        requestContext: context.requestContext,
      },
    };
  },
};
