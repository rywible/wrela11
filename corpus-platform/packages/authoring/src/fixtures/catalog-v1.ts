import {
  createFixtureCatalogStore,
  type CorpusOperationDependencies,
} from "../catalog.ts";
import { FIXTURE_OFFICIAL_SNAPSHOT } from "./official-snapshot-v1.ts";

export function createFixtureCorpusOperationDependencies(): CorpusOperationDependencies {
  const targetIdentities = new Set(
    FIXTURE_OFFICIAL_SNAPSHOT.targets.map(
      ({ kind, identity }) => `${kind}\0${identity}`,
    ),
  );

  return {
    catalog: createFixtureCatalogStore(),
    officialSnapshot: {
      contains(corpusRoot, targetKind, targetIdentity) {
        return (
          corpusRoot === FIXTURE_OFFICIAL_SNAPSHOT.root &&
          targetIdentities.has(`${targetKind}\0${targetIdentity}`)
        );
      },
    },
  };
}
