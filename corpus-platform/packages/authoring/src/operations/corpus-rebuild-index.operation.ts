import { isJsonRecord } from "../../../protocol/src/index.ts";
import type { OperationDefinition } from "../operation.ts";
import {
  SearchHeadConflictError,
  SearchOverlay,
  SearchOverlayBuildError,
  type CorpusRebuildIndexResult,
} from "../search-overlay.ts";

type CorpusRebuildIndexInput = Record<string, never>;

function accepts(input: unknown): input is CorpusRebuildIndexInput {
  return isJsonRecord(input) && Object.keys(input).length === 0;
}

export const operation: OperationDefinition<
  CorpusRebuildIndexInput,
  CorpusRebuildIndexResult
> = {
  name: "corpus_rebuild_index",
  description:
    "Build complete immutable Search Overlay content and atomically publish it.",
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
    try {
      const generation = await overlay.rebuild();
      return {
        kind: "success",
        result: {
          rebuiltIndexGeneration: generation.indexGeneration,
          contentDigest: generation.contentDigest,
          contentByteLength: generation.contentBytes.byteLength,
          index: await overlay.status(),
        },
      };
    } catch (error) {
      if (error instanceof SearchOverlayBuildError) {
        return {
          kind: "diagnostic",
          code: error.code,
          stage: "search_index_build",
          diagnostic: {
            path: error.path,
            expected: error.expected,
            actual: error.actual,
            explanation: error.message,
          },
        };
      }
      if (error instanceof SearchHeadConflictError) {
        return {
          kind: "diagnostic",
          code: "search_head_conflict",
          stage: "search_index_publication",
          diagnostic: {
            path: [],
            explanation: error.message,
          },
        };
      }
      throw error;
    }
  },
};
