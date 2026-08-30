import { createHash } from "node:crypto";

import type { CatalogScope } from "./catalog.ts";
import type { CorpusRecordKind } from "./corpus-record.ts";

export type SearchTargetKind = Exclude<
  CorpusRecordKind,
  "certification_manifest"
>;

export interface SearchTarget {
  readonly kind: SearchTargetKind;
  readonly identity: string;
}

export interface SearchFormalRecord extends SearchTarget {}

export interface SearchCatalogBinding {
  readonly scope: CatalogScope;
  readonly key: string;
  readonly displayLabel?: string;
  readonly target: SearchTarget;
}

export interface SearchOverlaySourceSnapshot {
  readonly corpusRoot: string;
  readonly catalogRevision: number;
  readonly formalRecords: readonly SearchFormalRecord[];
  readonly catalogBindings: readonly SearchCatalogBinding[];
}

/**
 * Durable inputs to the disposable Search Overlay. Exact source reads remain
 * available independently of any index head or generation.
 */
export interface SearchOverlaySource {
  readonly readSnapshot: () =>
    | SearchOverlaySourceSnapshot
    | Promise<SearchOverlaySourceSnapshot>;
  readonly inspectExact: (
    target: SearchTarget,
  ) => SearchFormalRecord | null | Promise<SearchFormalRecord | null>;
  readonly resolveExactName: (
    scope: CatalogScope,
    key: string,
  ) => SearchCatalogBinding | null | Promise<SearchCatalogBinding | null>;
}

export interface SearchBindingResult {
  readonly scope: CatalogScope;
  readonly key: string;
  readonly displayLabel?: string;
}

export interface SearchResult {
  readonly target: SearchTarget;
  readonly bindings: readonly SearchBindingResult[];
}

export interface SearchIndexDocument extends SearchResult {
  readonly exactTerms: readonly string[];
  readonly tokens: readonly string[];
  readonly sortKey: string;
}

export interface SearchIndexContent {
  readonly format: "wrela-search-overlay-index-v1";
  readonly source: {
    readonly corpusRoot: string;
    readonly catalogRevision: number;
  };
  readonly searchOverlaySchema: string;
  readonly buildConfiguration: SearchOverlayBuildConfiguration;
  readonly documents: readonly SearchIndexDocument[];
}

export interface SearchIndexGeneration {
  readonly indexGeneration: string;
  readonly contentDigest: string;
  readonly contentBytes: Uint8Array;
  readonly content: SearchIndexContent;
}

export interface SearchHeadSnapshot {
  readonly etag: string;
  readonly indexGeneration: string | null;
}

export interface SearchOverlayStore {
  readonly readHead: () => SearchHeadSnapshot | Promise<SearchHeadSnapshot>;
  readonly readGeneration: (
    indexGeneration: string,
  ) => SearchIndexGeneration | null | Promise<SearchIndexGeneration | null>;
  readonly putGeneration: (
    generation: SearchIndexGeneration,
  ) => void | Promise<void>;
  readonly compareAndSwapHead: (
    expectedEtag: string,
    indexGeneration: string | null,
  ) => boolean | Promise<boolean>;
}

export interface CorpusSearchInput {
  readonly mode: "exact" | "prefix" | "token";
  readonly query: string;
  readonly limit: number;
  readonly cursor?: string;
}

export interface CorpusSearchResult {
  readonly source: {
    readonly corpusRoot: string;
    readonly catalogRevision: number;
    readonly searchOverlaySchema: string;
    readonly indexGeneration: string;
  };
  readonly query: {
    readonly mode: CorpusSearchInput["mode"];
    readonly text: string;
  };
  readonly page: {
    readonly limit: number;
    readonly totalResults: number;
    readonly returnedResults: number;
    readonly nextCursor: string | null;
  };
  readonly results: readonly SearchResult[];
}

export interface SearchOverlayBuildConfiguration {
  readonly maxDocuments: number;
  readonly maxCatalogBindings: number;
  readonly maxBindingsPerDocument: number;
  readonly maxIdentityBytes: number;
  readonly maxProjectIdentityBytes: number;
  readonly maxCatalogKeyBytes: number;
  readonly maxDisplayLabelBytes: number;
  readonly maxSourceBytesPerDocument: number;
  readonly maxSourceBytesPerGeneration: number;
  readonly maxTokensPerDocument: number;
  readonly maxTokenBytes: number;
  readonly maxQueryBytes: number;
  readonly maxCursorBytes: number;
  readonly maxPageSize: number;
}

