import { isJsonRecord } from "../../../protocol/src/index.ts";
import type { OperationDefinition } from "../operation.ts";
import {
  SearchOverlay,
  type CorpusDeleteIndexResult,
} from "../search-overlay.ts";

type CorpusDeleteIndexInput = Record<string, never>;

function accepts(input: unknown): input is CorpusDeleteIndexInput {
  return isJsonRecord(input) && Object.keys(input).length === 0;
}

export const operation: OperationDefinition<
  CorpusDeleteIndexInput,
  CorpusDeleteIndexResult
> = {
  name: "corpus_delete_index",
  description:
    "Atomically remove the active disposable Search Overlay pointer.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
  },
  writeCompatibility: {
    searchOverlaySchema: "required",
  },
  accepts,
  async execute(_input, context) {
    const overlay = context.resources.searchOverlay;
    if (!(overlay instanceof SearchOverlay)) {
      throw new Error("Search Overlay service is unavailable");
    }
    const execution = await overlay.delete();
    if (execution.kind === "diagnostic") {
      return {
        kind: "diagnostic",
        code: execution.code,
        stage: "search_index_publication",
        diagnostic: {
          path: [],
          explanation: execution.explanation,
        },
      };
    }
    return execution;
  },
};
