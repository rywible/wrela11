import { isJsonRecord } from "../../../protocol/src/index.ts";
import {
  CORPUS_RECORD_KINDS,
  type CorpusGraphEdge,
  type CorpusGraphEdgeMeaning,
  type CorpusGraphReference,
  type CorpusInspectionSnapshot,
  type CorpusRecordKind,
  type CorpusRecordReference,
} from "../corpus-record.ts";
import type { OperationDefinition } from "../operation.ts";
import { immutableCopy } from "../immutable.ts";
import { corpusReferenceKey } from "../inspection-index.ts";

export type {
  CorpusGraphEdge,
  CorpusGraphEdgeMeaning,
} from "../corpus-record.ts";

export const CORPUS_GRAPH_LIMITS = {
  maxDepth: 16,
  maxNodes: 256,
  maxEdges: 512,
  maxWork: 1_024,
} as const;

export type CorpusGraphDirection = "upstream" | "downstream";

export interface CorpusGraphBounds {
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxEdges: number;
  readonly maxWork: number;
}

export interface CorpusGraphInput {
  readonly generation: number;
  readonly node: CorpusRecordReference;
  readonly direction: CorpusGraphDirection;
  readonly bounds: CorpusGraphBounds;
}

export interface CorpusGraphNode {
  readonly kind: CorpusGraphReference["kind"];
  readonly identity: string;
  readonly depth: number;
}

export type CorpusGraphTruncationReason =
  | "max_depth"
  | "max_nodes"
  | "max_edges"
  | "max_work";

export interface CorpusGraphResult {
  readonly snapshot: {
    readonly generation: number;
    readonly corpusRoot: string;
  };
  readonly root: CorpusRecordReference;
  readonly direction: CorpusGraphDirection;
  readonly bounds: CorpusGraphBounds;
  readonly nodes: readonly CorpusGraphNode[];
  readonly edges: readonly CorpusGraphEdge[];
  readonly truncation: {
    readonly truncated: boolean;
    readonly reasons: readonly CorpusGraphTruncationReason[];
    readonly observed: {
      readonly depth: number;
      readonly nodes: number;
      readonly edges: number;
      readonly work: number;
    };
  };
}

function isRecordKind(value: unknown): value is CorpusRecordKind {
  return CORPUS_RECORD_KINDS.some((kind) => kind === value);
}

function isReference(value: unknown): value is CorpusRecordReference {
  return (
    isJsonRecord(value) &&
    Object.keys(value).length === 2 &&
    isRecordKind(value.kind) &&
    typeof value.identity === "string"
  );
}

function isIntegerBetween(
  value: unknown,
  minimum: number,
  maximum: number,
): value is number {
  return (
    Number.isSafeInteger(value) &&
    (value as number) >= minimum &&
    (value as number) <= maximum
  );
}

function isBounds(value: unknown): value is CorpusGraphBounds {
  return (
    isJsonRecord(value) &&
    Object.keys(value).length === 4 &&
    isIntegerBetween(value.maxDepth, 0, CORPUS_GRAPH_LIMITS.maxDepth) &&
    isIntegerBetween(value.maxNodes, 1, CORPUS_GRAPH_LIMITS.maxNodes) &&
    isIntegerBetween(value.maxEdges, 0, CORPUS_GRAPH_LIMITS.maxEdges) &&
    isIntegerBetween(value.maxWork, 0, CORPUS_GRAPH_LIMITS.maxWork)
  );
}

function accepts(input: unknown): input is CorpusGraphInput {
  return (
    isJsonRecord(input) &&
    Object.keys(input).length === 4 &&
    Number.isSafeInteger(input.generation) &&
    (input.generation as number) >= 0 &&
    isReference(input.node) &&
    (input.direction === "upstream" || input.direction === "downstream") &&
    isBounds(input.bounds)
  );
}

