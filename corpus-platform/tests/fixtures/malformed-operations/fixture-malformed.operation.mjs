export const operation = {
  name: "fixture_malformed_write",
  description: "Malformed discovered write metadata must never be exposed.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
  },
  writeCompatibility: {
    searchOverlaySchema: "requred",
  },
  accepts(input) {
    return (
      typeof input === "object" &&
      input !== null &&
      !Array.isArray(input) &&
      Object.keys(input).length === 0
    );
  },
  execute() {
    return {
      kind: "success",
      result: {},
    };
  },
};
