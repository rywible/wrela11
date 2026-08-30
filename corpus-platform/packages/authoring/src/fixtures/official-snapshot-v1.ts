import type { CatalogTargetKind } from "../catalog.ts";
import type { CorpusRecordKind } from "../corpus-record.ts";
import { deepFreeze } from "../immutable.ts";
import { FIXTURE_CORPUS_STATE } from "./status-v1.ts";

interface FixtureTarget {
  readonly kind: CatalogTargetKind;
  readonly identity: string;
}

function catalogTargetKind(
  recordKind: CorpusRecordKind,
): CatalogTargetKind | null {
  switch (recordKind) {
    case "claim":
    case "proof":
      return recordKind;
    case "derived_object":
      return "formal_object";
    case "certification_manifest":
      return null;
  }
}

const officialSnapshot = FIXTURE_CORPUS_STATE.inspectionSnapshots.find(
  ({ generation, corpusRoot }) =>
    generation === FIXTURE_CORPUS_STATE.officialCorpus.headGeneration &&
    corpusRoot === FIXTURE_CORPUS_STATE.officialCorpus.root,
);

if (officialSnapshot === undefined) {
  throw new Error(
    "fixture catalog requires an inspection snapshot for the exact official head",
  );
}

const targets = officialSnapshot.records.flatMap<FixtureTarget>((record) => {
  const kind = catalogTargetKind(record.kind);
  return kind === null ? [] : [{ kind, identity: record.identity }];
});

targets.sort((left, right) => {
  const leftKey = `${left.kind}\0${left.identity}`;
  const rightKey = `${right.kind}\0${right.identity}`;
  return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
});

/**
 * The catalog fixture projects membership from the same identity-addressed
 * snapshot reported by corpus_status and served by corpus_inspect. It does not
 * reproduce canonical encodings, infer membership from a leaf count, or treat
 * the non-native Certification Manifest publication record as a Formal Object.
 */
export const FIXTURE_OFFICIAL_SNAPSHOT = deepFreeze({
  root: officialSnapshot.corpusRoot,
  headGeneration: officialSnapshot.generation,
  targets,
});
