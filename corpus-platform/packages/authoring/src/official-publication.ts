import { createHash } from "node:crypto";

import type { KernelReleaseIdentity } from "./state.ts";

const OFFICIAL_HEAD_KEY = "official/head";
const EMPTY_CORPUS_ROOT =
  "sha256:0:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

// Exact empty WRAJ and WRCS values from Checker Contract version 1. These are
// fixed worked vectors, not a platform-owned encoder for canonical content.
const GENESIS_JOURNAL = Uint8Array.from(
  Buffer.from("5752414a0001010000000000000000", "hex"),
);
const GENESIS_COMPACT_STATE = Uint8Array.from(
  Buffer.from(
    "575243530001010000002a010000000000000000e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b85500",
    "hex",
  ),
);

export type ObjectWriteCondition =
  | { readonly kind: "absent" }
  | { readonly kind: "etag"; readonly etag: string };

export interface ConditionalObjectStore {
  readonly getObject: (
    key: string,
  ) => Promise<{ readonly bytes: Uint8Array; readonly etag: string } | null>;
  readonly putObject: (
    key: string,
    bytes: Uint8Array,
    condition: ObjectWriteCondition,
  ) => Promise<{ readonly etag: string }>;
}

export class ObjectStorePreconditionFailed extends Error {
  constructor() {
    super("object-store precondition failed");
    this.name = "ObjectStorePreconditionFailed";
  }
}

export type OfficialPublicationIntegrityCode =
  | "corpus_root_mismatch"
  | "digest_mismatch"
  | "invalid_head"
  | "invalid_manifest"
  | "journal_not_extended"
  | "metadata_mismatch"
  | "not_initialized"
  | "invalid_artifact";

export class OfficialPublicationIntegrityError extends Error {
  readonly code: OfficialPublicationIntegrityCode;

  constructor(code: OfficialPublicationIntegrityCode) {
    super("official publication failed integrity validation");
    this.name = "OfficialPublicationIntegrityError";
    this.code = code;
  }
}

export class OfficialHeadConflictError extends Error {
  constructor() {
    super("official head changed before publication");
    this.name = "OfficialHeadConflictError";
  }
}

export interface SemanticRootMetadata {
  readonly manifestVersion: string;
  readonly root: string;
}

export interface OfficialPublicationMetadata {
  readonly checkerContractId: string;
  readonly foundationRoot: string;
  readonly kernelLock: KernelReleaseIdentity;
  readonly semanticRoot: SemanticRootMetadata;
}

export type ImmutableArtifactKind =
  | "canonical-record"
  | "journal"
  | "compact-state"
  | "checker-view-rust"
  | "checker-view-go"
  | "commit-manifest";

export interface ImmutableArtifactReference {
  readonly kind: ImmutableArtifactKind;
  readonly identity: string;
  readonly byteLength: number;
}

export interface PriorCommitManifest {
  readonly generation: number;
  readonly corpusRoot: string;
  readonly commitManifest: ImmutableArtifactReference;
}

export interface CommitManifest extends OfficialPublicationMetadata {
  readonly formatVersion: 1;
  readonly generation: number;
  readonly prior: PriorCommitManifest | null;
  readonly corpusRoot: string;
  readonly leafCount: number;
  readonly artifacts: {
    readonly canonicalRecords: readonly ImmutableArtifactReference[];
    readonly journal: ImmutableArtifactReference;
    readonly compactState: ImmutableArtifactReference;
    readonly checkerViews: {
      readonly rust: ImmutableArtifactReference;
      readonly go: ImmutableArtifactReference;
    };
  };
}

export interface OfficialHead extends OfficialPublicationMetadata {
  readonly formatVersion: 1;
  readonly generation: number;
  readonly corpusRoot: string;
  readonly leafCount: number;
  readonly commitManifest: ImmutableArtifactReference;
  readonly artifacts: CommitManifest["artifacts"];
}

export interface ResolvedImmutableArtifact {
  readonly reference: ImmutableArtifactReference;
  readonly bytes: Uint8Array;
}

