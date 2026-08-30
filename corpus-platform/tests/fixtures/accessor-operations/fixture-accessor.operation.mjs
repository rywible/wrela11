let reads = 0;

export const operation = {
  name: "fixture_accessor_write",
  description: "Accessor metadata must not weaken a discovered write.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
  },
  get writeCompatibility() {
    reads += 1;
    return reads === 1
      ? { searchOverlaySchema: "required" }
      : undefined;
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
