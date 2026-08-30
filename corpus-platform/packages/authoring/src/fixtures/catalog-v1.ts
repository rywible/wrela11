import {
  createFixtureCatalogStore,
  type CatalogTargetKind,
  type CorpusOperationDependencies,
} from "../catalog.ts";
import { FIXTURE_CORPUS_STATE } from "./status-v1.ts";

const FIXTURE_TARGETS = Object.freeze([
  {
    kind: "claim",
    identity:
      "bac4fc5e027099568f1c51d8893921bb3566682836bdf96a1a041e4f0695ec2b",
  },
  {
    kind: "proof",
    identity:
      "96f6849111ff7dc7aa0a0592dc6d94d279b4d5ff5e7840d85567df8bd307a828",
  },
  {
    kind: "formal_object",
    identity:
      "6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032",
  },
] as const satisfies readonly {
  readonly kind: CatalogTargetKind;
  readonly identity: string;
}[]);

export function createFixtureCorpusOperationDependencies(): CorpusOperationDependencies {
  const targetIdentities = new Set(
    FIXTURE_TARGETS.map(({ kind, identity }) => `${kind}\0${identity}`),
  );

  return {
    catalog: createFixtureCatalogStore(),
    officialSnapshot: {
      contains(corpusRoot, targetKind, targetIdentity) {
        return (
          corpusRoot === FIXTURE_CORPUS_STATE.officialCorpus.root &&
          targetIdentities.has(`${targetKind}\0${targetIdentity}`)
        );
      },
    },
  };
}
