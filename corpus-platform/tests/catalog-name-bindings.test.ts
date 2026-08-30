import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";

const EMPTY_SET_CLAIM_ID =
  "bac4fc5e027099568f1c51d8893921bb3566682836bdf96a1a041e4f0695ec2b";
const EMPTY_SET_PROOF_ID =
  "96f6849111ff7dc7aa0a0592dc6d94d279b4d5ff5e7840d85567df8bd307a828";
const EMPTY_DERIVED_OBJECT_ID =
  "6a8cb4d61e2d08bbe366d66a87aac155ba2f1fada2c9894ed7da7a01f4aa9032";

function request(operation: string, input: unknown) {
  return {
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation,
    input,
  };
}

test("core binds and exactly resolves a project Name Binding without changing formal state", async () => {
  const operations = await createFixtureCorpusOperations();
  const before = await operations.invoke(request("corpus_status", {}));
  assert.ok("result" in before);

  const scope = { kind: "project", project: "wrela11" } as const;
  const bind = await operations.invoke(
    request("corpus_bind_name", {
      expectedCorpusRoot: before.observedCorpusRoot,
      expectedRevision: null,
      scope,
      key: "wrela11/set/empty",
      displayLabel: "∅",
      targetKind: "claim",
      targetIdentity: EMPTY_SET_CLAIM_ID,
    }),
    {
      transport: "core",
      authenticated: { subject: "fixture-agent" },
    },
  );
  const resolve = await operations.invoke(
    request("corpus_resolve_name", {
      scope,
      key: "wrela11/set/empty",
    }),
  );
  const after = await operations.invoke(request("corpus_status", {}));
  assert.ok("result" in after);

  const binding = {
    scope,
    key: "wrela11/set/empty",
    displayLabel: "∅",
    targetKind: "claim",
    targetIdentity: EMPTY_SET_CLAIM_ID,
    revision: 1,
    catalogRevision: 1,
    actor: { subject: "fixture-agent" },
  };

  assert.deepEqual(bind, {
    authoringProtocolVersion: "1.0",
    operation: "corpus_bind_name",
    outcome: { kind: "success", code: "ok" },
    stage: "complete",
    observedCorpusRoot: before.observedCorpusRoot,
    result: {
      disposition: "created",
      binding,
    },
  });
  assert.deepEqual(resolve, {
    authoringProtocolVersion: "1.0",
    operation: "corpus_resolve_name",
    outcome: { kind: "success", code: "ok" },
    stage: "complete",
    observedCorpusRoot: before.observedCorpusRoot,
    result: { binding },
  });
  assert.deepEqual(after, before);
});

test("binding rejects a key that is not a stable lowercase ASCII path", async () => {
  const operations = await createFixtureCorpusOperations();
  const response = await operations.invoke(
    request("corpus_bind_name", {
      expectedCorpusRoot:
        "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      expectedRevision: null,
      scope: { kind: "public" },
      key: "Wrela11/set/empty",
      targetKind: "claim",
      targetIdentity: EMPTY_SET_CLAIM_ID,
    }),
  );

  assert.deepEqual(response.outcome, {
    kind: "diagnostic",
    code: "invalid_catalog_binding",
  });
  assert.equal(response.stage, "catalog_validation");
  assert.ok("diagnostic" in response);
  assert.deepEqual(response.diagnostic.path, ["input", "key"]);
});

test("binding rejects a value that is not an exact lowercase formal identity", async () => {
  const operations = await createFixtureCorpusOperations();
  const response = await operations.invoke(
    request("corpus_bind_name", {
      expectedCorpusRoot:
        "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      expectedRevision: null,
      scope: { kind: "public" },
      key: "wrela11/set/empty",
      targetKind: "claim",
      targetIdentity: "not-an-exact-identity",
    }),
  );

  assert.deepEqual(response.outcome, {
    kind: "diagnostic",
    code: "invalid_catalog_binding",
  });
  assert.equal(response.stage, "catalog_validation");
  assert.ok("diagnostic" in response);
  assert.deepEqual(response.diagnostic.path, ["input", "targetIdentity"]);
});