export interface OfficialCorpusSnapshot {
  readonly etag: string;
  readonly head: OfficialHead;
  readonly manifest: CommitManifest;
  readonly artifacts: {
    readonly canonicalRecords: readonly ResolvedImmutableArtifact[];
    readonly journal: ResolvedImmutableArtifact;
    readonly compactState: ResolvedImmutableArtifact;
    readonly checkerViews: {
      readonly rust: ResolvedImmutableArtifact;
      readonly go: ResolvedImmutableArtifact;
    };
  };
}

export interface GenesisPublicationInput extends OfficialPublicationMetadata {
  readonly checkerViews: {
    readonly rust: Uint8Array;
    readonly go: Uint8Array;
  };
}

export interface NextPublicationInput {
  readonly canonicalRecords?: readonly Uint8Array[];
  readonly journal: Uint8Array;
  readonly compactState: Uint8Array;
  readonly checkerViews: {
    readonly rust: Uint8Array;
    readonly go: Uint8Array;
  };
}

export interface StagedOfficialPublication {
  readonly head: OfficialHead;
  readonly manifest: CommitManifest;
}

export interface OfficialCorpusRepository {
  readonly initializeGenesis: (
    input: GenesisPublicationInput,
  ) => Promise<OfficialCorpusSnapshot>;
  readonly readOfficialSnapshot: (
    expectedMetadata?: OfficialPublicationMetadata,
  ) => Promise<OfficialCorpusSnapshot>;
  readonly stageNextPublication: (
    prior: OfficialCorpusSnapshot,
    input: NextPublicationInput,
  ) => Promise<StagedOfficialPublication>;
  readonly publishStaged: (
    staged: StagedOfficialPublication,
    expectedPrior: OfficialCorpusSnapshot,
  ) => Promise<OfficialCorpusSnapshot>;
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  return Buffer.from(left).equals(Buffer.from(right));
}

function jsonBytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value));
}

function decodeJson(
  bytes: Uint8Array,
  code: "invalid_head" | "invalid_manifest",
): unknown {
  try {
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    ) as unknown;
  } catch {
    throw new OfficialPublicationIntegrityError(code);
  }
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(
  value: Readonly<Record<string, unknown>>,
  expected: readonly string[],
): boolean {
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  return (
    actual.length === wanted.length &&
    actual.every((key, index) => key === wanted[index])
  );
}

function isSafeCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && typeof value === "number" && value >= 0;
}

function isHexIdentity(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function isDigestIdentity(value: unknown): value is string {
  return typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value);
}

function isCorpusRoot(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^sha256:(?:0|[1-9][0-9]*):[0-9a-f]{64}$/.test(value)
  );
}

function isKernelReleaseIdentity(value: unknown): value is KernelReleaseIdentity {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "version",
      "manifestDigest",
      "processProtocolVersion",
      "requiredCheckers",
    ]) ||
    typeof value.version !== "string" ||
    value.version.length === 0 ||
    !isDigestIdentity(value.manifestDigest) ||
    typeof value.processProtocolVersion !== "string" ||
    value.processProtocolVersion.length === 0 ||
    !isRecord(value.requiredCheckers) ||
    !hasExactKeys(value.requiredCheckers, ["rust", "go"])
  ) {
    return false;
  }
  for (const checker of [
    value.requiredCheckers.rust,
    value.requiredCheckers.go,
  ]) {
    if (
      !isRecord(checker) ||
      !hasExactKeys(checker, ["artifactDigest"]) ||
      !isDigestIdentity(checker.artifactDigest)
    ) {
      return false;
    }
  }
  return true;
}

function isSemanticRootMetadata(value: unknown): value is SemanticRootMetadata {
  return (
    isRecord(value) &&
    hasExactKeys(value, ["manifestVersion", "root"]) &&
    typeof value.manifestVersion === "string" &&
    value.manifestVersion.length > 0 &&
    isHexIdentity(value.root)
  );
}

function isPublicationMetadata(
  value: Readonly<Record<string, unknown>>,
): value is Readonly<Record<string, unknown>> & OfficialPublicationMetadata {
  return (
    isHexIdentity(value.checkerContractId) &&
    isHexIdentity(value.foundationRoot) &&
    isKernelReleaseIdentity(value.kernelLock) &&
    isSemanticRootMetadata(value.semanticRoot)
  );
}

