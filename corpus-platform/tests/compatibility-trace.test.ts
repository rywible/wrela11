import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  FIXTURE_CORPUS_STATE,
  createFixtureCorpusOperations,
  createOperationService,
  traceCompatibility,
  type CorpusState,
} from "@wrela/corpus-platform";

test("corpus_status traces each compatibility stratum to its immutable selector", async () => {
  const operations = await createFixtureCorpusOperations();

  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_status",
    input: {},
  });

  assert.equal(response.outcome.kind, "success");
  assert.ok("result" in response);
  const result = response.result as {
    readonly compatibilityTrace: unknown;
  };

  assert.deepEqual(result.compatibilityTrace, {
    checkerContract: {
      id: "1432546f23540c788088e2c5a0bd6ba9adb6eaa72db0cd1200dbd3f2498e1b65",
      selectedBy: {
        kind: "kernel_release_manifest",
        identity:
          "sha256:bea3e0392974f0df47600665c612f30df88830ffcbdd2d0589b87f80bce969a1",
      },
    },
    authoringProtocol: {
      version: "1.0",
      selectedBy: {
        kind: "authoring_protocol_declaration",
        identity:
          "sha256:c632936ff3917c82f2d76a81dd47c146692cb719a8cf3a0f26806602a4583fa5",
      },
    },
    semanticRootManifest: {
      version: "1",
      selectedBy: {
        kind: "wrela_release_declaration",
        identity:
          "sha256:7cd16be144cf7ee23e69df20eef6646517f25d9cb3152ee9e162ace1737cc15e",
      },
    },
    searchOverlay: {
      schema: "1",
      selectedBy: {
        kind: "search_overlay_schema_declaration",
        identity:
          "sha256:1e932debcc9f227e92efa4c280a150d0f8d9548cdd1276ff906b845862439113",
      },
    },
    semanticRoot: {
      root: "e9270d1ae9e62e7b9efe7c703b5d7e1494fe5e7fcd45bf3a44e977e99841ee93",
      availability: "hosted",
      endorsement: {
        status: "endorsed",
        wrelaVersion: "wrela-fixture-v1",
        semanticRoot:
          "e9270d1ae9e62e7b9efe7c703b5d7e1494fe5e7fcd45bf3a44e977e99841ee93",
        semanticRootManifestVersion: "1",
        releaseDeclaration: {
          kind: "wrela_release_declaration",
          identity:
            "sha256:7cd16be144cf7ee23e69df20eef6646517f25d9cb3152ee9e162ace1737cc15e",
        },
      },
    },
  });
});

test("an endorsement cannot select a different Semantic Root than its retained release declaration", () => {
  const inconsistentState = {
    ...FIXTURE_CORPUS_STATE,
    semanticRootContext: {
      ...FIXTURE_CORPUS_STATE.semanticRootContext,
      endorsement: {
        ...FIXTURE_CORPUS_STATE.semanticRootContext.endorsement,
        semanticRoot:
          "0f21ea8427782ac74c2a94e6308efc64d9b5f0b138b5736b84df21c859dd28bf",
      },
    },
  } as CorpusState;

  assert.throws(
    () => traceCompatibility(inconsistentState),
    /release declaration does not select the pinned Semantic Root/,
  );
});

test("an endorsement cannot reinterpret its retained Semantic Root Manifest version", () => {
  const inconsistentState = {
    ...FIXTURE_CORPUS_STATE,
    semanticRootContext: {
      ...FIXTURE_CORPUS_STATE.semanticRootContext,
      endorsement: {
        ...FIXTURE_CORPUS_STATE.semanticRootContext.endorsement,
        semanticRootManifestVersion: "2",
      },
    },
  } as CorpusState;

  assert.throws(
    () => traceCompatibility(inconsistentState),
    /release declaration uses a different Semantic Root Manifest version/,
  );
});

test("an endorsement traces to the same retained release declaration that selected its manifest", () => {
  const inconsistentState = {
    ...FIXTURE_CORPUS_STATE,
    semanticRootContext: {
      ...FIXTURE_CORPUS_STATE.semanticRootContext,
      endorsement: {
        ...FIXTURE_CORPUS_STATE.semanticRootContext.endorsement,
        releaseDeclaration: {
          kind: "wrela_release_declaration",
          identity:
            "sha256:5aa698c3ec095f539991b152dd3068ba3e9538a2b119f210450f8a2a49634c3a",
        },
      },
    },
  } as CorpusState;

  assert.throws(
    () => traceCompatibility(inconsistentState),
    /different retained Wrela release declaration/,
  );
});

