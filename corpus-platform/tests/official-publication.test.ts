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
const GOLDEN_PROOF_BYTES = GOLDEN_PROOF_JOURNAL.subarray(83);
const GOLDEN_PROOF_IDENTITY =
  "52178d03bbfc257c65ad3ecd942200d3bdc99d3adfb43bb4a3387f1850453282";
const OVER_LIMIT_REQUEST_COMPACT_STATE = Uint8Array.from(
  Buffer.from(
    "575243530001010000004b0100000000000000019618ba9fcb9d9931ba2ceac2e84e5b0fba222affc16a681c706e2eee1d73cebe01009618ba9fcb9d9931ba2ceac2e84e5b0fba222affc16a681c706e2eee1d73cebe",
    "hex",
  ),
);
const OVER_LIMIT_JOURNAL_COMPACT_STATE = Uint8Array.from(
  Buffer.from(
    "575243530001010000004b01000000000000001028a6344029126e4746a249bf90c6fce81466fc1243ebf1a964142599107e51cb010428a6344029126e4746a249bf90c6fce81466fc1243ebf1a964142599107e51cb",
    "hex",
  ),
);

function journalFixture(
  entryCount: number,
  requestSize: number,
): Uint8Array {
  const entrySize = 68 + requestSize;
  const journal = Buffer.alloc(15 + entryCount * entrySize);
  Buffer.from("WRAJ\0\x01\x01", "binary").copy(journal);
  journal.writeBigUInt64BE(BigInt(entryCount), 7);
  for (let ordinal = 0; ordinal < entryCount; ordinal += 1) {
    const offset = 15 + ordinal * entrySize;
    journal.fill(ordinal + 1, offset, offset + 32);
    journal.fill(ordinal + 17, offset + 32, offset + 64);
    journal.writeUInt32BE(requestSize, offset + 64);
    journal.fill(ordinal + 33, offset + 68, offset + entrySize);
  }
  return journal;
}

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

class CommitThenFailConditionalWriteStore implements ConditionalObjectStore {
  failNextConditionalWrite = false;
  loseNextConditionalResponse = false;
  readonly inner: ConditionalObjectStore;

  constructor(inner: ConditionalObjectStore) {
    this.inner = inner;
  }

  getObject(key: string) {
    return this.inner.getObject(key);
  }

  async putObject(
    key: string,
    bytes: Uint8Array,
    condition: ObjectWriteCondition,
  ) {
    const result = await this.inner.putObject(key, bytes, condition);
    if (condition.kind === "etag" && this.failNextConditionalWrite) {
      this.failNextConditionalWrite = false;
      throw new ObjectStorePreconditionFailed();
    }
    if (condition.kind === "etag" && this.loseNextConditionalResponse) {
      this.loseNextConditionalResponse = false;
      throw new Error("simulated lost object-store response");
    }
    return result;
  }
}

class ForgedSnapshotStore implements ConditionalObjectStore {
  forgedHead: Uint8Array | null = null;
  forgedManifest: Uint8Array | null = null;
  observedJournalIdentity: string | null = null;
  journalBodyReads = 0;
  readonly inner: ConditionalObjectStore;

  constructor(inner: ConditionalObjectStore) {
    this.inner = inner;
  }

