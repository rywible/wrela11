import { createHash } from "node:crypto";

import { isJsonRecord } from "../../../protocol/src/index.ts";
import {
  CORPUS_IDENTITY_DOMAINS,
  CORPUS_RECORD_KINDS,
  type CorpusIdentityDomain,
  type CorpusInspectionRecord,
  type CorpusRecordKind,
} from "../corpus-record.ts";
import type { OperationDefinition } from "../operation.ts";
import { immutableCopy } from "../immutable.ts";
import { corpusReferenceKey } from "../inspection-index.ts";

export interface CorpusInspectInput {
  readonly generation: number;
  readonly kind: CorpusRecordKind;
  readonly identity: string;
}

export interface CorpusInspectResult
  extends Omit<CorpusInspectionRecord, "kind"> {
  readonly snapshot: {
    readonly generation: number;
    readonly corpusRoot: string;
  };
  readonly recordKind: CorpusRecordKind;
  readonly identityDomain: CorpusIdentityDomain;
  readonly computedIdentity: string;
}

function isRecordKind(value: unknown): value is CorpusRecordKind {
  return CORPUS_RECORD_KINDS.some((kind) => kind === value);
}

function accepts(input: unknown): input is CorpusInspectInput {
  return (
    isJsonRecord(input) &&
    Object.keys(input).length === 3 &&
    Number.isSafeInteger(input.generation) &&
    (input.generation as number) >= 0 &&
    isRecordKind(input.kind) &&
    typeof input.identity === "string"
  );
}

function computeIdentity(record: CorpusInspectionRecord): string {
  return createHash("sha256")
    .update(CORPUS_IDENTITY_DOMAINS[record.kind], "ascii")
    .update(Buffer.of(0))
    .update(record.canonicalBytes.data, "base64")
    .digest("hex");
}

export const operation: OperationDefinition<
  CorpusInspectInput,
  CorpusInspectResult
> = {
  name: "corpus_inspect",
  description:
    "Inspect exact canonical corpus content by kind, identity, and snapshot generation.",
  inputSchema: {
    type: "object",
    properties: {
      generation: {
        type: "integer",
        minimum: 0,
      },
      kind: {
        type: "string",
        enum: CORPUS_RECORD_KINDS,
      },
      identity: {
        type: "string",
      },
    },
    required: ["generation", "kind", "identity"],
    additionalProperties: false,
  },
  accepts,
  execute(input, context) {
    if (!/^[0-9a-f]{64}$/.test(input.identity)) {
      return {
        kind: "diagnostic",
        code: "malformed_identity",
        stage: "corpus_inspection",
        diagnostic: {
          path: ["input", "identity"],
          expected: "64 lowercase hexadecimal characters",
          actual: input.identity,
          explanation:
            "The identity is not in canonical lowercase hexadecimal form.",
        },
      };
    }

    const snapshot = context.state.inspectionSnapshots.find(
      ({ generation }) => generation === input.generation,
    );

    if (snapshot === undefined) {
      const availableGenerations = context.state.inspectionSnapshots
        .map(({ generation }) => generation)
        .sort((left, right) => left - right);
      return {
        kind: "diagnostic",
        code: "generation_unavailable",
        stage: "corpus_inspection",
        diagnostic: {
          path: ["input", "generation"],
          expected: `available generation: ${availableGenerations.join(",")}`,
          actual: input.generation,
          explanation: "The requested corpus generation is not available.",
        },
      };
    }

    const record = snapshot.recordIndex.byReference[
      corpusReferenceKey({ kind: input.kind, identity: input.identity })
    ];

    const otherKinds = snapshot.recordIndex.kindsByIdentity[input.identity] ?? [];

    if (record === undefined && otherKinds.length > 0) {
      return {
        kind: "diagnostic",
        code: "kind_mismatch",
        stage: "corpus_inspection",
        diagnostic: {
          path: ["input", "kind"],
          expected: otherKinds.join(","),
          actual: input.kind,
          explanation:
            "The identity exists, but not with the requested record kind.",
        },
      };
    }

    if (record === undefined) {
      return {
        kind: "diagnostic",
        code: "unknown_identity",
        stage: "corpus_inspection",
        diagnostic: {
          path: ["input", "identity"],
          expected: `known ${input.kind} identity in generation ${input.generation}`,
          actual: input.identity,
          explanation: "No corpus record has the requested identity.",
        },
      };
    }

    return {
      kind: "success",
      result: immutableCopy({
        snapshot: {
          generation: snapshot.generation,
          corpusRoot: snapshot.corpusRoot,
        },
        recordKind: record.kind,
        identityDomain: CORPUS_IDENTITY_DOMAINS[record.kind],
        identity: record.identity,
        computedIdentity: computeIdentity(record),
        canonicalContent: record.canonicalContent,
        canonicalBytes: record.canonicalBytes,
        ...(record.admission === undefined ? {} : { admission: record.admission }),
        declaredDependencies: record.declaredDependencies,
        establishingProofs: record.establishingProofs,
        ...(record.establishes === undefined
          ? {}
          : { establishes: record.establishes }),
        ...(record.certification === undefined
          ? {}
          : { certification: record.certification }),
        ...(record.realization === undefined
          ? {}
          : { realization: record.realization }),
        ...(record.replay === undefined ? {} : { replay: record.replay }),
        ...(record.publication === undefined
          ? {}
          : { publication: record.publication }),
      }),
    };
  },
};