const ARTIFACT_KINDS = new Set<ImmutableArtifactKind>([
  "canonical-record",
  "journal",
  "compact-state",
  "checker-view-rust",
  "checker-view-go",
  "commit-manifest",
]);

function isArtifactReference(
  value: unknown,
  expectedKind?: ImmutableArtifactKind,
): value is ImmutableArtifactReference {
  return (
    isRecord(value) &&
    hasExactKeys(value, ["kind", "identity", "byteLength"]) &&
    typeof value.kind === "string" &&
    ARTIFACT_KINDS.has(value.kind as ImmutableArtifactKind) &&
    (expectedKind === undefined || value.kind === expectedKind) &&
    isDigestIdentity(value.identity) &&
    isSafeCount(value.byteLength)
  );
}

function isManifestArtifacts(value: unknown): value is CommitManifest["artifacts"] {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "canonicalRecords",
      "journal",
      "compactState",
      "checkerViews",
    ]) ||
    !Array.isArray(value.canonicalRecords) ||
    !value.canonicalRecords.every((item) =>
      isArtifactReference(item, "canonical-record"),
    ) ||
    !isArtifactReference(value.journal, "journal") ||
    !isArtifactReference(value.compactState, "compact-state") ||
    !isRecord(value.checkerViews) ||
    !hasExactKeys(value.checkerViews, ["rust", "go"]) ||
    !isArtifactReference(value.checkerViews.rust, "checker-view-rust") ||
    !isArtifactReference(value.checkerViews.go, "checker-view-go")
  ) {
    return false;
  }
  return true;
}

function isPriorManifest(value: unknown): value is PriorCommitManifest {
  return (
    isRecord(value) &&
    hasExactKeys(value, ["generation", "corpusRoot", "commitManifest"]) &&
    isSafeCount(value.generation) &&
    isCorpusRoot(value.corpusRoot) &&
    isArtifactReference(value.commitManifest, "commit-manifest")
  );
}

function parseOfficialHead(bytes: Uint8Array): OfficialHead {
  const value = decodeJson(bytes, "invalid_head");
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "formatVersion",
      "generation",
      "checkerContractId",
      "foundationRoot",
      "kernelLock",
      "semanticRoot",
      "corpusRoot",
      "leafCount",
      "commitManifest",
      "artifacts",
    ]) ||
    value.formatVersion !== 1 ||
    !isSafeCount(value.generation) ||
    !isPublicationMetadata(value) ||
    !isCorpusRoot(value.corpusRoot) ||
    !isSafeCount(value.leafCount) ||
    !isArtifactReference(value.commitManifest, "commit-manifest") ||
    !isManifestArtifacts(value.artifacts)
  ) {
    throw new OfficialPublicationIntegrityError("invalid_head");
  }
  return {
    formatVersion: value.formatVersion,
    generation: value.generation,
    checkerContractId: value.checkerContractId,
    foundationRoot: value.foundationRoot,
    kernelLock: value.kernelLock,
    semanticRoot: value.semanticRoot,
    corpusRoot: value.corpusRoot,
    leafCount: value.leafCount,
    commitManifest: value.commitManifest,
    artifacts: value.artifacts,
  };
}

function parseCommitManifest(bytes: Uint8Array): CommitManifest {
  const value = decodeJson(bytes, "invalid_manifest");
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "formatVersion",
      "generation",
      "prior",
      "checkerContractId",
      "foundationRoot",
      "kernelLock",
      "semanticRoot",
      "corpusRoot",
      "leafCount",
      "artifacts",
    ]) ||
    value.formatVersion !== 1 ||
    !isSafeCount(value.generation) ||
    !(value.prior === null || isPriorManifest(value.prior)) ||
    !isPublicationMetadata(value) ||
    !isCorpusRoot(value.corpusRoot) ||
    !isSafeCount(value.leafCount) ||
    !isManifestArtifacts(value.artifacts)
  ) {
    throw new OfficialPublicationIntegrityError("invalid_manifest");
  }
  return {
    formatVersion: value.formatVersion,
    generation: value.generation,
    prior: value.prior,
    checkerContractId: value.checkerContractId,
    foundationRoot: value.foundationRoot,
    kernelLock: value.kernelLock,
    semanticRoot: value.semanticRoot,
    corpusRoot: value.corpusRoot,
    leafCount: value.leafCount,
    artifacts: value.artifacts,
  };
}