  async getObject(key: string) {
    const stored = await this.inner.getObject(key);
    if (
      stored !== null &&
      this.observedJournalIdentity === storageIdentity(stored.bytes)
    ) {
      this.journalBodyReads += 1;
    }
    if (stored === null && this.forgedManifest !== null) {
      return {
        bytes: this.forgedManifest.slice(),
        etag: '"forged-manifest"',
      };
    }
    if (stored !== null && this.forgedHead !== null) {
      try {
        const value = JSON.parse(new TextDecoder().decode(stored.bytes)) as {
          readonly commitManifest?: unknown;
        };
        if (value.commitManifest !== undefined) {
          return { ...stored, bytes: this.forgedHead.slice() };
        }
      } catch {
        // Non-JSON immutable artifacts pass through unchanged.
      }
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

function storageIdentity(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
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
    initialized.artifacts.journal.reference.storageDigest,
    "sha256:06292d5b33a4c2686524000dbe6061672ad6890ed19323591f55ff9658fe82b5",
  );
  assert.equal(
    initialized.artifacts.compactState.reference.storageDigest,
    "sha256:85924ede188679799c3f836315b70d9e1aaf900aab2446ec565a82727e53f5e6",
  );
  assert.equal(
    initialized.artifacts.checkerViews.rust.reference.storageDigest,
    "sha256:371e47c56e1676e9e7b8275b2987faf8240af3aefb343c43cca2272d56346859",
  );
  assert.equal(
    initialized.artifacts.checkerViews.go.reference.storageDigest,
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
    canonicalRecords: [
      {
        formalKind: "proof",
        formalIdentity: GOLDEN_PROOF_IDENTITY,
        bytes: GOLDEN_PROOF_BYTES,
      },
    ],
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

test("a canonical record binds its formal kind and native identity separately from storage digest", async () => {
  const repository = createOfficialCorpusRepository(new MemoryObjectStore());
  const genesis = await repository.initializeGenesis(GENESIS_INPUT);
  const staged = await repository.stageNextPublication(genesis, {
    canonicalRecords: [
      {
        formalKind: "proof",
        formalIdentity: GOLDEN_PROOF_IDENTITY,
        bytes: GOLDEN_PROOF_BYTES,
      },
    ],
    journal: GOLDEN_PROOF_JOURNAL,
    compactState: GOLDEN_PROOF_COMPACT_STATE,
    checkerViews: {
      rust: encoder.encode("rust-formal-identity-view-fixture"),
      go: encoder.encode("go-formal-identity-view-fixture"),
    },
  });

  const published = await repository.publishStaged(staged, genesis);

  assert.deepEqual(published.artifacts.canonicalRecords[0]?.reference, {
    kind: "canonical-record",
    formalKind: "proof",
    formalIdentity: GOLDEN_PROOF_IDENTITY,
    storageDigest:
      "sha256:cbe7876efa474be31f187e178c912268273e6898f8023d3b08e2a01de124fdee",
    byteLength: 133,
  });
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

test("an ETag cannot authorize publication when paired with stale expected head bytes", async () => {
  const repository = createOfficialCorpusRepository(new MemoryObjectStore());
  const genesis = await repository.initializeGenesis(GENESIS_INPUT);
  const winner = await repository.stageNextPublication(genesis, {
    journal: GOLDEN_PROOF_JOURNAL,
    compactState: GOLDEN_PROOF_COMPACT_STATE,
    checkerViews: {
      rust: encoder.encode("rust-winner-view-fixture"),
      go: encoder.encode("go-winner-view-fixture"),
    },
  });
  const rollback = await repository.stageNextPublication(genesis, {
    journal: genesis.artifacts.journal.bytes,
    compactState: genesis.artifacts.compactState.bytes,
    checkerViews: {
      rust: encoder.encode("rust-rollback-view-fixture"),
      go: encoder.encode("go-rollback-view-fixture"),
    },
  });
  const publishedWinner = await repository.publishStaged(winner, genesis);

  await assert.rejects(
    repository.publishStaged(rollback, {
      ...genesis,
      etag: publishedWinner.etag,
    }),
    OfficialHeadConflictError,
  );
  assert.deepEqual(await repository.readOfficialSnapshot(), publishedWinner);
});

test("a committed staged head is recovered when its conditional response is lost", async () => {
  const store = new CommitThenFailConditionalWriteStore(
    new MemoryObjectStore(),
  );
  const repository = createOfficialCorpusRepository(store);
  const genesis = await repository.initializeGenesis(GENESIS_INPUT);
  const staged = await repository.stageNextPublication(genesis, {
    journal: GOLDEN_PROOF_JOURNAL,
    compactState: GOLDEN_PROOF_COMPACT_STATE,
    checkerViews: {
      rust: encoder.encode("rust-lost-response-view-fixture"),
      go: encoder.encode("go-lost-response-view-fixture"),
    },
  });
  store.failNextConditionalWrite = true;

  const recovered = await repository.publishStaged(staged, genesis);

  assert.deepEqual(await repository.readOfficialSnapshot(), recovered);
  assert.equal(recovered.head.generation, 1);
});

test("retrying after an unknown committed head response is idempotent", async () => {
  const store = new CommitThenFailConditionalWriteStore(
    new MemoryObjectStore(),
  );
  const repository = createOfficialCorpusRepository(store);
  const genesis = await repository.initializeGenesis(GENESIS_INPUT);
  const staged = await repository.stageNextPublication(genesis, {
    journal: GOLDEN_PROOF_JOURNAL,
    compactState: GOLDEN_PROOF_COMPACT_STATE,
    checkerViews: {
      rust: encoder.encode("rust-idempotent-retry-view-fixture"),
      go: encoder.encode("go-idempotent-retry-view-fixture"),
    },
  });
  store.loseNextConditionalResponse = true;

  await assert.rejects(
    repository.publishStaged(staged, genesis),
    /simulated lost object-store response/,
  );
  const recovered = await repository.publishStaged(staged, genesis);

  assert.deepEqual(await repository.readOfficialSnapshot(), recovered);
  assert.equal(recovered.head.generation, 1);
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

test("a WRAJ entry cannot retain a checking request above 1,048,576 bytes", async () => {
  const repository = createOfficialCorpusRepository(new MemoryObjectStore());
  const genesis = await repository.initializeGenesis(GENESIS_INPUT);

  await assert.rejects(
    repository.stageNextPublication(genesis, {
      journal: journalFixture(1, 1_048_577),
      compactState: OVER_LIMIT_REQUEST_COMPACT_STATE,
      checkerViews: {
        rust: encoder.encode("rust-over-limit-request-view"),
        go: encoder.encode("go-over-limit-request-view"),
      },
    }),
    (error) =>
      error instanceof OfficialPublicationIntegrityError &&
      error.code === "invalid_artifact",
  );
  assert.deepEqual(await repository.readOfficialSnapshot(), genesis);
});

test("a complete WRAJ cannot exceed 16,777,216 bytes", async () => {
  const repository = createOfficialCorpusRepository(new MemoryObjectStore());
  const genesis = await repository.initializeGenesis(GENESIS_INPUT);

  await assert.rejects(
    repository.stageNextPublication(genesis, {
      journal: journalFixture(16, 1_048_576),
      compactState: OVER_LIMIT_JOURNAL_COMPACT_STATE,
      checkerViews: {
        rust: encoder.encode("rust-over-limit-journal-view"),
        go: encoder.encode("go-over-limit-journal-view"),
      },
    }),
    (error) =>
      error instanceof OfficialPublicationIntegrityError &&
      error.code === "invalid_artifact",
  );
  assert.deepEqual(await repository.readOfficialSnapshot(), genesis);
});

test("a digest-mismatched referenced object is rejected before exposure", async () => {
  const store = new CorruptingReadStore(new MemoryObjectStore());
  const repository = createOfficialCorpusRepository(store);
  const genesis = await repository.initializeGenesis(GENESIS_INPUT);
  store.corruptIdentity =
    genesis.artifacts.checkerViews.go.reference.storageDigest;

  await assert.rejects(
    repository.readOfficialSnapshot(),
    (error) =>
      error instanceof OfficialPublicationIntegrityError &&
      error.code === "digest_mismatch",
  );
});

test("an oversized WRAJ reference is rejected before its body is downloaded", async () => {
  const store = new ForgedSnapshotStore(new MemoryObjectStore());
  const repository = createOfficialCorpusRepository(store);
  const genesis = await repository.initializeGenesis(GENESIS_INPUT);
  const artifacts = {
    ...genesis.manifest.artifacts,
    journal: {
      ...genesis.manifest.artifacts.journal,
      byteLength: 16_777_217,
    },
  };
  const forgedManifest = { ...genesis.manifest, artifacts };
  const manifestBytes = encoder.encode(JSON.stringify(forgedManifest));
  const commitManifest = {
    kind: "commit-manifest" as const,
    storageDigest: storageIdentity(manifestBytes),
    byteLength: manifestBytes.byteLength,
  };
  store.observedJournalIdentity =
    genesis.artifacts.journal.reference.storageDigest;
  store.forgedManifest = manifestBytes;
  store.forgedHead = encoder.encode(
    JSON.stringify({ ...genesis.head, artifacts, commitManifest }),
  );

  await assert.rejects(
    repository.readOfficialSnapshot(),
    (error) =>
      error instanceof OfficialPublicationIntegrityError &&
      error.code === "invalid_head",
  );
  assert.equal(store.journalBodyReads, 0);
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
