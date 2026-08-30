import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import {
  FIXTURE_CORPUS_STATE,
  OfficialHeadConflictError,
  OfficialPublicationIntegrityError,
  ObjectStorePreconditionFailed,
  createOfficialCorpusRepository,
  type ConditionalObjectStore,
  type ObjectWriteCondition,
} from "@wrela/corpus-platform";

const encoder = new TextEncoder();
// Independent worked vectors emitted by both released Required Checkers for
// the Checker Contract's canonical golden Proof.
const GOLDEN_PROOF_COMPACT_STATE = Uint8Array.from(
  Buffer.from(
    "575243530001010000004b01000000000000000159e2662fb8e717ed7c3744c645a3c25ec218bbdc61b33ca5dcf70eb0f8fe3adc010059e2662fb8e717ed7c3744c645a3c25ec218bbdc61b33ca5dcf70eb0f8fe3adc",
    "hex",
  ),
);
const GOLDEN_PROOF_JOURNAL = Uint8Array.from(
  Buffer.from(
    "5752414a00010100000000000000018113b8df46f9cfe40b97b738e1a4c6d385422a7ef4235eb7e68ebc4e6a07ab4c52178d03bbfc257c65ad3ecd942200d3bdc99d3adfb43bb4a3387f185045328200000085575250460001010000007a06000000170300000012010000000400000000010000000400000000000000020b0000002800000001000000000300000012010000000400000000010000000400000000010000000400000000090000002800000000000000000600000017030000001201000000040000000001000000040000000000000000",
    "hex",
  ),
);

class MemoryObjectStore implements ConditionalObjectStore {
  readonly #objects = new Map<
    string,
    { readonly bytes: Uint8Array; readonly etag: string }
  >();
  #version = 0;

  async getObject(key: string) {
    const stored = this.#objects.get(key);
    return stored === undefined
      ? null
      : { bytes: stored.bytes.slice(), etag: stored.etag };
  }

  async putObject(
    key: string,
    bytes: Uint8Array,
    condition: ObjectWriteCondition,
  ) {
    const current = this.#objects.get(key);
    if (
      (condition.kind === "absent" && current !== undefined) ||
      (condition.kind === "etag" && current?.etag !== condition.etag)
    ) {
      throw new ObjectStorePreconditionFailed();
    }

    const etag = `"memory-${++this.#version}"`;
    this.#objects.set(key, { bytes: bytes.slice(), etag });
    return { etag };
  }
}

class CorruptingReadStore implements ConditionalObjectStore {
  corruptHead = false;
  corruptIdentity: string | null = null;
  readonly inner: ConditionalObjectStore;

  constructor(inner: ConditionalObjectStore) {
    this.inner = inner;
  }

  async getObject(key: string) {
    const stored = await this.inner.getObject(key);
    if (stored === null || !this.corruptHead) {
      if (
        stored !== null &&
        this.corruptIdentity ===
          `sha256:${createHash("sha256").update(stored.bytes).digest("hex")}`
      ) {
        return { ...stored, bytes: encoder.encode("corrupt-artifact") };
      }
      return stored;
    }
    try {
      const value = JSON.parse(new TextDecoder().decode(stored.bytes)) as {
        readonly commitManifest?: unknown;
      };
      if (value.commitManifest !== undefined) {
        return { ...stored, bytes: encoder.encode("{}") };
      }
    } catch {
      // Non-JSON immutable artifacts pass through unchanged.
    }
    return stored;
  }

  putObject(
    key: string,
    bytes: Uint8Array,
    condition: ObjectWriteCondition,
  ) {
    return this.inner.putObject(key, bytes, condition);
  }
}

const GENESIS_INPUT = {
  checkerContractId: FIXTURE_CORPUS_STATE.compatibility.checkerContract.id,
  foundationRoot: FIXTURE_CORPUS_STATE.foundationRoot,
  kernelLock: FIXTURE_CORPUS_STATE.kernelRelease,
  semanticRoot: {
    manifestVersion:
      FIXTURE_CORPUS_STATE.compatibility.semanticRootManifest.version,
    root: FIXTURE_CORPUS_STATE.pinnedSemanticRoot,
  },
  checkerViews: {
    rust: encoder.encode("rust-genesis-view-fixture"),
    go: encoder.encode("go-genesis-view-fixture"),
  },
} as const;