test("binding rejects a display label that is not well-formed Unicode", async () => {
  const operations = await createFixtureCorpusOperations();
  const response = await operations.invoke(
    request("corpus_bind_name", {
      expectedCorpusRoot:
        "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      expectedRevision: null,
      scope: { kind: "public" },
      key: "wrela11/set/empty",
      displayLabel: "\ud800",
      targetKind: "claim",
      targetIdentity: EMPTY_SET_CLAIM_ID,
    }),
  );

  assert.deepEqual(response.outcome, {
    kind: "diagnostic",
    code: "invalid_catalog_binding",
  });
  assert.equal(response.stage, "catalog_validation");
  assert.ok("diagnostic" in response);
  assert.deepEqual(response.diagnostic.path, ["input", "displayLabel"]);
});

test("exact resolution does not use prefixes or fall back across catalog scopes", async () => {
  const operations = await createFixtureCorpusOperations();
  const expectedCorpusRoot =
    "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
  const projectScope = { kind: "project", project: "wrela11" } as const;
  const projectBinding = await operations.invoke(
    request("corpus_bind_name", {
      expectedCorpusRoot,
      expectedRevision: null,
      scope: projectScope,
      key: "wrela11/set/empty",
      targetKind: "claim",
      targetIdentity: EMPTY_SET_CLAIM_ID,
    }),
  );
  assert.equal(projectBinding.outcome.kind, "success");

  const publicMiss = await operations.invoke(
    request("corpus_resolve_name", {
      scope: { kind: "public" },
      key: "wrela11/set/empty",
    }),
  );
  const projectMiss = await operations.invoke(
    request("corpus_resolve_name", {
      scope: projectScope,
      key: "wrela11/set",
    }),
  );
  const otherProjectMiss = await operations.invoke(
    request("corpus_resolve_name", {
      scope: { kind: "project", project: "another-project" },
      key: "wrela11/set/empty",
    }),
  );

  assert.deepEqual(
    [publicMiss, projectMiss, otherProjectMiss].map((response) => ({
      outcome: response.outcome,
      stage: response.stage,
    })),
    Array.from({ length: 3 }, () => ({
      outcome: { kind: "diagnostic", code: "catalog_name_not_found" },
      stage: "catalog_resolution",
    })),
  );

  const publicBinding = await operations.invoke(
    request("corpus_bind_name", {
      expectedCorpusRoot,
      expectedRevision: null,
      scope: { kind: "public" },
      key: "wrela11/set/empty",
      targetKind: "claim",
      targetIdentity: EMPTY_SET_CLAIM_ID,
    }),
  );
  const projectResolve = await operations.invoke(
    request("corpus_resolve_name", {
      scope: projectScope,
      key: "wrela11/set/empty",
    }),
  );
  const publicResolve = await operations.invoke(
    request("corpus_resolve_name", {
      scope: { kind: "public" },
      key: "wrela11/set/empty",
    }),
  );

  assert.equal(publicBinding.outcome.kind, "success");
  assert.ok("result" in projectResolve);
  assert.ok("result" in publicResolve);
  assert.deepEqual(
    [projectResolve.result, publicResolve.result].map((result) =>
      (result as { readonly binding: { readonly scope: unknown } }).binding
        .scope,
    ),
    [projectScope, { kind: "public" }],
  );
});

