import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
  type SearchTarget,
} from "@wrela/corpus-platform";

const OFFICIAL_CORPUS_ROOT =
  "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f";
const UNIQUENESS_PROOF_ID =
  "e2e7dcf686062e3c9ad3ff0a6b918f9d92b0b6663fd263f1bb5cf7889f4b3b2c";
const UNIQUENESS_CLAIM_ID =
  "100c7f340a44f7c889c70e43d340305e94446b70a34233214d949011396d3c0f";
const REALIZATION_PROOF_ID =
  "273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c";
const EMPTY_SET_OBJECT_ID =
  "6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032";
const REALIZATION_CLAIM_ID =
  "2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa";
const CERTIFICATION_MANIFEST_ID =
  "8535046bcfa877a6eab4a37f7eae42801eb4e4ead37ead4967d88d873cc18098";

function request(operation: string, input: unknown) {
  return {
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation,
    input,
  };
}

function targetIdentity(target: SearchTarget): string {
  return `${target.kind}:${target.identity}`;
}

test("Regression Case: every fixture search target is exactly inspectable and publication manifests stay out of formal discovery", async () => {
  const operations = await createFixtureCorpusOperations();
  const searches = await Promise.all(
    ["claim", "proof", "derived object"].map((query) =>
      operations.invoke(
        request("corpus_search", { mode: "token", query, limit: 50 }),
      ),
    ),
  );
  const targets = searches.flatMap((response) => {
    assert.equal(response.outcome.kind, "success");
    if (!("result" in response)) {
      assert.fail("formal-kind search returned a diagnostic");
    }
    const result = response.result as {
      readonly source: {
        readonly corpusRoot: string;
        readonly catalogRevision: number;
      };
      readonly results: readonly { readonly target: SearchTarget }[];
    };
    assert.equal(result.source.corpusRoot, OFFICIAL_CORPUS_ROOT);
    assert.equal(result.source.catalogRevision, 0);
    return result.results.map(({ target }) => target);
  });

  assert.deepEqual(
    new Set(targets.map(targetIdentity)),
    new Set([
      `claim:${UNIQUENESS_CLAIM_ID}`,
      `claim:${REALIZATION_CLAIM_ID}`,
      `proof:${UNIQUENESS_PROOF_ID}`,
      `proof:${REALIZATION_PROOF_ID}`,
      `derived_object:${EMPTY_SET_OBJECT_ID}`,
    ]),
  );
  assert.equal(targets.length, 5);

  const inspections = await Promise.all(
    targets.map((target) =>
      operations.invoke(
        request("corpus_inspect", {
          generation: 1,
          kind: target.kind,
          identity: target.identity,
        }),
      ),
    ),
  );
  assert.deepEqual(
    inspections.map((response) => response.outcome.kind),
    ["success", "success", "success", "success", "success"],
  );

  const [manifestSearch, manifestInspection] = await Promise.all([
    operations.invoke(
      request("corpus_search", {
        mode: "exact",
        query: CERTIFICATION_MANIFEST_ID,
        limit: 10,
      }),
    ),
    operations.invoke(
      request("corpus_inspect", {
        generation: 1,
        kind: "certification_manifest",
        identity: CERTIFICATION_MANIFEST_ID,
      }),
    ),
  ]);
  assert.equal(manifestSearch.outcome.kind, "success");
  assert.equal(manifestInspection.outcome.kind, "success");
  if (!("result" in manifestSearch) || !("result" in manifestInspection)) {
    assert.fail("manifest inclusion invariant returned a diagnostic");
  }
  assert.equal(
    (manifestSearch.result as { readonly page: { readonly totalResults: number } })
      .page.totalResults,
    0,
  );
  assert.equal(
    (manifestInspection.result as { readonly recordKind: string }).recordKind,
    "certification_manifest",
  );
});