test("a hosted root is not endorsed merely because a Wrela declaration is named as its selector", () => {
  const inconsistentState = {
    ...FIXTURE_CORPUS_STATE,
    semanticRootContext: {
      availability: "hosted",
      endorsement: {
        status: "not_endorsed",
      },
    },
  } as CorpusState;

  assert.throws(
    () => traceCompatibility(inconsistentState),
    /Wrela release declaration selector requires an explicit endorsement/,
  );
});

test("a constructible or hosted Semantic Root remains explicitly unendorsed without a release", () => {
  const hostedButUnendorsed = {
    ...FIXTURE_CORPUS_STATE,
    compatibilitySelections: {
      ...FIXTURE_CORPUS_STATE.compatibilitySelections,
      semanticRootManifest: {
        kind: "semantic_root_manifest",
        identity:
          "sha256:5aa698c3ec095f539991b152dd3068ba3e9538a2b119f210450f8a2a49634c3a",
      },
    },
    semanticRootContext: {
      availability: "hosted",
      endorsement: {
        status: "not_endorsed",
      },
    },
  } as const satisfies CorpusState;

  const trace = traceCompatibility(hostedButUnendorsed);

  assert.deepEqual(
    {
      availability: trace.semanticRoot.availability,
      endorsement: trace.semanticRoot.endorsement,
      manifestSelector: trace.semanticRootManifest.selectedBy,
    },
    {
      availability: "hosted",
      endorsement: {
        status: "not_endorsed",
      },
      manifestSelector: {
        kind: "semantic_root_manifest",
        identity:
          "sha256:5aa698c3ec095f539991b152dd3068ba3e9538a2b119f210450f8a2a49634c3a",
      },
    },
  );
});

test("an operation service cannot expose an inconsistent release endorsement", () => {
  const inconsistentState = {
    ...FIXTURE_CORPUS_STATE,
    semanticRootContext: {
      ...FIXTURE_CORPUS_STATE.semanticRootContext,
      endorsement: {
        ...FIXTURE_CORPUS_STATE.semanticRootContext.endorsement,
        semanticRoot:
          "0f21ea8427782ac74c2a94e6308efc64d9b5f0b138b5736b84df21c859dd28bf",
      },
    },
  } as CorpusState;

  assert.throws(
    () => createOperationService(inconsistentState, []),
    /release declaration does not select the pinned Semantic Root/,
  );
});

test("the Checker Contract trace cannot name a different kernel release manifest", () => {
  const inconsistentState = {
    ...FIXTURE_CORPUS_STATE,
    compatibilitySelections: {
      ...FIXTURE_CORPUS_STATE.compatibilitySelections,
      checkerContract: {
        kind: "kernel_release_manifest",
        identity:
          "sha256:5aa698c3ec095f539991b152dd3068ba3e9538a2b119f210450f8a2a49634c3a",
      },
    },
  } as const satisfies CorpusState;

  assert.throws(
    () => traceCompatibility(inconsistentState),
    /Checker Contract selector is not the active kernel release manifest/,
  );
});

test("the Authoring Protocol trace cannot be selected by another compatibility stratum", () => {
  const inconsistentState = {
    ...FIXTURE_CORPUS_STATE,
    compatibilitySelections: {
      ...FIXTURE_CORPUS_STATE.compatibilitySelections,
      authoringProtocol: {
        kind: "search_overlay_schema_declaration",
        identity:
          "sha256:c632936ff3917c82f2d76a81dd47c146692cb719a8cf3a0f26806602a4583fa5",
      },
    },
  } as unknown as CorpusState;

  assert.throws(
    () => traceCompatibility(inconsistentState),
    /Authoring Protocol selector is not an Authoring Protocol declaration/,
  );
});

test("the Search Overlay trace cannot be selected by another compatibility stratum", () => {
  const inconsistentState = {
    ...FIXTURE_CORPUS_STATE,
    compatibilitySelections: {
      ...FIXTURE_CORPUS_STATE.compatibilitySelections,
      searchOverlay: {
        kind: "authoring_protocol_declaration",
        identity:
          "sha256:1e932debcc9f227e92efa4c280a150d0f8d9548cdd1276ff906b845862439113",
      },
    },
  } as unknown as CorpusState;

  assert.throws(
    () => traceCompatibility(inconsistentState),
    /Search Overlay selector is not a Search Overlay schema declaration/,
  );
});
