import { isJsonRecord } from "../../../protocol/src/index.ts";
import {
  CATALOG_TARGET_KINDS,
  isCatalogKey,
  isCatalogScope,
  isExactFormalIdentity,
  type CatalogScope,
  type CatalogTargetKind,
  type NameBinding,
} from "../catalog.ts";
import type { OperationDefinition } from "../operation.ts";

export interface CorpusBindNameInput {
  readonly expectedCorpusRoot: string;
  readonly expectedRevision: number | null;
  readonly scope: CatalogScope;
  readonly key: string;
  readonly displayLabel?: string;
  readonly targetKind: CatalogTargetKind;
  readonly targetIdentity: string;
}

export interface CorpusBindNameResult {
  readonly disposition: "created" | "updated" | "unchanged";
  readonly binding: NameBinding;
}

function accepts(input: unknown): input is CorpusBindNameInput {
  if (!isJsonRecord(input) || !isCatalogScope(input.scope)) {
    return false;
  }
  const allowed = new Set([
    "expectedCorpusRoot",
    "expectedRevision",
    "scope",
    "key",
    "displayLabel",
    "targetKind",
    "targetIdentity",
  ]);
  return (
    Object.keys(input).every((key) => allowed.has(key)) &&
    typeof input.expectedCorpusRoot === "string" &&
    (input.expectedRevision === null ||
      (Number.isSafeInteger(input.expectedRevision) &&
        (input.expectedRevision as number) > 0)) &&
    typeof input.key === "string" &&
    (input.displayLabel === undefined || typeof input.displayLabel === "string") &&
    CATALOG_TARGET_KINDS.includes(input.targetKind as CatalogTargetKind) &&
    typeof input.targetIdentity === "string"
  );
}

export const operation: OperationDefinition<
  CorpusBindNameInput,
  CorpusBindNameResult
> = {
  name: "corpus_bind_name",
  description: "Create or revise an exact scoped catalog Name Binding.",
  inputSchema: {
    type: "object",
    properties: {
      expectedCorpusRoot: { type: "string" },
      expectedRevision: { type: ["integer", "null"], minimum: 1 },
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
      displayLabel: { type: "string" },
      targetKind: { enum: CATALOG_TARGET_KINDS },
      targetIdentity: { type: "string" },
    },
    required: [
      "expectedCorpusRoot",
      "expectedRevision",
      "scope",
      "key",
      "targetKind",
      "targetIdentity",
    ],
    additionalProperties: false,
  },
  writeCompatibility: {
    searchOverlaySchema: "not_applicable",
  },
  accepts,
  execute(input, context) {
    if (!isCatalogKey(input.key)) {
      return {
        kind: "diagnostic",
        code: "invalid_catalog_binding",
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
    if (
      input.displayLabel !== undefined &&
      !input.displayLabel.isWellFormed()
    ) {
      return {
        kind: "diagnostic",
        code: "invalid_catalog_binding",
        stage: "catalog_validation",
        diagnostic: {
          path: ["input", "displayLabel"],
          expected: "well-formed Unicode",
          actual: input.displayLabel,
          explanation:
            "A catalog display label must contain only Unicode scalar values.",
        },
      };
    }
    if (!isExactFormalIdentity(input.targetIdentity)) {
      return {
        kind: "diagnostic",
        code: "invalid_catalog_binding",
        stage: "catalog_validation",
        diagnostic: {
          path: ["input", "targetIdentity"],
          expected: "64 lowercase hexadecimal digits",
          actual: input.targetIdentity,
          explanation:
            "A catalog target must be one exact formal content identity.",
        },
      };
    }
    if (input.expectedCorpusRoot !== context.state.officialCorpus.root) {
      return {
        kind: "diagnostic",
        code: "official_snapshot_mismatch",
        stage: "catalog_validation",
        diagnostic: {
          path: ["input", "expectedCorpusRoot"],
          expected: context.state.officialCorpus.root,
          actual: input.expectedCorpusRoot,
          explanation: "The selected official snapshot is not current.",
        },
      };
    }
    if (
      !context.officialSnapshot.contains(
        input.expectedCorpusRoot,
        input.targetKind,
        input.targetIdentity,
      )
    ) {
      return {
        kind: "diagnostic",
        code: "catalog_target_not_found",
        stage: "catalog_validation",
        diagnostic: {
          path: ["input", "targetIdentity"],
          expected: `existing ${input.targetKind} in selected official snapshot`,
          actual: input.targetIdentity,
          explanation:
            "The selected snapshot does not contain the declared exact target.",
        },
      };
    }

    const result = context.catalog.bind(input.expectedRevision, {
      scope: input.scope,
      key: input.key,
      ...(input.displayLabel === undefined
        ? {}
        : { displayLabel: input.displayLabel }),
      targetKind: input.targetKind,
      targetIdentity: input.targetIdentity,
      actor: {
        subject: context.requestContext.authenticated?.subject ?? null,
      },
    });

    if (result.kind === "conflict") {
      return {
        kind: "diagnostic",
        code: "catalog_conflict",
        stage: "catalog_update",
        diagnostic: {
          path: ["input", "expectedRevision"],
          expected: String(result.current?.revision ?? null),
          actual: result.current,
          explanation:
            "The binding changed after the caller observed its base revision.",
        },
      };
    }

    return {
      kind: "success",
      result: {
        disposition:
          result.kind === "unchanged" ? "unchanged" : result.disposition,
        binding: result.binding,
      },
    };
  },
};