test("Regression Case: scoped binds rebuild into search while delete preserves exact inspection and resolution", async () => {
  const operations = await createFixtureCorpusOperations();
  const bindings = [
    {
      scope: { kind: "project" as const, project: "alpha" },
      targetKind: "formal_object" as const,
      targetIdentity: EMPTY_SET_OBJECT_ID,
      displayLabel: "Alpha empty set",
    },
    {
      scope: { kind: "project" as const, project: "beta" },
      targetKind: "claim" as const,
      targetIdentity: REALIZATION_CLAIM_ID,
      displayLabel: "Beta realization claim",
    },
  ];
  for (const binding of bindings) {
    const response = await operations.invoke(
      request("corpus_bind_name", {
        expectedCorpusRoot: OFFICIAL_CORPUS_ROOT,
        expectedRevision: null,
        scope: binding.scope,
        key: "shared/formal-item",
        displayLabel: binding.displayLabel,
        targetKind: binding.targetKind,
        targetIdentity: binding.targetIdentity,
      }),
    );
    assert.equal(response.outcome.kind, "success");
  }

  const rebuild = await operations.invoke(
    request("corpus_rebuild_index", {}),
  );
  assert.equal(rebuild.outcome.kind, "success");
  const search = await operations.invoke(
    request("corpus_search", {
      mode: "exact",
      query: "shared/formal-item",
      limit: 10,
    }),
  );
  assert.equal(search.outcome.kind, "success");
  if (!("result" in search)) {
    assert.fail("search after catalog rebuild returned a diagnostic");
  }
  const searchResult = search.result as {
    readonly source: {
      readonly corpusRoot: string;
      readonly catalogRevision: number;
    };
    readonly results: readonly unknown[];
  };
  assert.deepEqual(
    {
      source: {
        corpusRoot: searchResult.source.corpusRoot,
        catalogRevision: searchResult.source.catalogRevision,
      },
      results: searchResult.results,
    },
    {
      source: { corpusRoot: OFFICIAL_CORPUS_ROOT, catalogRevision: 2 },
      results: [
        {
          target: {
            kind: "derived_object",
            identity: EMPTY_SET_OBJECT_ID,
          },
          bindings: [
            {
              scope: { kind: "project", project: "alpha" },
              key: "shared/formal-item",
              displayLabel: "Alpha empty set",
            },
          ],
        },
        {
          target: { kind: "claim", identity: REALIZATION_CLAIM_ID },
          bindings: [
            {
              scope: { kind: "project", project: "beta" },
              key: "shared/formal-item",
              displayLabel: "Beta realization claim",
            },
          ],
        },
      ],
    },
  );

  const deleted = await operations.invoke(request("corpus_delete_index", {}));
  assert.equal(deleted.outcome.kind, "success");
  const [objectInspection, claimInspection, alphaResolution, betaResolution] =
    await Promise.all([
      operations.invoke(
        request("corpus_inspect", {
          generation: 1,
          kind: "derived_object",
          identity: EMPTY_SET_OBJECT_ID,
        }),
      ),
      operations.invoke(
        request("corpus_inspect", {
          generation: 1,
          kind: "claim",
          identity: REALIZATION_CLAIM_ID,
        }),
      ),
      operations.invoke(
        request("corpus_resolve_name", {
          scope: { kind: "project", project: "alpha" },
          key: "shared/formal-item",
        }),
      ),
      operations.invoke(
        request("corpus_resolve_name", {
          scope: { kind: "project", project: "beta" },
          key: "shared/formal-item",
        }),
      ),
    ]);
  assert.deepEqual(
    [objectInspection, claimInspection, alphaResolution, betaResolution].map(
      (response) => response.outcome.kind,
    ),
    ["success", "success", "success", "success"],
  );
  if (!("result" in alphaResolution) || !("result" in betaResolution)) {
    assert.fail("exact name resolution disappeared with the search index");
  }
  const resolvedBindings = [alphaResolution, betaResolution].map(
    (response) =>
      (response.result as {
        readonly binding: {
          readonly scope: unknown;
          readonly key: string;
          readonly targetKind: string;
          readonly targetIdentity: string;
          readonly catalogRevision: number;
        };
      }).binding,
  );
  assert.deepEqual(resolvedBindings, [
    {
      scope: { kind: "project", project: "alpha" },
      key: "shared/formal-item",
      displayLabel: "Alpha empty set",
      targetKind: "formal_object",
      targetIdentity: EMPTY_SET_OBJECT_ID,
      revision: 1,
      catalogRevision: 1,
      actor: { subject: null },
    },
    {
      scope: { kind: "project", project: "beta" },
      key: "shared/formal-item",
      displayLabel: "Beta realization claim",
      targetKind: "claim",
      targetIdentity: REALIZATION_CLAIM_ID,
      revision: 1,
      catalogRevision: 2,
      actor: { subject: null },
    },
  ]);
});