function identity(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function sha256(...parts: readonly Uint8Array[]): Buffer {
  const hash = createHash("sha256");
  for (const part of parts) {
    hash.update(part);
  }
  return hash.digest();
}

function ascii(value: string): Buffer {
  return Buffer.from(value, "ascii");
}

function exactPrefix(bytes: Buffer, prefix: readonly number[]): boolean {
  return (
    bytes.byteLength >= prefix.length &&
    prefix.every((value, index) => bytes[index] === value)
  );
}

function safeU64(bytes: Buffer, offset: number): number {
  const value = bytes.readBigUInt64BE(offset);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new OfficialPublicationIntegrityError("invalid_artifact");
  }
  return Number(value);
}

function foldFrontier(frontier: ReadonlyMap<number, Buffer>): Buffer {
  let root: Buffer | null = null;
  for (const level of [...frontier.keys()].sort((left, right) => left - right)) {
    const subtree = frontier.get(level);
    if (subtree === undefined) {
      throw new OfficialPublicationIntegrityError("invalid_artifact");
    }
    root = root === null ? subtree : sha256(Uint8Array.of(1), subtree, root);
  }
  return root ?? sha256(new Uint8Array());
}

function appendLeaf(
  count: number,
  frontier: Map<number, Buffer>,
  leaf: Buffer,
): void {
  let level = 0;
  let carry = leaf;
  const ordinal = BigInt(count);
  while ((ordinal & (1n << BigInt(level))) !== 0n) {
    const left = frontier.get(level);
    if (left === undefined) {
      throw new OfficialPublicationIntegrityError("invalid_artifact");
    }
    frontier.delete(level);
    carry = sha256(Uint8Array.of(1), left, carry);
    level += 1;
  }
  frontier.set(level, carry);
}

function checkpoint(leafCount: number, root: Uint8Array): string {
  return `sha256:${leafCount}:${Buffer.from(root).toString("hex")}`;
}

// Storage validation replays the public WRAJ/WRCS checkpoint contract so a
// corrupt snapshot is never exposed. It does not validate Proofs or replace
// unanimous acceptance by the Required Checkers.
function readCompactState(bytes: Uint8Array): {
  readonly leafCount: number;
  readonly corpusRoot: string;
} {
  const encoded = Buffer.from(bytes);
  if (
    encoded.byteLength < 53 ||
    encoded.byteLength > 2_165 ||
    !exactPrefix(encoded, [0x57, 0x52, 0x43, 0x53, 0x00, 0x01, 0x01]) ||
    encoded.readUInt32BE(7) !== encoded.byteLength - 11 ||
    encoded[11] !== 1
  ) {
    throw new OfficialPublicationIntegrityError("invalid_artifact");
  }

  const leafCount = safeU64(encoded, 12);
  const storedRoot = encoded.subarray(20, 52);
  const frontierCount = encoded[52];
  if (
    frontierCount === undefined ||
    encoded.byteLength !== 53 + frontierCount * 33 ||
    BigInt(leafCount).toString(2).replaceAll("0", "").length !== frontierCount
  ) {
    throw new OfficialPublicationIntegrityError("invalid_artifact");
  }

  const frontier = new Map<number, Buffer>();
  let offset = 53;
  let priorLevel = -1;
  for (let index = 0; index < frontierCount; index += 1) {
    const level = encoded[offset];
    if (
      level === undefined ||
      level <= priorLevel ||
      level >= 64 ||
      (BigInt(leafCount) & (1n << BigInt(level))) === 0n
    ) {
      throw new OfficialPublicationIntegrityError("invalid_artifact");
    }
    frontier.set(level, encoded.subarray(offset + 1, offset + 33));
    priorLevel = level;
    offset += 33;
  }

  const calculatedRoot = foldFrontier(frontier);
  if (!bytesEqual(storedRoot, calculatedRoot)) {
    throw new OfficialPublicationIntegrityError("invalid_artifact");
  }
  return { leafCount, corpusRoot: checkpoint(leafCount, calculatedRoot) };
}

