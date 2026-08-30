import { isJsonRecord } from "../../../protocol/src/index.ts";
import type { OperationDefinition } from "../operation.ts";
import {
  SearchOverlay,
  type CorpusSearchInput,
  type CorpusSearchResult,
} from "../search-overlay.ts";

function accepts(input: unknown): input is CorpusSearchInput {
  return (
    isJsonRecord(input) &&
    Object.keys(input).every((key) =>
      ["mode", "query", "limit", "cursor"].includes(key),
    ) &&
    (input.mode === "exact" ||
      input.mode === "prefix" ||
      input.mode === "token") &&
    typeof input.query === "string" &&
    Number.isInteger(input.limit) &&
    typeof input.limit === "number" &&
    (!("cursor" in input) || typeof input.cursor === "string")
  );
}

export const operation: OperationDefinition<
  CorpusSearchInput,
  CorpusSearchResult
> = {
  name: "corpus_search",
  description:
    "Search one complete disposable Search Overlay generation deterministically.",
  inputSchema: {
    type: "object",
    properties: {
      mode: {
        type: "string",
        enum: ["exact", "prefix", "token"],
      },
      query: {
        type: "string",
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 50,
      },
      cursor: {
        type: "string",
      },
    },
    required: ["mode", "query", "limit"],
    additionalProperties: false,
  },
  accepts,
  async execute(input, context) {
    const overlay = context.resources.searchOverlay;
    if (!(overlay instanceof SearchOverlay)) {
      throw new Error("Search Overlay service is unavailable");
    }

    const execution = await overlay.search(input);
    if (execution.kind === "diagnostic") {
      return {
        kind: "diagnostic",
        code: execution.code,
        stage: "search",
        diagnostic: {
          path: execution.path,
          ...(execution.expected === undefined
            ? {}
            : { expected: execution.expected }),
          ...(execution.actual === undefined
            ? {}
            : { actual: execution.actual }),
          explanation: execution.explanation,
        },
      };
    }
    return execution;
  },
};
