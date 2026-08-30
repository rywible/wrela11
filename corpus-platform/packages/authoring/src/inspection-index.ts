import type {
  CertificationManifestContent,
  CorpusGraphAdjacencyIndex,
  CorpusGraphEdge,
  CorpusGraphReference,
  CorpusInspectionRecord,
  CorpusInspectionSnapshot,
  CorpusRecordIndex,
  CorpusRecordReference,
} from "./corpus-record.ts";

export function corpusReferenceKey(reference: CorpusGraphReference): string {
  return `${reference.kind}:${reference.identity}`;
}

function compareReferences(
  left: CorpusGraphReference,
  right: CorpusGraphReference,
): number {
  const leftKey = corpusReferenceKey(left);
  const rightKey = corpusReferenceKey(right);
  return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
}

function compareEdges(left: CorpusGraphEdge, right: CorpusGraphEdge): number {
  const source = compareReferences(left.source, right.source);
  if (source !== 0) {
    return source;
  }
  if (left.meaning !== right.meaning) {
    return left.meaning < right.meaning ? -1 : 1;
  }
  return compareReferences(left.target, right.target);
}

function relationshipEdges(
  records: readonly CorpusInspectionRecord[],
): readonly CorpusGraphEdge[] {
  const edges: CorpusGraphEdge[] = [];

  for (const record of records) {
    const source = { kind: record.kind, identity: record.identity } as const;

    if (record.kind === "claim" || record.kind === "derived_object") {
      for (const dependency of record.declaredDependencies) {
        if (dependency.kind === "proof") {
          continue;
        }
        edges.push({
          source,
          target: dependency,
          meaning:
            dependency.kind === "claim"
              ? "declares_claim_dependency"
              : "declares_derived_object_dependency",
          contributesToSourceIdentity: true,
        });
      }
    }

    if (record.establishes !== undefined) {
      edges.push({
        source,
        target: record.establishes,
        meaning: "proof_establishes_claim",
        contributesToSourceIdentity:
          record.kind === "proof" &&
          record.canonicalContent.nodeKind === "proof" &&
          record.canonicalContent.proofFormat === "corpus",
      });
    }

    if (record.certification !== undefined) {
      edges.push({
        source,
        target: record.certification.uniquenessClaim,
        meaning: "derived_object_certified_by_uniqueness_claim",
        contributesToSourceIdentity: false,
      });
    }

    if (record.kind === "certification_manifest") {
      const manifest = record.canonicalContent as CertificationManifestContent;
      const manifestEdges = [
        {
          target: { kind: "corpus_root", identity: manifest.corpusRoot } as const,
          meaning: "manifest_binds_corpus_root" as const,
        },
        {
          target: manifest.environment,
          meaning: "manifest_binds_environment" as const,
        },
        {
          target: manifest.establishingProof,
          meaning: "manifest_binds_establishing_proof" as const,
        },
        {
          target: manifest.mechanism,
          meaning: "manifest_binds_mechanism" as const,
        },
        {
          target: manifest.realizationClaim,
          meaning: "manifest_binds_realization_claim" as const,
        },
        {
          target: {
            kind: "semantic_root",
            identity: manifest.semanticRoot.identity,
          } as const,
          meaning: "manifest_binds_semantic_root" as const,
        },
        {
          target: manifest.solveDemand,
          meaning: "manifest_binds_solve_demand" as const,
        },
        {
          target: manifest.source,
          meaning: "manifest_binds_source" as const,
        },
        {
          target: manifest.targetProfile,
          meaning: "manifest_binds_target_profile" as const,
        },
      ];

      for (const edge of manifestEdges) {
        edges.push({
          source,
          target: edge.target,
          meaning: edge.meaning,
          contributesToSourceIdentity: true,
        });
      }
    }
  }

  return edges.sort(compareEdges);
}

function appendEdge(
  index: Record<string, CorpusGraphEdge[]>,
  reference: CorpusGraphReference,
  edge: CorpusGraphEdge,
) {
  const key = corpusReferenceKey(reference);
  const existing = index[key];
  if (existing === undefined) {
    index[key] = [edge];
  } else {
    existing.push(edge);
  }
}

function createRecordIndex(
  records: readonly CorpusInspectionRecord[],
): CorpusRecordIndex {
  const byReference: Record<string, CorpusInspectionRecord> = {};
  const kindsByIdentity: Record<string, CorpusRecordReference["kind"][]> = {};

  for (const record of records) {
    byReference[corpusReferenceKey(record)] = record;
    const kinds = kindsByIdentity[record.identity];
    if (kinds === undefined) {
      kindsByIdentity[record.identity] = [record.kind];
    } else if (!kinds.includes(record.kind)) {
      kinds.push(record.kind);
      kinds.sort();
    }
  }

  return { byReference, kindsByIdentity };
}

function createGraphIndex(
  records: readonly CorpusInspectionRecord[],
): CorpusGraphAdjacencyIndex {
  const upstream: Record<string, CorpusGraphEdge[]> = {};
  const downstream: Record<string, CorpusGraphEdge[]> = {};

  for (const edge of relationshipEdges(records)) {
    appendEdge(upstream, edge.source, edge);
    appendEdge(downstream, edge.target, edge);
  }

  return { upstream, downstream };
}

export function createCorpusInspectionSnapshot(input: {
  readonly generation: number;
  readonly corpusRoot: string;
  readonly records: readonly CorpusInspectionRecord[];
}): CorpusInspectionSnapshot {
  return {
    ...input,
    recordIndex: createRecordIndex(input.records),
    graphIndex: createGraphIndex(input.records),
  };
}