function readJournal(bytes: Uint8Array): {
  readonly leafCount: number;
  readonly corpusRoot: string;
  readonly entries: Uint8Array;
} {
  const encoded = Buffer.from(bytes);
  if (
    encoded.byteLength < 15 ||
    !exactPrefix(encoded, [0x57, 0x52, 0x41, 0x4a, 0x00, 0x01, 0x01])
  ) {
    throw new OfficialPublicationIntegrityError("invalid_artifact");
  }
  const leafCount = safeU64(encoded, 7);
  const frontier = new Map<number, Buffer>();
  let offset = 15;
  for (let ordinal = 0; ordinal < leafCount; ordinal += 1) {
    if (offset + 68 > encoded.byteLength) {
      throw new OfficialPublicationIntegrityError("invalid_artifact");
    }
    const claim = encoded.subarray(offset, offset + 32);
    const proof = encoded.subarray(offset + 32, offset + 64);
    const requestLength = encoded.readUInt32BE(offset + 64);
    offset += 68;
    if (offset + requestLength > encoded.byteLength) {
      throw new OfficialPublicationIntegrityError("invalid_artifact");
    }
    const request = encoded.subarray(offset, offset + requestLength);
    offset += requestLength;
    const requestDigest = sha256(
      ascii("WRELA-CORPUS-REQUEST-V1"),
      Uint8Array.of(0),
      request,
    );
    const admissionRecord = Buffer.concat([
      ascii("WRELA-CORPUS-ADMISSION-V1"),
      Buffer.from([0]),
      claim,
      proof,
      requestDigest,
    ]);
    appendLeaf(
      ordinal,
      frontier,
      sha256(Uint8Array.of(0), admissionRecord),
    );
  }
  if (offset !== encoded.byteLength) {
    throw new OfficialPublicationIntegrityError("invalid_artifact");
  }
  const root = foldFrontier(frontier);
  return {
    leafCount,
    corpusRoot: checkpoint(leafCount, root),
    entries: encoded.subarray(15),
  };
}

function validateCorpusArtifacts(
  journal: Uint8Array,
  compactState: Uint8Array,
): {
  readonly leafCount: number;
  readonly corpusRoot: string;
  readonly journalEntries: Uint8Array;
} {
  const journalCheckpoint = readJournal(journal);
  const stateCheckpoint = readCompactState(compactState);
  if (
    journalCheckpoint.leafCount !== stateCheckpoint.leafCount ||
    journalCheckpoint.corpusRoot !== stateCheckpoint.corpusRoot
  ) {
    throw new OfficialPublicationIntegrityError("corpus_root_mismatch");
  }
  return {
    ...stateCheckpoint,
    journalEntries: journalCheckpoint.entries,
  };
}

function validateJournalExtension(
  prior: Uint8Array,
  next: Uint8Array,
): void {
  const priorJournal = readJournal(prior);
  const nextJournal = readJournal(next);
  if (
    nextJournal.leafCount < priorJournal.leafCount ||
    nextJournal.entries.byteLength < priorJournal.entries.byteLength ||
    !bytesEqual(
      nextJournal.entries.subarray(0, priorJournal.entries.byteLength),
      priorJournal.entries,
    )
  ) {
    throw new OfficialPublicationIntegrityError("journal_not_extended");
  }
}

function normalizeMetadata(
  metadata: OfficialPublicationMetadata,
): OfficialPublicationMetadata {
  return {
    checkerContractId: metadata.checkerContractId,
    foundationRoot: metadata.foundationRoot,
    kernelLock: {
      version: metadata.kernelLock.version,
      manifestDigest: metadata.kernelLock.manifestDigest,
      processProtocolVersion: metadata.kernelLock.processProtocolVersion,
      requiredCheckers: {
        rust: {
          artifactDigest:
            metadata.kernelLock.requiredCheckers.rust.artifactDigest,
        },
        go: {
          artifactDigest: metadata.kernelLock.requiredCheckers.go.artifactDigest,
        },
      },
    },
    semanticRoot: {
      manifestVersion: metadata.semanticRoot.manifestVersion,
      root: metadata.semanticRoot.root,
    },
  };
}