function traverse(
  snapshot: CorpusInspectionSnapshot,
  input: CorpusGraphInput,
): Omit<CorpusGraphResult, "snapshot" | "root" | "direction" | "bounds"> {
  const nodes: CorpusGraphNode[] = [{ ...input.node, depth: 0 }];
  const edges: CorpusGraphEdge[] = [];
  const queued = new Set([corpusReferenceKey(input.node)]);
  const includedEdges = new Set<string>();
  const queue: CorpusGraphNode[] = [nodes[0] as CorpusGraphNode];
  const reasons = new Set<CorpusGraphTruncationReason>();
  let work = 0;
  let stopped = false;

  if (input.bounds.maxWork === 0) {
    return {
      nodes,
      edges,
      truncation: {
        truncated: true,
        reasons: ["max_work"],
        observed: { depth: 0, nodes: 1, edges: 0, work: 0 },
      },
    };
  }

  while (queue.length > 0 && !stopped) {
    const current = queue.shift();
    if (current === undefined) {
      break;
    }
    if (work >= input.bounds.maxWork) {
      reasons.add("max_work");
      break;
    }
    const candidates =
      snapshot.graphIndex[input.direction][corpusReferenceKey(current)] ?? [];

    if (current.depth >= input.bounds.maxDepth) {
      if (candidates.length > 0) {
        if (work >= input.bounds.maxWork) {
          reasons.add("max_work");
          stopped = true;
          break;
        }
        work += 1;
        reasons.add("max_depth");
      }
      continue;
    }

    for (
      let candidateIndex = 0;
      candidateIndex < candidates.length;
      candidateIndex += 1
    ) {
      if (work >= input.bounds.maxWork) {
        reasons.add("max_work");
        stopped = true;
        break;
      }
      work += 1;
      const edge = candidates[candidateIndex];
      if (edge === undefined) {
        continue;
      }

      const edgeKey = `${corpusReferenceKey(edge.source)}:${edge.meaning}:${corpusReferenceKey(edge.target)}`;
      if (includedEdges.has(edgeKey)) {
        continue;
      }

      if (edges.length >= input.bounds.maxEdges) {
        reasons.add("max_edges");
        stopped = true;
        break;
      }

      const next =
        input.direction === "upstream" ? edge.target : edge.source;
      const nextKey = corpusReferenceKey(next);
      if (!queued.has(nextKey) && nodes.length >= input.bounds.maxNodes) {
        reasons.add("max_nodes");
        stopped = true;
        break;
      }

      edges.push(edge);
      includedEdges.add(edgeKey);
      if (!queued.has(nextKey)) {
        const discovered = { ...next, depth: current.depth + 1 };
        queued.add(nextKey);
        nodes.push(discovered);
        queue.push(discovered);
      }
    }
  }

  return {
    nodes,
    edges,
    truncation: {
      truncated: reasons.size > 0,
      reasons: ["max_depth", "max_nodes", "max_edges", "max_work"].filter(
        (reason): reason is CorpusGraphTruncationReason =>
          reasons.has(reason as CorpusGraphTruncationReason),
      ),
      observed: {
        depth: nodes.reduce((maximum, node) => Math.max(maximum, node.depth), 0),
        nodes: nodes.length,
        edges: edges.length,
        work,
      },
    },
  };
}

export const operation: OperationDefinition<CorpusGraphInput, CorpusGraphResult> = {
  name: "corpus_graph",
  description:
    "Traverse exact corpus relationships with explicit depth, result, and work bounds.",
  inputSchema: {
    type: "object",
    properties: {
      generation: { type: "integer", minimum: 0 },
      node: {
        type: "object",
        properties: {
          kind: { type: "string", enum: CORPUS_RECORD_KINDS },
          identity: { type: "string" },
        },
        required: ["kind", "identity"],
        additionalProperties: false,
      },
      direction: { type: "string", enum: ["upstream", "downstream"] },
      bounds: {
        type: "object",
        properties: {
          maxDepth: {
            type: "integer",
            minimum: 0,
            maximum: CORPUS_GRAPH_LIMITS.maxDepth,
          },
          maxNodes: {
            type: "integer",
            minimum: 1,
            maximum: CORPUS_GRAPH_LIMITS.maxNodes,
          },
          maxEdges: {
            type: "integer",
            minimum: 0,
            maximum: CORPUS_GRAPH_LIMITS.maxEdges,
          },
          maxWork: {
            type: "integer",
            minimum: 0,
            maximum: CORPUS_GRAPH_LIMITS.maxWork,
          },
        },
        required: ["maxDepth", "maxNodes", "maxEdges", "maxWork"],
        additionalProperties: false,
      },
    },
    required: ["generation", "node", "direction", "bounds"],
    additionalProperties: false,
  },
  accepts,
  execute(input, context) {
    if (!/^[0-9a-f]{64}$/.test(input.node.identity)) {
      return {
        kind: "diagnostic",
        code: "malformed_identity",
        stage: "corpus_graph",
        diagnostic: {
          path: ["input", "node", "identity"],
          expected: "64 lowercase hexadecimal characters",
          actual: input.node.identity,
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
        stage: "corpus_graph",
        diagnostic: {
          path: ["input", "generation"],
          expected: `available generation: ${availableGenerations.join(",")}`,
          actual: input.generation,
          explanation: "The requested corpus generation is not available.",
        },
      };
    }

    const root = snapshot.recordIndex.byReference[corpusReferenceKey(input.node)];

    const otherKinds =
      snapshot.recordIndex.kindsByIdentity[input.node.identity] ?? [];

    if (root === undefined && otherKinds.length > 0) {
      return {
        kind: "diagnostic",
        code: "kind_mismatch",
        stage: "corpus_graph",
        diagnostic: {
          path: ["input", "node", "kind"],
          expected: otherKinds.join(","),
          actual: input.node.kind,
          explanation:
            "The identity exists, but not with the requested record kind.",
        },
      };
    }

    if (root === undefined) {
      return {
        kind: "diagnostic",
        code: "unknown_identity",
        stage: "corpus_graph",
        diagnostic: {
          path: ["input", "node", "identity"],
          expected: `known ${input.node.kind} identity in generation ${input.generation}`,
          actual: input.node.identity,
          explanation: "No corpus record has the requested graph root identity.",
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
        root: input.node,
        direction: input.direction,
        bounds: input.bounds,
        ...traverse(snapshot, input),
      }),
    };
  },
};
