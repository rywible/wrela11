import { isJsonRecord } from "../../../protocol/src/index.ts";
import type { OperationDefinition } from "../operation.ts";
import {
  SearchOverlay,
  type CorpusIndexStatusResult,
} from "../search-overlay.ts";

type CorpusIndexStatusInput = Record<string, never>;

function accepts(input: unknown): input is CorpusIndexStatusInput {
  return isJsonRecord(input) && Object.keys(input).length === 0;
}

export const operation: OperationDefinition<
  CorpusIndexStatusInput,
  CorpusIndexStatusResult
> = {
  name: "corpus_index_status",
  description:
    "Report whether one complete Search Overlay generation is active.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
  },
  accepts,
  async execute(_input, context) {
    const overlay = context.resources.searchOverlay;
    if (!(overlay instanceof SearchOverlay)) {
      throw new Error("Search Overlay service is unavailable");
    }
    return {
      kind: "success",
      result: await overlay.status(),
    };
  },
};