function metadataMatches(
  actual: OfficialPublicationMetadata,
  expected: OfficialPublicationMetadata,
): boolean {
  return bytesEqual(
    jsonBytes(normalizeMetadata(actual)),
    jsonBytes(normalizeMetadata(expected)),
  );
}

function immutableKey(reference: ImmutableArtifactReference): string {
  return `immutable/${reference.identity.slice("sha256:".length)}`;
}

function reference(
  kind: ImmutableArtifactKind,
  bytes: Uint8Array,
): ImmutableArtifactReference {
  return {
    kind,
    identity: identity(bytes),
    byteLength: bytes.byteLength,
  };
}

async function putImmutable(
  store: ConditionalObjectStore,
  kind: ImmutableArtifactKind,
  bytes: Uint8Array,
): Promise<ImmutableArtifactReference> {
  const artifact = reference(kind, bytes);
  try {
    await store.putObject(immutableKey(artifact), bytes, { kind: "absent" });
  } catch (error) {
    if (!(error instanceof ObjectStorePreconditionFailed)) {
      throw error;
    }
    const existing = await store.getObject(immutableKey(artifact));
    if (existing === null || !bytesEqual(existing.bytes, bytes)) {
      throw new Error("immutable artifact identity collision");
    }
  }
  return artifact;
}

async function resolveImmutable(
  store: ConditionalObjectStore,
  artifact: ImmutableArtifactReference,
): Promise<ResolvedImmutableArtifact> {
  const stored = await store.getObject(immutableKey(artifact));
  if (stored === null) {
    throw new OfficialPublicationIntegrityError("invalid_artifact");
  }
  if (
    stored.bytes.byteLength !== artifact.byteLength ||
    identity(stored.bytes) !== artifact.identity
  ) {
    throw new OfficialPublicationIntegrityError("digest_mismatch");
  }
  return { reference: artifact, bytes: stored.bytes };
}

