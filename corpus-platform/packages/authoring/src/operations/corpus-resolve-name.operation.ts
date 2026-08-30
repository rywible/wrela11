import { isJsonRecord } from "../../../protocol/src/index.ts";
import {
  isCatalogKey,
  isCatalogScope,
  type CatalogScope,
  type NameBinding,
} from "../catalog.ts";
import type { OperationDefinition } from "../operation.ts";

export interface CorpusResolveNameInput {
  readonly scope: CatalogScope;
  readonly key: string;
  readonly revision?: number;
}

export interface CorpusResolveNameResult {
  readonly binding: NameBinding;
}

function accepts(input: unknown): input is CorpusResolveNameInput {
  return (
    isJsonRecord(input) &&
    Object.keys(input).every((key) =>
      new Set(["scope", "key", "revision"]).has(key),
    ) &&
    isCatalogScope(input.scope) &&
    typeof input.key === "string" &&
    (input.revision === undefined ||
      (Number.isSafeInteger(input.revision) &&
        (input.revision as number) > 0))
  );
}

export const operation: OperationDefinition<
  CorpusResolveNameInput,
  CorpusResolveNameResult
> = {
  name: "corpus_resolve_name",
  description:
    "Resolve one exact scoped catalog key without fuzzy or cross-scope fallback.",
  inputSchema: {
    type: "object",
    properties: {
      scope: {
        oneOf: [
          {
            type: "object",
            properties: { kind: { const: "public" } },
            required: ["kind"],
            additionalProperties: false,
          },
          {
            type: "object",
            properties: {
              kind: { const: "project" },
              project: { type: "string" },
            },
            required: ["kind", "project"],
            additionalProperties: false,
          },
        ],
      },
      key: { type: "string" },
      revision: { type: "integer", minimum: 1 },
    },
    required: ["scope", "key"],
    additionalProperties: false,
  },
  accepts,
  execute(input, context) {
    if (!isCatalogKey(input.key)) {
      return {
        kind: "diagnostic",
        code: "invalid_catalog_name",
        stage: "catalog_validation",
        diagnostic: {
          path: ["input", "key"],
          expected: "lowercase ASCII path",
          actual: input.key,
          explanation:
            "A catalog key must contain lowercase ASCII path segments.",
        },
      };
    }
    const binding = context.catalog.resolve(
      input.scope,
      input.key,
      input.revision,
    );
    if (binding === null) {
      return {
        kind: "diagnostic",
        code: "catalog_name_not_found",
        stage: "catalog_resolution",
        diagnostic: {
          path:
            input.revision === undefined
              ? ["input", "key"]
              : ["input", "revision"],
          expected: "exact catalog Name Binding",
          actual: {
            scope: input.scope,
            key: input.key,
            ...(input.revision === undefined
              ? {}
              : { revision: input.revision }),
          },
          explanation:
            "No binding exists for the exact requested scope, key, and revision.",
        },
      };
    }
    return { kind: "success", result: { binding } };
  },
};
