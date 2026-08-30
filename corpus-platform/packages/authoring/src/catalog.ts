import { isJsonRecord } from "../../protocol/src/index.ts";

export const CATALOG_TARGET_KINDS = [
  "formal_object",
  "claim",
  "proof",
] as const;

export const CATALOG_DIAGNOSTIC_CODES = [
  "invalid_catalog_binding",
  "invalid_catalog_name",
  "official_snapshot_mismatch",
  "catalog_target_not_found",
  "catalog_name_not_found",
  "catalog_conflict",
] as const;

export type CatalogTargetKind = (typeof CATALOG_TARGET_KINDS)[number];
export type CatalogDiagnosticCode =
  (typeof CATALOG_DIAGNOSTIC_CODES)[number];

export type CatalogScope =
  | { readonly kind: "public" }
  | { readonly kind: "project"; readonly project: string };

export interface CatalogActor {
  readonly subject: string | null;
}

export interface NameBinding {
  readonly scope: CatalogScope;
  readonly key: string;
  readonly displayLabel?: string;
  readonly targetKind: CatalogTargetKind;
  readonly targetIdentity: string;
  readonly revision: number;
  readonly catalogRevision: number;
  readonly actor: CatalogActor;
}

export interface RequestedNameBinding {
  readonly scope: CatalogScope;
  readonly key: string;
  readonly displayLabel?: string;
  readonly targetKind: CatalogTargetKind;
  readonly targetIdentity: string;
  readonly actor: CatalogActor;
}

export interface CatalogSnapshot {
  readonly revision: number;
  readonly bindings: readonly NameBinding[];
}

export type CatalogBindResult =
  | {
      readonly kind: "written";
      readonly disposition: "created" | "updated";
      readonly binding: NameBinding;
    }
  | {
      readonly kind: "unchanged";
      readonly binding: NameBinding;
    }
  | {
      readonly kind: "conflict";
      readonly current: NameBinding | null;
    };

export interface CatalogStore {
  readonly bind: (
    expectedRevision: number | null,
    requested: RequestedNameBinding,
  ) => CatalogBindResult;
  readonly resolve: (
    scope: CatalogScope,
    key: string,
    revision?: number,
  ) => NameBinding | null;
  readonly readSnapshot: () => CatalogSnapshot;
}

export interface OfficialSnapshotReader {
  readonly contains: (
    corpusRoot: string,
    targetKind: CatalogTargetKind,
    targetIdentity: string,
  ) => boolean;
}

export interface CorpusOperationDependencies {
  readonly catalog: CatalogStore;
  readonly officialSnapshot: OfficialSnapshotReader;
}

const CATALOG_KEY =
  /^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*$/;
const EXACT_FORMAL_IDENTITY = /^[0-9a-f]{64}$/;

export function isCatalogScope(value: unknown): value is CatalogScope {
  return (
    isJsonRecord(value) &&
    ((value.kind === "public" && Object.keys(value).length === 1) ||
      (value.kind === "project" &&
        typeof value.project === "string" &&
        Object.keys(value).length === 2))
  );
}

export function isCatalogKey(value: unknown): value is string {
  return typeof value === "string" && CATALOG_KEY.test(value);
}

export function isExactFormalIdentity(value: unknown): value is string {
  return typeof value === "string" && EXACT_FORMAL_IDENTITY.test(value);
}

function scopeIdentity(scope: CatalogScope): string {
  return scope.kind === "public" ? "public" : `project:${scope.project}`;
}

function bindingIdentity(scope: CatalogScope, key: string): string {
  return `${scopeIdentity(scope)}\0${key}`;
}

function sameRequestedBinding(
  current: NameBinding,
  requested: RequestedNameBinding,
): boolean {
  return (
    current.displayLabel === requested.displayLabel &&
    current.targetKind === requested.targetKind &&
    current.targetIdentity === requested.targetIdentity
  );
}

function immutableScope(scope: CatalogScope): CatalogScope {
  return scope.kind === "public"
    ? Object.freeze({ kind: "public" })
    : Object.freeze({ kind: "project", project: scope.project });
}

function immutableActor(actor: CatalogActor): CatalogActor {
  return Object.freeze({ subject: actor.subject });
}

interface FixtureCatalogHead {
  readonly revision: number;
  readonly histories: ReadonlyMap<string, readonly NameBinding[]>;
}

function currentBinding(
  head: FixtureCatalogHead,
  identity: string,
): NameBinding | null {
  return head.histories.get(identity)?.at(-1) ?? null;
}

export function createFixtureCatalogStore(): CatalogStore {
  let head: FixtureCatalogHead = Object.freeze({
    revision: 0,
    histories: new Map(),
  });

  return {
    bind(expectedRevision, requested) {
      const identity = bindingIdentity(requested.scope, requested.key);
      const observedHead = head;
      const history = observedHead.histories.get(identity) ?? [];
      const current = history.at(-1) ?? null;

      if (current !== null && sameRequestedBinding(current, requested)) {
        return { kind: "unchanged", binding: current };
      }

      if ((current?.revision ?? null) !== expectedRevision) {
        return { kind: "conflict", current };
      }

      const nextCatalogRevision = observedHead.revision + 1;
      const binding = Object.freeze({
        scope: immutableScope(requested.scope),
        key: requested.key,
        ...(requested.displayLabel === undefined
          ? {}
          : { displayLabel: requested.displayLabel }),
        targetKind: requested.targetKind,
        targetIdentity: requested.targetIdentity,
        revision: (current?.revision ?? 0) + 1,
        catalogRevision: nextCatalogRevision,
        actor: immutableActor(requested.actor),
      }) satisfies NameBinding;
      const nextHistories = new Map(observedHead.histories);
      nextHistories.set(identity, Object.freeze([...history, binding]));
      const nextHead = Object.freeze({
        revision: nextCatalogRevision,
        histories: nextHistories,
      });

      // This identity check models an If-Match catalog-head replacement. The
      // fixture method is synchronous, so competing calls cannot interleave
      // between observation and replacement; stale binding revisions still
      // exercise the same externally visible conflict path.
      if (head !== observedHead) {
        return { kind: "conflict", current: currentBinding(head, identity) };
      }
      head = nextHead;

      return {
        kind: "written",
        disposition: current === null ? "created" : "updated",
        binding,
      };
    },
    resolve(scope, key, revision) {
      const history = head.histories.get(bindingIdentity(scope, key));
      if (history === undefined) {
        return null;
      }
      if (revision === undefined) {
        return history.at(-1) ?? null;
      }
      return history.find((binding) => binding.revision === revision) ?? null;
    },
    readSnapshot() {
      const bindings = [...head.histories.entries()]
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .flatMap(([, history]) => {
          const binding = history.at(-1);
          return binding === undefined ? [] : [binding];
        });
      return Object.freeze({
        revision: head.revision,
        bindings: Object.freeze(bindings),
      });
    },
  };
}