export function createOfficialCorpusRepository(
  store: ConditionalObjectStore,
): OfficialCorpusRepository {
  async function resolveHead(
    head: OfficialHead,
    etag: string,
    expectedMetadata?: OfficialPublicationMetadata,
  ): Promise<OfficialCorpusSnapshot> {
    if (
      expectedMetadata !== undefined &&
      !metadataMatches(head, expectedMetadata)
    ) {
      throw new OfficialPublicationIntegrityError("metadata_mismatch");
    }
    const resolvedManifest = await resolveImmutable(store, head.commitManifest);
    const manifest = parseCommitManifest(resolvedManifest.bytes);
    if (
      head.formatVersion !== 1 ||
      manifest.formatVersion !== 1 ||
      head.generation !== manifest.generation ||
      head.corpusRoot !== manifest.corpusRoot ||
      head.leafCount !== manifest.leafCount ||
      !metadataMatches(head, manifest) ||
      !bytesEqual(jsonBytes(head.artifacts), jsonBytes(manifest.artifacts))
    ) {
      throw new OfficialPublicationIntegrityError("invalid_artifact");
    }

    let priorManifest: CommitManifest | null = null;
    if (head.generation === 0) {
      if (manifest.prior !== null) {
        throw new OfficialPublicationIntegrityError("invalid_artifact");
      }
    } else {
      const prior = manifest.prior;
      if (prior === null || prior.generation !== head.generation - 1) {
        throw new OfficialPublicationIntegrityError("invalid_artifact");
      }
      const resolvedPrior = await resolveImmutable(store, prior.commitManifest);
      priorManifest = parseCommitManifest(resolvedPrior.bytes);
      if (
        priorManifest.generation !== prior.generation ||
        priorManifest.corpusRoot !== prior.corpusRoot ||
        !metadataMatches(priorManifest, manifest)
      ) {
        throw new OfficialPublicationIntegrityError("invalid_artifact");
      }
    }

    const [journal, compactState, rustView, goView, ...canonicalRecords] =
      await Promise.all([
        resolveImmutable(store, manifest.artifacts.journal),
        resolveImmutable(store, manifest.artifacts.compactState),
        resolveImmutable(store, manifest.artifacts.checkerViews.rust),
        resolveImmutable(store, manifest.artifacts.checkerViews.go),
        ...manifest.artifacts.canonicalRecords.map((artifact) =>
          resolveImmutable(store, artifact),
        ),
      ]);
    const corpus = validateCorpusArtifacts(journal.bytes, compactState.bytes);
    if (
      corpus.leafCount !== head.leafCount ||
      corpus.corpusRoot !== head.corpusRoot
    ) {
      throw new OfficialPublicationIntegrityError("corpus_root_mismatch");
    }
    if (
      head.generation === 0 &&
      (head.leafCount !== 0 ||
        head.corpusRoot !== EMPTY_CORPUS_ROOT ||
        canonicalRecords.length !== 0)
    ) {
      throw new OfficialPublicationIntegrityError("invalid_artifact");
    }
    if (priorManifest !== null) {
      const [priorJournal, priorCompactState] = await Promise.all([
        resolveImmutable(store, priorManifest.artifacts.journal),
        resolveImmutable(store, priorManifest.artifacts.compactState),
      ]);
      const priorCorpus = validateCorpusArtifacts(
        priorJournal.bytes,
        priorCompactState.bytes,
      );
      if (
        priorCorpus.leafCount !== priorManifest.leafCount ||
        priorCorpus.corpusRoot !== priorManifest.corpusRoot
      ) {
        throw new OfficialPublicationIntegrityError("corpus_root_mismatch");
      }
      validateJournalExtension(priorJournal.bytes, journal.bytes);
    }

    return {
      etag,
      head,
      manifest,
      artifacts: {
        canonicalRecords,
        journal,
        compactState,
        checkerViews: { rust: rustView, go: goView },
      },
    };
  }

  async function readOfficialSnapshot(
    expectedMetadata?: OfficialPublicationMetadata,
  ): Promise<OfficialCorpusSnapshot> {
    const storedHead = await store.getObject(OFFICIAL_HEAD_KEY);
    if (storedHead === null) {
      throw new OfficialPublicationIntegrityError("not_initialized");
    }

    const head = parseOfficialHead(storedHead.bytes);
    return resolveHead(head, storedHead.etag, expectedMetadata);
  }

  async function initializeGenesis(
    input: GenesisPublicationInput,
  ): Promise<OfficialCorpusSnapshot> {
    const metadata = normalizeMetadata(input);
    const [journal, compactState, rustView, goView] = await Promise.all([
      putImmutable(store, "journal", GENESIS_JOURNAL),
      putImmutable(store, "compact-state", GENESIS_COMPACT_STATE),
      putImmutable(store, "checker-view-rust", input.checkerViews.rust),
      putImmutable(store, "checker-view-go", input.checkerViews.go),
    ]);
    const artifacts: CommitManifest["artifacts"] = {
      canonicalRecords: [],
      journal,
      compactState,
      checkerViews: { rust: rustView, go: goView },
    };
    const manifest: CommitManifest = {
      formatVersion: 1,
      generation: 0,
      prior: null,
      ...metadata,
      corpusRoot: EMPTY_CORPUS_ROOT,
      leafCount: 0,
      artifacts,
    };
    const manifestReference = await putImmutable(
      store,
      "commit-manifest",
      jsonBytes(manifest),
    );
    const head: OfficialHead = {
      formatVersion: 1,
      generation: 0,
      ...metadata,
      corpusRoot: EMPTY_CORPUS_ROOT,
      leafCount: 0,
      commitManifest: manifestReference,
      artifacts,
    };
    const encodedHead = jsonBytes(head);
    const parsedHead = parseOfficialHead(encodedHead);
    const candidate = await resolveHead(parsedHead, "unpublished", metadata);

    try {
      const published = await store.putObject(OFFICIAL_HEAD_KEY, encodedHead, {
        kind: "absent",
      });
      return { ...candidate, etag: published.etag };
    } catch (error) {
      if (!(error instanceof ObjectStorePreconditionFailed)) {
        throw error;
      }
      const existing = await store.getObject(OFFICIAL_HEAD_KEY);
      if (existing === null || !bytesEqual(existing.bytes, encodedHead)) {
        throw new Error("official corpus is already initialized differently");
      }
    }

    return readOfficialSnapshot(metadata);
  }

  async function stageNextPublication(
    prior: OfficialCorpusSnapshot,
    input: NextPublicationInput,
  ): Promise<StagedOfficialPublication> {
    const priorCorpus = validateCorpusArtifacts(
      prior.artifacts.journal.bytes,
      prior.artifacts.compactState.bytes,
    );
    if (
      priorCorpus.leafCount !== prior.head.leafCount ||
      priorCorpus.corpusRoot !== prior.head.corpusRoot
    ) {
      throw new OfficialPublicationIntegrityError("corpus_root_mismatch");
    }
    validateJournalExtension(prior.artifacts.journal.bytes, input.journal);
    const corpus = validateCorpusArtifacts(input.journal, input.compactState);
    const canonicalRecordBytes = input.canonicalRecords ?? [];
    const [journal, compactState, rustView, goView, ...canonicalRecords] =
      await Promise.all([
        putImmutable(store, "journal", input.journal),
        putImmutable(store, "compact-state", input.compactState),
        putImmutable(store, "checker-view-rust", input.checkerViews.rust),
        putImmutable(store, "checker-view-go", input.checkerViews.go),
        ...canonicalRecordBytes.map((bytes) =>
          putImmutable(store, "canonical-record", bytes),
        ),
      ]);
    const artifacts: CommitManifest["artifacts"] = {
      canonicalRecords,
      journal,
      compactState,
      checkerViews: { rust: rustView, go: goView },
    };
    const metadata = normalizeMetadata(prior.head);
    const manifest: CommitManifest = {
      formatVersion: 1,
      generation: prior.head.generation + 1,
      prior: {
        generation: prior.head.generation,
        corpusRoot: prior.head.corpusRoot,
        commitManifest: prior.head.commitManifest,
      },
      ...metadata,
      corpusRoot: corpus.corpusRoot,
      leafCount: corpus.leafCount,
      artifacts,
    };
    const commitManifest = await putImmutable(
      store,
      "commit-manifest",
      jsonBytes(manifest),
    );
    const head: OfficialHead = {
      formatVersion: 1,
      generation: manifest.generation,
      ...metadata,
      corpusRoot: manifest.corpusRoot,
      leafCount: manifest.leafCount,
      commitManifest,
      artifacts,
    };
    return { head, manifest };
  }

  async function publishStaged(
    staged: StagedOfficialPublication,
    expectedPrior: OfficialCorpusSnapshot,
  ): Promise<OfficialCorpusSnapshot> {
    const descriptorManifest = parseCommitManifest(jsonBytes(staged.manifest));
    const parsedHead = parseOfficialHead(jsonBytes(staged.head));
    const candidate = await resolveHead(
      parsedHead,
      expectedPrior.etag,
      expectedPrior.head,
    );
    if (
      !bytesEqual(
        jsonBytes(candidate.manifest),
        jsonBytes(descriptorManifest),
      )
    ) {
      throw new OfficialPublicationIntegrityError("invalid_manifest");
    }
    const prior = candidate.manifest.prior;
    if (
      prior === null ||
      prior.generation !== expectedPrior.head.generation ||
      prior.corpusRoot !== expectedPrior.head.corpusRoot ||
      !bytesEqual(
        jsonBytes(prior.commitManifest),
        jsonBytes(expectedPrior.head.commitManifest),
      )
    ) {
      throw new OfficialPublicationIntegrityError("invalid_artifact");
    }
    try {
      const published = await store.putObject(
        OFFICIAL_HEAD_KEY,
        jsonBytes(parsedHead),
        {
          kind: "etag",
          etag: expectedPrior.etag,
        },
      );
      return { ...candidate, etag: published.etag };
    } catch (error) {
      if (error instanceof ObjectStorePreconditionFailed) {
        throw new OfficialHeadConflictError();
      }
      throw error;
    }
  }

  return {
    initializeGenesis,
    readOfficialSnapshot,
    stageNextPublication,
    publishStaged,
  };
}
