import type { OperationDefinition } from "@wrela/corpus-platform";

interface FixtureEchoInput {
  readonly value: string;
}

function accepts(input: unknown): input is FixtureEchoInput {
  return (
    typeof input === "object" &&
    input !== null &&
    !Array.isArray(input) &&
    Object.keys(input).length === 1 &&
    "value" in input &&
    typeof input.value === "string"
  );
}

export const operation: OperationDefinition<FixtureEchoInput> = {
  name: "fixture_echo",
  description: "Echo a value to prove feature-local operation discovery.",
  inputSchema: {
    type: "object",
    properties: {
      value: {
        type: "string",
      },
    },
    required: ["value"],
    additionalProperties: false,
  },
  accepts,
  execute(input) {
    return {
      kind: "success",
      result: {
        echoed: input.value,
      },
    };
  },
};