export const SEARCH_OVERLAY_BUILD_CONFIGURATION: SearchOverlayBuildConfiguration =
  Object.freeze({
    maxDocuments: 1_000,
    maxCatalogBindings: 32_000,
    maxBindingsPerDocument: 32,
    maxIdentityBytes: 256,
    maxProjectIdentityBytes: 256,
    maxCatalogKeyBytes: 512,
    maxDisplayLabelBytes: 512,
    maxSourceBytesPerDocument: 16_384,
    maxSourceBytesPerGeneration: 4_194_304,
    maxTokensPerDocument: 128,
    maxTokenBytes: 64,
    maxQueryBytes: 256,
    maxCursorBytes: 1_024,
    maxPageSize: 50,
  });

export const SEARCH_OVERLAY_HEAD_UPDATE_ATTEMPTS = 3;

export interface CorpusIndexStatusResult {
  readonly availability: "available" | "unavailable";
  readonly currentSource: {
    readonly corpusRoot: string;
    readonly catalogRevision: number;
    readonly searchOverlaySchema: string;
  };
  readonly activeIndex: {
    readonly indexGeneration: string;
    readonly contentDigest: string;
    readonly sourceCorpusRoot: string;
    readonly catalogRevision: number;
    readonly searchOverlaySchema: string;
    readonly buildConfiguration: SearchOverlayBuildConfiguration;
    readonly documentCount: number;
  } | null;
}

export interface CorpusDeleteIndexResult {
  readonly deletedIndexGeneration: string | null;
  readonly index: CorpusIndexStatusResult;
}

export interface CorpusRebuildIndexResult {
  readonly rebuiltIndexGeneration: string;
  readonly contentDigest: string;
  readonly contentByteLength: number;
  readonly index: CorpusIndexStatusResult;
}

export class SearchHeadConflictError extends Error {
  constructor(action: "delete" | "rebuild") {
    super(
      `The Search Overlay head kept changing within the bounded ${action} retry limit.`,
    );
    this.name = "SearchHeadConflictError";
  }
}

export class SearchOverlayBuildError extends Error {
  readonly code = "search_source_out_of_bounds";
  readonly path: readonly (string | number)[];
  readonly expected: string;
  readonly actual: number;

  constructor(
    path: readonly (string | number)[],
    expected: string,
    actual: number,
    explanation: string,
  ) {
    super(explanation);
    this.name = "SearchOverlayBuildError";
    this.path = path;
    this.expected = expected;
    this.actual = actual;
  }
}

export type CorpusDeleteIndexExecution =
  | {
      readonly kind: "success";
      readonly result: CorpusDeleteIndexResult;
    }
  | {
      readonly kind: "diagnostic";
      readonly code: "search_head_conflict";
      readonly explanation: string;
    };

export type CorpusSearchExecution =
  | {
      readonly kind: "success";
      readonly result: CorpusSearchResult;
    }
  | {
      readonly kind: "diagnostic";
      readonly code:
        | "index_unavailable"
        | "invalid_search_cursor"
        | "invalid_search_query"
        | "search_query_too_large"
        | "search_cursor_too_large"
        | "search_page_size_out_of_bounds";
      readonly path: readonly (string | number)[];
      readonly expected?: string;
      readonly actual?: unknown;
      readonly explanation: string;
    };

interface SearchCursor {
  readonly version: 1;
  readonly indexGeneration: string;
  readonly mode: CorpusSearchInput["mode"];
  readonly queryDigest: string;
  readonly offset: number;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  return (
    left.byteLength === right.byteLength &&
    left.every((byte, index) => byte === right[index])
  );
}