test("binding verifies the declared target kind in the selected official snapshot", async () => {
  const operations = await createFixtureCorpusOperations();
  const wrongKind = await operations.invoke(
    request("corpus_bind_name", {
      expectedCorpusRoot:
        "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      expectedRevision: null,
      scope: { kind: "public" },
      key: "wrela11/set/empty",
      targetKind: "proof",
      targetIdentity: EMPTY_SET_CLAIM_ID,
    }),
  );
  const wrongSnapshot = await operations.invoke(
    request("corpus_bind_name", {
      expectedCorpusRoot:
        "sha256:1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      expectedRevision: null,
      scope: { kind: "public" },
      key: "wrela11/set/empty",
      targetKind: "claim",
      targetIdentity: EMPTY_SET_CLAIM_ID,
    }),
  );

  assert.deepEqual(
    [wrongKind, wrongSnapshot].map((response) => ({
      outcome: response.outcome,
      stage: response.stage,
      path: "diagnostic" in response ? response.diagnostic.path : null,
    })),
    [
      {
        outcome: {
          kind: "diagnostic",
          code: "catalog_target_not_found",
        },
        stage: "catalog_validation",
        path: ["input", "targetIdentity"],
      },
      {
        outcome: {
          kind: "diagnostic",
          code: "official_snapshot_mismatch",
        },
        stage: "catalog_validation",
        path: ["input", "expectedCorpusRoot"],
      },
    ],
  );
});

test("identical binding retries are idempotent and changed content retains immutable history", async () => {
  const operations = await createFixtureCorpusOperations();
  const expectedCorpusRoot =
    "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
  const scope = { kind: "public" } as const;
  const firstRequest = request("corpus_bind_name", {
    expectedCorpusRoot,
    expectedRevision: null,
    scope,
    key: "wrela11/set/empty",
    displayLabel: "Empty set",
    targetKind: "claim",
    targetIdentity: EMPTY_SET_CLAIM_ID,
  });
  const authorOne = {
    transport: "core",
    authenticated: { subject: "author-one" },
  } as const;
  const authorTwo = {
    transport: "core",
    authenticated: { subject: "author-two" },
  } as const;

  const created = await operations.invoke(firstRequest, authorOne);
  const retriedFromOriginalBase = await operations.invoke(
    firstRequest,
    authorTwo,
  );
  const updated = await operations.invoke(
    request("corpus_bind_name", {
      expectedCorpusRoot,
      expectedRevision: 1,
      scope,
      key: "wrela11/set/empty",
      displayLabel: "Empty-set proof",
      targetKind: "proof",
      targetIdentity: EMPTY_SET_PROOF_ID,
    }),
    authorTwo,
  );
  const historical = await operations.invoke(
    request("corpus_resolve_name", {
      scope,
      key: "wrela11/set/empty",
      revision: 1,
    }),
  );
  const current = await operations.invoke(
    request("corpus_resolve_name", {
      scope,
      key: "wrela11/set/empty",
    }),
  );

  assert.ok("result" in created);
  assert.ok("result" in retriedFromOriginalBase);
  assert.ok("result" in updated);
  assert.ok("result" in historical);
  assert.ok("result" in current);
  const createdResult = created.result as {
    readonly disposition: string;
    readonly binding: unknown;
  };
  const retryResult = retriedFromOriginalBase.result as {
    readonly disposition: string;
    readonly binding: unknown;
  };
  const updatedResult = updated.result as {
    readonly disposition: string;
    readonly binding: {
      readonly revision: number;
      readonly catalogRevision: number;
      readonly targetKind: string;
      readonly targetIdentity: string;
      readonly actor: unknown;
    };
  };
  const historicalBinding = (
    historical.result as { readonly binding: unknown }
  ).binding;
  const currentBinding = (
    current.result as { readonly binding: unknown }
  ).binding;
  const expectedCreatedBinding = {
    scope,
    key: "wrela11/set/empty",
    displayLabel: "Empty set",
    targetKind: "claim",
    targetIdentity: EMPTY_SET_CLAIM_ID,
    revision: 1,
    catalogRevision: 1,
    actor: { subject: "author-one" },
  };
  const expectedUpdatedBinding = {
    scope,
    key: "wrela11/set/empty",
    displayLabel: "Empty-set proof",
    targetKind: "proof",
    targetIdentity: EMPTY_SET_PROOF_ID,
    revision: 2,
    catalogRevision: 2,
    actor: { subject: "author-two" },
  };

  assert.deepEqual(
    {
      createdDisposition: createdResult.disposition,
      createdBinding: createdResult.binding,
      retryDisposition: retryResult.disposition,
      retryBinding: retryResult.binding,
      historicalBinding,
      updatedDisposition: updatedResult.disposition,
      updatedBinding: updatedResult.binding,
      currentBinding,
    },
    {
      createdDisposition: "created",
      createdBinding: expectedCreatedBinding,
      retryDisposition: "unchanged",
      retryBinding: expectedCreatedBinding,
      historicalBinding: expectedCreatedBinding,
      updatedDisposition: "updated",
      updatedBinding: expectedUpdatedBinding,
      currentBinding: expectedUpdatedBinding,
    },
  );
});