test("a deterministic genesis publication initializes idempotently", async () => {
  const repository = createOfficialCorpusRepository(new MemoryObjectStore());

  const initialized = await repository.initializeGenesis(GENESIS_INPUT);
  const repeated = await repository.initializeGenesis(GENESIS_INPUT);

  assert.equal(initialized.head.generation, 0);
  assert.equal(
    initialized.head.corpusRoot,
    "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  );
  assert.equal(initialized.head.leafCount, 0);
  assert.equal(
    initialized.artifacts.journal.reference.identity,
    "sha256:06292d5b33a4c2686524000dbe6061672ad6890ed19323591f55ff9658fe82b5",
  );
  assert.equal(
    initialized.artifacts.compactState.reference.identity,
    "sha256:85924ede188679799c3f836315b70d9e1aaf900aab2446ec565a82727e53f5e6",
  );
  assert.equal(
    initialized.artifacts.checkerViews.rust.reference.identity,
    "sha256:371e47c56e1676e9e7b8275b2987faf8240af3aefb343c43cca2272d56346859",
  );
  assert.equal(
    initialized.artifacts.checkerViews.go.reference.identity,
    "sha256:1fc520d3f0c59c3b9ccadc1eb2f2d91b5b57adbc98ab0ebeac4d20e6c00baca3",
  );
  assert.deepEqual(repeated, initialized);
});

test("a complete read rejects unexpected kernel-lock or Semantic Root metadata", async () => {
  const repository = createOfficialCorpusRepository(new MemoryObjectStore());
  await repository.initializeGenesis(GENESIS_INPUT);

  await assert.rejects(
    repository.readOfficialSnapshot({
      checkerContractId: GENESIS_INPUT.checkerContractId,
      foundationRoot: GENESIS_INPUT.foundationRoot,
      kernelLock: {
        ...GENESIS_INPUT.kernelLock,
        manifestDigest:
          "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      },
      semanticRoot: GENESIS_INPUT.semanticRoot,
    }),
    (error) =>
      error instanceof OfficialPublicationIntegrityError &&
      error.code === "metadata_mismatch",
  );

  await assert.rejects(
    repository.readOfficialSnapshot({
      checkerContractId: GENESIS_INPUT.checkerContractId,
      foundationRoot: GENESIS_INPUT.foundationRoot,
      kernelLock: GENESIS_INPUT.kernelLock,
      semanticRoot: {
        ...GENESIS_INPUT.semanticRoot,
        root: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      },
    }),
    (error) =>
      error instanceof OfficialPublicationIntegrityError &&
      error.code === "metadata_mismatch",
  );
});

test("staged immutable objects stay invisible until a complete guarded publication", async () => {
  const repository = createOfficialCorpusRepository(new MemoryObjectStore());
  const genesis = await repository.initializeGenesis(GENESIS_INPUT);

  const staged = await repository.stageNextPublication(genesis, {
    canonicalRecords: [encoder.encode("canonical-record-fixture")],
    journal: genesis.artifacts.journal.bytes,
    compactState: genesis.artifacts.compactState.bytes,
    checkerViews: {
      rust: encoder.encode("rust-next-view-fixture"),
      go: encoder.encode("go-next-view-fixture"),
    },
  });

  assert.deepEqual(await repository.readOfficialSnapshot(), genesis);

  const published = await repository.publishStaged(staged, genesis);

  assert.equal(published.head.generation, 1);
  assert.equal(published.head.corpusRoot, genesis.head.corpusRoot);
  assert.deepEqual(published.manifest.prior, {
    generation: 0,
    corpusRoot: genesis.head.corpusRoot,
    commitManifest: genesis.head.commitManifest,
  });
  assert.equal(published.artifacts.canonicalRecords.length, 1);
  assert.deepEqual(await repository.readOfficialSnapshot(), published);
});

test("a stale head ETag cannot replace the winning complete publication", async () => {
  const repository = createOfficialCorpusRepository(new MemoryObjectStore());
  const genesis = await repository.initializeGenesis(GENESIS_INPUT);
  const publication = (label: string) =>
    repository.stageNextPublication(genesis, {
      journal: genesis.artifacts.journal.bytes,
      compactState: genesis.artifacts.compactState.bytes,
      checkerViews: {
        rust: encoder.encode(`rust-${label}-view-fixture`),
        go: encoder.encode(`go-${label}-view-fixture`),
      },
    });
  const [winner, stale] = await Promise.all([
    publication("winner"),
    publication("stale"),
  ]);

  const publishedWinner = await repository.publishStaged(winner, genesis);

  await assert.rejects(
    repository.publishStaged(stale, genesis),
    OfficialHeadConflictError,
  );
  assert.deepEqual(await repository.readOfficialSnapshot(), publishedWinner);
});

test("a malformed official head is rejected before a snapshot is exposed", async () => {
  const store = new CorruptingReadStore(new MemoryObjectStore());
  const repository = createOfficialCorpusRepository(store);
  await repository.initializeGenesis(GENESIS_INPUT);
  store.corruptHead = true;

  await assert.rejects(
    repository.readOfficialSnapshot(),
    (error) =>
      error instanceof OfficialPublicationIntegrityError &&
      error.code === "invalid_head",
  );
});

test("a journal and compact state with different Corpus Roots cannot be staged", async () => {
  const repository = createOfficialCorpusRepository(new MemoryObjectStore());
  const genesis = await repository.initializeGenesis(GENESIS_INPUT);

  await assert.rejects(
    repository.stageNextPublication(genesis, {
      journal: genesis.artifacts.journal.bytes,
      compactState: GOLDEN_PROOF_COMPACT_STATE,
      checkerViews: {
        rust: encoder.encode("rust-mismatched-root-view"),
        go: encoder.encode("go-mismatched-root-view"),
      },
    }),
    (error) =>
      error instanceof OfficialPublicationIntegrityError &&
      error.code === "corpus_root_mismatch",
  );
  assert.deepEqual(await repository.readOfficialSnapshot(), genesis);
});

test("a digest-mismatched referenced object is rejected before exposure", async () => {
  const store = new CorruptingReadStore(new MemoryObjectStore());
  const repository = createOfficialCorpusRepository(store);
  const genesis = await repository.initializeGenesis(GENESIS_INPUT);
  store.corruptIdentity = genesis.artifacts.checkerViews.go.reference.identity;

  await assert.rejects(
    repository.readOfficialSnapshot(),
    (error) =>
      error instanceof OfficialPublicationIntegrityError &&
      error.code === "digest_mismatch",
  );
});

test("a staged descriptor cannot substitute for its immutable commit manifest", async () => {
  const repository = createOfficialCorpusRepository(new MemoryObjectStore());
  const genesis = await repository.initializeGenesis(GENESIS_INPUT);
  const staged = await repository.stageNextPublication(genesis, {
    journal: genesis.artifacts.journal.bytes,
    compactState: genesis.artifacts.compactState.bytes,
    checkerViews: {
      rust: encoder.encode("rust-staged-descriptor-view"),
      go: encoder.encode("go-staged-descriptor-view"),
    },
  });

  await assert.rejects(
    repository.publishStaged(
      {
        ...staged,
        manifest: { ...staged.manifest, generation: 99 },
      },
      genesis,
    ),
    (error) =>
      error instanceof OfficialPublicationIntegrityError &&
      error.code === "invalid_manifest",
  );
  assert.deepEqual(await repository.readOfficialSnapshot(), genesis);
});

test("a later publication cannot replace the Acceptance Journal with a rollback", async () => {
  const repository = createOfficialCorpusRepository(new MemoryObjectStore());
  const genesis = await repository.initializeGenesis(GENESIS_INPUT);
  const stagedAdmission = await repository.stageNextPublication(genesis, {
    journal: GOLDEN_PROOF_JOURNAL,
    compactState: GOLDEN_PROOF_COMPACT_STATE,
    checkerViews: {
      rust: encoder.encode("rust-golden-view"),
      go: encoder.encode("go-golden-view"),
    },
  });
  const admitted = await repository.publishStaged(stagedAdmission, genesis);
  assert.equal(
    admitted.head.corpusRoot,
    "sha256:1:59e2662fb8e717ed7c3744c645a3c25ec218bbdc61b33ca5dcf70eb0f8fe3adc",
  );

  await assert.rejects(
    repository.stageNextPublication(admitted, {
      journal: genesis.artifacts.journal.bytes,
      compactState: genesis.artifacts.compactState.bytes,
      checkerViews: {
        rust: encoder.encode("rust-rollback-view"),
        go: encoder.encode("go-rollback-view"),
      },
    }),
    (error) =>
      error instanceof OfficialPublicationIntegrityError &&
      error.code === "journal_not_extended",
  );
  assert.deepEqual(await repository.readOfficialSnapshot(), admitted);
});