function sha256Digest(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function canonicalSearchQueryDigest(query: string): string {
  return sha256Digest(new TextEncoder().encode(JSON.stringify(query)));
}

function targetKey(target: SearchTarget): string {
  return `${target.kind}:${target.identity}`;
}

function scopeKey(scope: CatalogScope): string {
  return scope.kind === "public" ? "public" : `project:${scope.project}`;
}

function catalogBindingKey(binding: SearchCatalogBinding): string {
  return `${scopeKey(binding.scope)}\0${binding.key}`;
}

function boundedSourceStringBytes(
  value: string,
  path: readonly (string | number)[],
  maximum: number,
  field: string,
): number {
  const actual = Buffer.byteLength(value, "utf8");
  if (actual > maximum) {
    throw new SearchOverlayBuildError(
      path,
      `at most ${maximum} UTF-8 bytes`,
      actual,
      `One Search Overlay source ${field} exceeds the deterministic pre-normalization byte bound.`,
    );
  }
  return actual;
}

function validateSourceStringBounds(
  snapshot: SearchOverlaySourceSnapshot,
): void {
  const documentBytesByTarget = new Map<string, number>();
  const formalIndexByTarget = new Map<string, number>();
  let generationBytes = 0;

  snapshot.formalRecords.forEach((target, index) => {
    const identityBytes = boundedSourceStringBytes(
      target.identity,
      ["formalRecords", index, "identity"],
      SEARCH_OVERLAY_BUILD_CONFIGURATION.maxIdentityBytes,
      "identity",
    );
    const key = targetKey(target);
    formalIndexByTarget.set(key, index);
    documentBytesByTarget.set(
      key,
      (documentBytesByTarget.get(key) ?? 0) + identityBytes,
    );
    generationBytes += identityBytes;
  });

  snapshot.catalogBindings.forEach((binding, index) => {
    const targetIdentityBytes = boundedSourceStringBytes(
      binding.target.identity,
      ["catalogBindings", index, "target", "identity"],
      SEARCH_OVERLAY_BUILD_CONFIGURATION.maxIdentityBytes,
      "identity",
    );
    const keyBytes = boundedSourceStringBytes(
      binding.key,
      ["catalogBindings", index, "key"],
      SEARCH_OVERLAY_BUILD_CONFIGURATION.maxCatalogKeyBytes,
      "catalog key",
    );
    const projectIdentityBytes =
      binding.scope.kind === "project"
        ? boundedSourceStringBytes(
            binding.scope.project,
            ["catalogBindings", index, "scope", "project"],
            SEARCH_OVERLAY_BUILD_CONFIGURATION.maxProjectIdentityBytes,
            "project identity",
          )
        : 0;
    const displayLabelBytes =
      binding.displayLabel === undefined
        ? 0
        : boundedSourceStringBytes(
            binding.displayLabel,
            ["catalogBindings", index, "displayLabel"],
            SEARCH_OVERLAY_BUILD_CONFIGURATION.maxDisplayLabelBytes,
            "display label",
          );
    const key = targetKey(binding.target);
    const documentBytes =
      (documentBytesByTarget.get(key) ?? targetIdentityBytes) +
      projectIdentityBytes +
      keyBytes +
      displayLabelBytes;
    if (
      documentBytes >
      SEARCH_OVERLAY_BUILD_CONFIGURATION.maxSourceBytesPerDocument
    ) {
      throw new SearchOverlayBuildError(
        formalIndexByTarget.has(key)
          ? ["formalRecords", formalIndexByTarget.get(key) ?? index]
          : ["catalogBindings", index, "target"],
        `at most ${SEARCH_OVERLAY_BUILD_CONFIGURATION.maxSourceBytesPerDocument} UTF-8 source bytes per document`,
        documentBytes,
        "One Search Overlay document exceeds the deterministic pre-normalization source-byte bound.",
      );
    }
    documentBytesByTarget.set(key, documentBytes);
    generationBytes +=
      targetIdentityBytes +
      projectIdentityBytes +
      keyBytes +
      displayLabelBytes;
    if (
      generationBytes >
      SEARCH_OVERLAY_BUILD_CONFIGURATION.maxSourceBytesPerGeneration
    ) {
      throw new SearchOverlayBuildError(
        ["source"],
        `at most ${SEARCH_OVERLAY_BUILD_CONFIGURATION.maxSourceBytesPerGeneration} UTF-8 source bytes per generation`,
        generationBytes,
        "The Search Overlay source exceeds the deterministic pre-normalization generation-byte bound.",
      );
    }
  });
}

function normalizeSearchText(
  value: string,
  searchOverlaySchema: string,
): string {
  if (searchOverlaySchema !== "1") {
    throw new Error(
      `Search Overlay schema ${searchOverlaySchema} has no text normalizer`,
    );
  }
  return value.replace(/[A-Z]/g, (character) =>
    String.fromCharCode(character.charCodeAt(0) + 32),
  );
}

function tokenize(
  value: string,
  searchOverlaySchema: string,
): readonly string[] {
  return (
    normalizeSearchText(value, searchOverlaySchema).match(/[a-z0-9]+/g) ?? []
  );
}

function encodeCursor(cursor: SearchCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function decodeCursor(value: string): SearchCursor | null {
  try {
    const decoded: unknown = JSON.parse(
      Buffer.from(value, "base64url").toString("utf8"),
    );
    if (
      typeof decoded !== "object" ||
      decoded === null ||
      Array.isArray(decoded) ||
      !("version" in decoded) ||
      decoded.version !== 1 ||
      !("indexGeneration" in decoded) ||
      typeof decoded.indexGeneration !== "string" ||
      !("mode" in decoded) ||
      (decoded.mode !== "exact" &&
        decoded.mode !== "prefix" &&
        decoded.mode !== "token") ||
      !("queryDigest" in decoded) ||
      typeof decoded.queryDigest !== "string" ||
      !/^sha256:[0-9a-f]{64}$/.test(decoded.queryDigest) ||
      !("offset" in decoded) ||
      typeof decoded.offset !== "number" ||
      !Number.isSafeInteger(decoded.offset) ||
      decoded.offset < 0 ||
      Object.keys(decoded).length !== 5
    ) {
      return null;
    }
    const cursor: SearchCursor = {
      version: 1,
      indexGeneration: decoded.indexGeneration,
      mode: decoded.mode,
      queryDigest: decoded.queryDigest,
      offset: decoded.offset,
    };
    return encodeCursor(cursor) === value ? cursor : null;
  } catch {
    return null;
  }
}

function bindingResult(binding: SearchCatalogBinding): SearchBindingResult {
  const scope =
    binding.scope.kind === "public"
      ? { kind: "public" as const }
      : { kind: "project" as const, project: binding.scope.project };
  return binding.displayLabel === undefined
    ? { scope, key: binding.key }
    : {
        scope,
        key: binding.key,
        displayLabel: binding.displayLabel,
      };
}

export function buildSearchIndexGeneration(
  snapshot: SearchOverlaySourceSnapshot,
  searchOverlaySchema: string,
): SearchIndexGeneration {
  if (
    snapshot.formalRecords.length >
    SEARCH_OVERLAY_BUILD_CONFIGURATION.maxDocuments
  ) {
    throw new SearchOverlayBuildError(
      ["formalRecords"],
      `at most ${SEARCH_OVERLAY_BUILD_CONFIGURATION.maxDocuments} records`,
      snapshot.formalRecords.length,
      "The Search Overlay source exceeds the deterministic document bound.",
    );
  }
  if (
    snapshot.catalogBindings.length >
    SEARCH_OVERLAY_BUILD_CONFIGURATION.maxCatalogBindings
  ) {
    throw new SearchOverlayBuildError(
      ["catalogBindings"],
      `at most ${SEARCH_OVERLAY_BUILD_CONFIGURATION.maxCatalogBindings} bindings`,
      snapshot.catalogBindings.length,
      "The Search Overlay source exceeds the deterministic catalog bound.",
    );
  }
  validateSourceStringBounds(snapshot);

  const bindingsByTarget = new Map<string, SearchCatalogBinding[]>();

  for (const binding of snapshot.catalogBindings) {
    const key = targetKey(binding.target);
    const bindings = bindingsByTarget.get(key) ?? [];
    bindings.push(binding);
    bindingsByTarget.set(key, bindings);
  }

  const documents = snapshot.formalRecords.map((target) => {
    const bindings = [...(bindingsByTarget.get(targetKey(target)) ?? [])].sort(
      (left, right) =>
        compareText(catalogBindingKey(left), catalogBindingKey(right)),
    );
    if (
      bindings.length >
      SEARCH_OVERLAY_BUILD_CONFIGURATION.maxBindingsPerDocument
    ) {
      throw new SearchOverlayBuildError(
        ["catalogBindings"],
        `at most ${SEARCH_OVERLAY_BUILD_CONFIGURATION.maxBindingsPerDocument}` +
          " bindings per formal record",
        bindings.length,
        "One Search Overlay document exceeds the deterministic binding bound.",
      );
    }
    const normalizedBindings = bindings.map(bindingResult);
    const exactTerms = [
      normalizeSearchText(target.identity, searchOverlaySchema),
      ...bindings.flatMap((binding) => [
        normalizeSearchText(binding.key, searchOverlaySchema),
        ...(binding.displayLabel === undefined
          ? []
          : [
              normalizeSearchText(
                binding.displayLabel,
                searchOverlaySchema,
              ),
            ]),
      ]),
    ].sort(compareText);
    const tokens = [
      ...new Set(
        [target.kind, target.identity, ...exactTerms].flatMap((value) =>
          tokenize(value, searchOverlaySchema),
        ),
      ),
    ].sort(compareText);
    if (
      tokens.length > SEARCH_OVERLAY_BUILD_CONFIGURATION.maxTokensPerDocument
    ) {
      throw new SearchOverlayBuildError(
        ["formalRecords", target.identity, "tokens"],
        `at most ${SEARCH_OVERLAY_BUILD_CONFIGURATION.maxTokensPerDocument} tokens per document`,
        tokens.length,
        "One Search Overlay document exceeds the deterministic token-count bound.",
      );
    }
    for (const token of tokens) {
      const tokenBytes = new TextEncoder().encode(token).byteLength;
      if (tokenBytes > SEARCH_OVERLAY_BUILD_CONFIGURATION.maxTokenBytes) {
        throw new SearchOverlayBuildError(
          ["formalRecords", target.identity, "tokens"],
          `tokens of at most ${SEARCH_OVERLAY_BUILD_CONFIGURATION.maxTokenBytes} UTF-8 bytes`,
          tokenBytes,
          "One Search Overlay token exceeds the deterministic byte bound.",
        );
      }
    }

    return {
      target: {
        kind: target.kind,
        identity: target.identity,
      },
      bindings: normalizedBindings,
      exactTerms,
      tokens,
      sortKey:
        bindings[0] === undefined
          ? `${target.kind}:${target.identity}`
          : catalogBindingKey(bindings[0]),
    } satisfies SearchIndexDocument;
  });
  documents.sort(
    (left, right) =>
      compareText(left.sortKey, right.sortKey) ||
      compareText(left.target.kind, right.target.kind) ||
      compareText(left.target.identity, right.target.identity),
  );

  const content: SearchIndexContent = {
    format: "wrela-search-overlay-index-v1",
    source: {
      corpusRoot: snapshot.corpusRoot,
      catalogRevision: snapshot.catalogRevision,
    },
    searchOverlaySchema,
    buildConfiguration: SEARCH_OVERLAY_BUILD_CONFIGURATION,
    documents,
  };
  const contentBytes = new TextEncoder().encode(JSON.stringify(content));
  const contentDigest = sha256Digest(contentBytes);

  return {
    indexGeneration: contentDigest,
    contentDigest,
    contentBytes,
    content,
  };
}

function cloneGeneration(
  generation: SearchIndexGeneration,
): SearchIndexGeneration {
  return {
    ...generation,
    contentBytes: generation.contentBytes.slice(),
    content: structuredClone(generation.content),
  };
}

export class InMemorySearchOverlayStore implements SearchOverlayStore {
  readonly #generations = new Map<string, SearchIndexGeneration>();
  #headRevision = 0;
  #indexGeneration: string | null = null;

  readHead(): SearchHeadSnapshot {
    return {
      etag: `search-head-${this.#headRevision}`,
      indexGeneration: this.#indexGeneration,
    };
  }

  readGeneration(indexGeneration: string): SearchIndexGeneration | null {
    const generation = this.#generations.get(indexGeneration);
    return generation === undefined ? null : cloneGeneration(generation);
  }

  putGeneration(generation: SearchIndexGeneration): void {
    if (
      generation.contentDigest !== sha256Digest(generation.contentBytes) ||
      generation.indexGeneration !== generation.contentDigest ||
      !bytesEqual(
        generation.contentBytes,
        new TextEncoder().encode(JSON.stringify(generation.content)),
      )
    ) {
      throw new Error(
        "Search Overlay content bytes do not match their content digest",
      );
    }
    const existing = this.#generations.get(generation.indexGeneration);
    if (
      existing !== undefined &&
      !bytesEqual(existing.contentBytes, generation.contentBytes)
    ) {
      throw new Error("an immutable Search Overlay generation changed bytes");
    }

    if (existing === undefined) {
      this.#generations.set(
        generation.indexGeneration,
        cloneGeneration(generation),
      );
    }
  }

  compareAndSwapHead(
    expectedEtag: string,
    indexGeneration: string | null,
  ): boolean {
    if (expectedEtag !== `search-head-${this.#headRevision}`) {
      return false;
    }
    if (
      indexGeneration !== null &&
      !this.#generations.has(indexGeneration)
    ) {
      throw new Error("the Search Overlay head must point to immutable content");
    }

    this.#indexGeneration = indexGeneration;
    this.#headRevision += 1;
    return true;
  }
}

export class SearchOverlay {
  readonly source: SearchOverlaySource;
  readonly store: SearchOverlayStore;
  readonly schema: string;

  constructor(
    source: SearchOverlaySource,
    store: SearchOverlayStore,
    schema: string,
  ) {
    this.source = source;
    this.store = store;
    this.schema = schema;
  }

  async rebuild(): Promise<SearchIndexGeneration> {
    for (
      let attempt = 0;
      attempt < SEARCH_OVERLAY_HEAD_UPDATE_ATTEMPTS;
      attempt += 1
    ) {
      const head = await this.store.readHead();
      const source = await this.source.readSnapshot();
      const generation = buildSearchIndexGeneration(source, this.schema);
      await this.store.putGeneration(generation);
      if (
        await this.store.compareAndSwapHead(
          head.etag,
          generation.indexGeneration,
        )
      ) {
        return generation;
      }
    }
    throw new SearchHeadConflictError("rebuild");
  }

  async status(): Promise<CorpusIndexStatusResult> {
    const [source, head] = await Promise.all([
      this.source.readSnapshot(),
      this.store.readHead(),
    ]);
    const currentSource = {
      corpusRoot: source.corpusRoot,
      catalogRevision: source.catalogRevision,
      searchOverlaySchema: this.schema,
    };
    if (head.indexGeneration === null) {
      return {
        availability: "unavailable",
        currentSource,
        activeIndex: null,
      };
    }

    const generation = await this.store.readGeneration(head.indexGeneration);
    if (generation === null) {
      throw new Error("the Search Overlay head references missing content");
    }
    return {
      availability: "available",
      currentSource,
      activeIndex: {
        indexGeneration: generation.indexGeneration,
        contentDigest: generation.contentDigest,
        sourceCorpusRoot: generation.content.source.corpusRoot,
        catalogRevision: generation.content.source.catalogRevision,
        searchOverlaySchema: generation.content.searchOverlaySchema,
        buildConfiguration: generation.content.buildConfiguration,
        documentCount: generation.content.documents.length,
      },
    };
  }

  async delete(): Promise<CorpusDeleteIndexExecution> {
    for (
      let attempt = 0;
      attempt < SEARCH_OVERLAY_HEAD_UPDATE_ATTEMPTS;
      attempt += 1
    ) {
      const head = await this.store.readHead();
      if (head.indexGeneration === null) {
        return {
          kind: "success",
          result: {
            deletedIndexGeneration: null,
            index: await this.status(),
          },
        };
      }
      if (await this.store.compareAndSwapHead(head.etag, null)) {
        return {
          kind: "success",
          result: {
            deletedIndexGeneration: head.indexGeneration,
            index: await this.status(),
          },
        };
      }
    }

    return {
      kind: "diagnostic",
      code: "search_head_conflict",
      explanation:
        "The Search Overlay head kept changing within the bounded delete retry limit.",
    };
  }

  async search(input: CorpusSearchInput): Promise<CorpusSearchExecution> {
    const queryBytes = new TextEncoder().encode(input.query).byteLength;
    const hasSearchableQuery =
      input.mode === "token"
        ? tokenize(input.query, this.schema).length > 0
        : input.query.trim().length > 0;
    if (!hasSearchableQuery) {
      const tokenMode = input.mode === "token";
      return {
        kind: "diagnostic",
        code: "invalid_search_query",
        path: ["input", "query"],
        expected: tokenMode
          ? "a query containing at least one ASCII letter or digit"
          : "a non-empty query",
        actual: input.query,
        explanation: tokenMode
          ? "The search query contains no searchable ASCII token."
          : "The search query is empty.",
      };
    }
    if (queryBytes > SEARCH_OVERLAY_BUILD_CONFIGURATION.maxQueryBytes) {
      return {
        kind: "diagnostic",
        code: "search_query_too_large",
        path: ["input", "query"],
        expected: `at most ${SEARCH_OVERLAY_BUILD_CONFIGURATION.maxQueryBytes} UTF-8 bytes`,
        actual: queryBytes,
        explanation: "The search query exceeds the published request bound.",
      };
    }
    if (
      !Number.isSafeInteger(input.limit) ||
      input.limit < 1 ||
      input.limit > SEARCH_OVERLAY_BUILD_CONFIGURATION.maxPageSize
    ) {
      return {
        kind: "diagnostic",
        code: "search_page_size_out_of_bounds",
        path: ["input", "limit"],
        expected: `an integer from 1 through ${SEARCH_OVERLAY_BUILD_CONFIGURATION.maxPageSize}`,
        actual: input.limit,
        explanation: "The requested search page size is outside its bound.",
      };
    }
    if (
      input.cursor !== undefined &&
      new TextEncoder().encode(input.cursor).byteLength >
        SEARCH_OVERLAY_BUILD_CONFIGURATION.maxCursorBytes
    ) {
      return {
        kind: "diagnostic",
        code: "search_cursor_too_large",
        path: ["input", "cursor"],
        expected: `at most ${SEARCH_OVERLAY_BUILD_CONFIGURATION.maxCursorBytes} UTF-8 bytes`,
        actual: new TextEncoder().encode(input.cursor).byteLength,
        explanation: "The search cursor exceeds the published request bound.",
      };
    }

    const head = await this.store.readHead();
    if (head.indexGeneration === null) {
      return {
        kind: "diagnostic",
        code: "index_unavailable",
        path: [],
        explanation: "No complete Search Overlay index is available.",
      };
    }

    const generation = await this.store.readGeneration(head.indexGeneration);
    if (generation === null) {
      throw new Error("the Search Overlay head references missing content");
    }

    const query = normalizeSearchText(
      input.query,
      generation.content.searchOverlaySchema,
    );
    const queryDigest = canonicalSearchQueryDigest(query);
    const cursor =
      input.cursor === undefined ? null : decodeCursor(input.cursor);
    if (
      input.cursor !== undefined &&
      (cursor === null ||
        cursor.indexGeneration !== generation.indexGeneration ||
        cursor.mode !== input.mode ||
        cursor.queryDigest !== queryDigest)
    ) {
      return {
        kind: "diagnostic",
        code: "invalid_search_cursor",
        path: ["input", "cursor"],
        explanation:
          "The search cursor is malformed or belongs to another index or query.",
      };
    }
    const offset = cursor?.offset ?? 0;
    const queryTokens = tokenize(
      query,
      generation.content.searchOverlaySchema,
    );
    const matching = generation.content.documents.filter((document) => {
      if (input.mode === "exact") {
        return document.exactTerms.includes(query);
      }
      if (input.mode === "prefix") {
        return document.exactTerms.some((term) => term.startsWith(query));
      }
      return queryTokens.every((token) => document.tokens.includes(token));
    });
    if (cursor !== null && offset >= matching.length) {
      return {
        kind: "diagnostic",
        code: "invalid_search_cursor",
        path: ["input", "cursor"],
        explanation:
          "The search cursor points outside the deterministic result set.",
      };
    }
    const results = matching
      .slice(offset, offset + input.limit)
      .map((document) => ({
        target: document.target,
        bindings: document.bindings,
      }));
    const nextOffset = offset + results.length;
    const nextCursor =
      nextOffset < matching.length
        ? encodeCursor({
            version: 1,
            indexGeneration: generation.indexGeneration,
            mode: input.mode,
            queryDigest,
            offset: nextOffset,
          })
        : null;

    return {
      kind: "success",
      result: {
        source: {
          corpusRoot: generation.content.source.corpusRoot,
          catalogRevision: generation.content.source.catalogRevision,
          searchOverlaySchema: generation.content.searchOverlaySchema,
          indexGeneration: generation.indexGeneration,
        },
        query: {
          mode: input.mode,
          text: input.query,
        },
        page: {
          limit: input.limit,
          totalResults: matching.length,
          returnedResults: results.length,
          nextCursor,
        },
        results,
      },
    };
  }
}
