import type { OperationDefinition } from "@wrela/corpus-platform";

interface FixtureOutcomeInput {
  readonly behavior: "domain_diagnostic" | "throw";
}

function accepts(input: unknown): input is FixtureOutcomeInput {
  return (
    typeof input === "object" &&
    input !== null &&
    !Array.isArray(input) &&
    Object.keys(input).length === 1 &&
    "behavior" in input &&
    (input.behavior === "domain_diagnostic" || input.behavior === "throw")
  );
}

export const operation: OperationDefinition<FixtureOutcomeInput> = {
  name: "fixture_outcome",
  description: "Exercise contributed operation outcomes.",
  inputSchema: {
    type: "object",
    properties: {
      behavior: {
        type: "string",
        enum: ["domain_diagnostic", "throw"],
      },
    },
    required: ["behavior"],
    additionalProperties: false,
  },
  accepts,
  execute(input) {
    if (input.behavior === "domain_diagnostic") {
      return {
        kind: "diagnostic",
        code: "fixture_domain_rejected",
        stage: "operation_execution",
        diagnostic: {
          path: ["input", "behavior"],
          expected: "accepted fixture behavior",
          actual: input.behavior,
          explanation: "The fixture requested a controlled domain diagnostic.",
        },
      };
    }

    throw new Error(
      "SECRET_FIXTURE_FAILURE token=do-not-leak path=/private/corpus/store",
    );
  },
};