test("concurrent writes from one binding base produce one revision and one catalog conflict", async () => {
  const operations = await createFixtureCorpusOperations();
  const expectedCorpusRoot =
    "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
  const scope = { kind: "project", project: "wrela11" } as const;
  const key = "wrela11/set/empty";
  const before = await operations.invoke(request("corpus_status", {}));
  const created = await operations.invoke(
    request("corpus_bind_name", {
      expectedCorpusRoot,
      expectedRevision: null,
      scope,
      key,
      targetKind: "claim",
      targetIdentity: EMPTY_SET_CLAIM_ID,
    }),
  );
  assert.equal(created.outcome.kind, "success");

  const [proofAttempt, objectAttempt] = await Promise.all([
    operations.invoke(
      request("corpus_bind_name", {
        expectedCorpusRoot,
        expectedRevision: 1,
        scope,
        key,
        targetKind: "proof",
        targetIdentity: EMPTY_SET_PROOF_ID,
      }),
      {
        transport: "core",
        authenticated: { subject: "proof-author" },
      },
    ),
    operations.invoke(
      request("corpus_bind_name", {
        expectedCorpusRoot,
        expectedRevision: 1,
        scope,
        key,
        targetKind: "formal_object",
        targetIdentity: EMPTY_DERIVED_OBJECT_ID,
      }),
      {
        transport: "core",
        authenticated: { subject: "object-author" },
      },
    ),
  ]);
  const current = await operations.invoke(
    request("corpus_resolve_name", { scope, key }),
  );
  const after = await operations.invoke(request("corpus_status", {}));

  assert.ok("result" in proofAttempt);
  const winningBinding = (
    proofAttempt.result as {
      readonly binding: {
        readonly revision: number;
        readonly catalogRevision: number;
      };
    }
  ).binding;
  assert.deepEqual(after, before);
  const expectedWinningBinding = {
    scope,
    key,
    targetKind: "proof",
    targetIdentity: EMPTY_SET_PROOF_ID,
    revision: 2,
    catalogRevision: 2,
    actor: { subject: "proof-author" },
  };
  assert.deepEqual(
    {
      winner: proofAttempt.outcome,
      winningBinding,
      loser: objectAttempt.outcome,
      loserStage: objectAttempt.stage,
      conflictCurrent:
        "diagnostic" in objectAttempt
          ? objectAttempt.diagnostic.actual
          : null,
      current: "result" in current ? current.result : null,
      formalStateUnchanged: {
        corpusRoot: after.observedCorpusRoot === before.observedCorpusRoot,
      },
    },
    {
      winner: { kind: "success", code: "ok" },
      winningBinding: expectedWinningBinding,
      loser: { kind: "diagnostic", code: "catalog_conflict" },
      loserStage: "catalog_update",
      conflictCurrent: expectedWinningBinding,
      current: { binding: expectedWinningBinding },
      formalStateUnchanged: {
        corpusRoot: true,
      },
    },
  );
});
