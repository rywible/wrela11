import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { FIXTURE_CORPUS_STATE } from "@wrela/corpus-platform";

const declarations = new URL(
  "../packages/protocol/declarations/",
  import.meta.url,
);

async function retainedDeclaration(identity: string): Promise<unknown> {
  const digest = identity.replace(/^sha256:/, "");
  const raw = await readFile(new URL(`sha256-${digest}.json`, declarations));
  assert.equal(createHash("sha256").update(raw).digest("hex"), digest);
  return JSON.parse(raw.toString("utf8"));
}

test("protocol and search strata resolve to separate retained declarations", async () => {
  const authoring = await retainedDeclaration(
    FIXTURE_CORPUS_STATE.compatibilitySelections.authoringProtocol.identity,
  );
  const search = await retainedDeclaration(
    FIXTURE_CORPUS_STATE.compatibilitySelections.searchOverlay.identity,
  );

  assert.deepEqual(
    {
      authoring,
      search,
    },
    {
      authoring: {
        kind: "authoring-protocol",
        version: "1.0",
        major: 1,
        compatibleChanges: ["additive_fields"],
        breakingChangesRequireNewMajor: true,
      },
      search: {
        kind: "search-overlay-schema",
        schema: "1",
      },
    },
  );
});
