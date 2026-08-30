import assert from "node:assert/strict";
import test from "node:test";

import {
  InMemorySearchOverlayStore,
  SEARCH_OVERLAY_HEAD_UPDATE_ATTEMPTS,
  SearchOverlay,
  buildSearchIndexGeneration,
  createFixtureSearchOverlaySource,
  type SearchHeadSnapshot,
  type SearchIndexGeneration,
  type SearchOverlaySource,
  type SearchOverlaySourceSnapshot,
  type SearchOverlayStore,
} from "@wrela/corpus-platform";

class ConflictingSearchOverlayStore implements SearchOverlayStore {
  readonly generations = new Map<string, SearchIndexGeneration>();
  compareAndSwapAttempts = 0;

  readHead(): SearchHeadSnapshot {
    return { etag: "always-stale", indexGeneration: null };
  }

  readGeneration(indexGeneration: string): SearchIndexGeneration | null {
    return this.generations.get(indexGeneration) ?? null;
  }

  putGeneration(generation: SearchIndexGeneration): void {
    this.generations.set(generation.indexGeneration, generation);
  }

  compareAndSwapHead(): boolean {
    this.compareAndSwapAttempts += 1;
    return false;
  }
}

class GatedSearchOverlayStore implements SearchOverlayStore {
  readonly #store = new InMemorySearchOverlayStore();
  #pauseNextHeadRead = false;
  #headReadStarted: (() => void) | null = null;
  #releaseHeadRead: (() => void) | null = null;
  #pauseNextSwap = false;
  #swapStarted: (() => void) | null = null;
  #releaseSwap: (() => void) | null = null;
  #pauseNextPut = false;
  #putStarted: (() => void) | null = null;
  #releasePut: (() => void) | null = null;

  pauseNextHeadRead(): {
    readonly started: Promise<void>;
    readonly release: () => void;
  } {
    this.#pauseNextHeadRead = true;
    const started = new Promise<void>((resolve) => {
      this.#headReadStarted = resolve;
    });
    this.#releaseHeadRead = null;
    return {
      started,
      release: () => {
        this.#releaseHeadRead?.();
      },
    };
  }

  pauseNextSwap(): {
    readonly started: Promise<void>;
    readonly release: () => void;
  } {
    this.#pauseNextSwap = true;
    const started = new Promise<void>((resolve) => {
      this.#swapStarted = resolve;
    });
    this.#releaseSwap = null;
    return {
      started,
      release: () => {
        this.#releaseSwap?.();
      },
    };
  }

  pauseNextPut(): {
    readonly started: Promise<void>;
    readonly release: () => void;
  } {
    this.#pauseNextPut = true;
    const started = new Promise<void>((resolve) => {
      this.#putStarted = resolve;
    });
    this.#releasePut = null;
    return {
      started,
      release: () => {
        this.#releasePut?.();
      },
    };
  }

  async readHead(): Promise<SearchHeadSnapshot> {
    if (this.#pauseNextHeadRead) {
      this.#pauseNextHeadRead = false;
      const release = new Promise<void>((resolve) => {
        this.#releaseHeadRead = resolve;
      });
      this.#headReadStarted?.();
      await release;
    }
    return this.#store.readHead();
  }

  readGeneration(indexGeneration: string): SearchIndexGeneration | null {
    return this.#store.readGeneration(indexGeneration);
  }

  async putGeneration(generation: SearchIndexGeneration): Promise<void> {
    if (this.#pauseNextPut) {
      this.#pauseNextPut = false;
      const release = new Promise<void>((resolve) => {
        this.#releasePut = resolve;
      });
      this.#putStarted?.();
      await release;
    }
    this.#store.putGeneration(generation);
  }

  async compareAndSwapHead(
    expectedEtag: string,
    indexGeneration: string | null,
  ): Promise<boolean> {
    if (this.#pauseNextSwap) {
      this.#pauseNextSwap = false;
      const release = new Promise<void>((resolve) => {
        const priorRelease = this.#releaseSwap;
        this.#releaseSwap = () => {
          priorRelease?.();
          resolve();
        };
      });
      this.#swapStarted?.();
      await release;
    }
    return this.#store.compareAndSwapHead(expectedEtag, indexGeneration);
  }
}

function totals(
  execution: Awaited<ReturnType<SearchOverlay["search"]>>,
): number | string {
  return execution.kind === "success"
    ? execution.result.page.totalResults
    : execution.code;
}

test(
  "readers see the old complete index until an immutable rebuilt generation is atomically published",
  { timeout: 2_000 },
  async () => {
    const fixtureSource = createFixtureSearchOverlaySource();
    let snapshot = await fixtureSource.readSnapshot();
    const source: SearchOverlaySource = {
      readSnapshot() {
        return snapshot;
      },
      inspectExact(target) {
        return fixtureSource.inspectExact(target);
      },
      resolveExactName(scope, key) {
        return fixtureSource.resolveExactName(scope, key);
      },
    };
    const store = new GatedSearchOverlayStore();
    const overlay = new SearchOverlay(source, store, "1");
    await overlay.rebuild();
    const oldHead = await store.readHead();
    const successor = snapshot.catalogBindings.find(
      ({ key }) => key === "wrela11/nat/successor",
    );
    assert.ok(successor);
    snapshot = {
      ...snapshot,
      catalogRevision: 4,
      catalogBindings: snapshot.catalogBindings.map((binding) =>
        binding === successor
          ? { ...binding, key: "wrela11/nat/next" }
          : binding,
      ),
    } satisfies SearchOverlaySourceSnapshot;
    const expectedNext = buildSearchIndexGeneration(snapshot, "1");

    const gate = store.pauseNextSwap();
    const rebuilding = overlay.rebuild();
    await gate.started;
    const duringHead = await store.readHead();
    const nextUploadedDuringSwap = Boolean(
      await store.readGeneration(expectedNext.indexGeneration),
    );
    const [oldDuring, newDuring] = await Promise.all([
      overlay.search({
        mode: "exact",
        query: "wrela11/nat/successor",
        limit: 10,
      }),
      overlay.search({
        mode: "exact",
        query: "wrela11/nat/next",
        limit: 10,
      }),
    ]);
    gate.release();
    const published = await rebuilding;
    const [oldAfter, newAfter] = await Promise.all([
      overlay.search({
        mode: "exact",
        query: "wrela11/nat/successor",
        limit: 10,
      }),
      overlay.search({
        mode: "exact",
        query: "wrela11/nat/next",
        limit: 10,
      }),
    ]);

    assert.deepEqual(
      {
        headBefore: oldHead.indexGeneration,
        headDuring: duringHead.indexGeneration,
        publishedGeneration: published.indexGeneration,
        immutableNextUploadedBeforeSwap: nextUploadedDuringSwap,
        during: [totals(oldDuring), totals(newDuring)],
        after: [totals(oldAfter), totals(newAfter)],
      },
      {
        headBefore: oldHead.indexGeneration,
        headDuring: oldHead.indexGeneration,
        publishedGeneration: expectedNext.indexGeneration,
        immutableNextUploadedBeforeSwap: true,
        during: [1, 0],
        after: [0, 1],
      },
    );
  },
);

test("rebuild conflicts stop at the published retry bound", async () => {
  const store = new ConflictingSearchOverlayStore();
  const overlay = new SearchOverlay(
    createFixtureSearchOverlaySource(),
    store,
    "1",
  );

  await assert.rejects(overlay.rebuild(), /bounded rebuild retry limit/);
  assert.deepEqual(
    {
      configuredAttempts: SEARCH_OVERLAY_HEAD_UPDATE_ATTEMPTS,
      observedAttempts: store.compareAndSwapAttempts,
    },
    {
      configuredAttempts: 3,
      observedAttempts: 3,
    },
  );
});

test(
  "a slow rebuild cannot replace a newer published catalog projection with its stale snapshot",
  { timeout: 2_000 },
  async () => {
    const fixtureSource = createFixtureSearchOverlaySource();
    const oldSnapshot = await fixtureSource.readSnapshot();
    const successor = oldSnapshot.catalogBindings.find(
      ({ key }) => key === "wrela11/nat/successor",
    );
    assert.ok(successor);
    const newSnapshot: SearchOverlaySourceSnapshot = {
      ...oldSnapshot,
      catalogRevision: 4,
      catalogBindings: oldSnapshot.catalogBindings.map((binding) =>
        binding.key === successor.key
          ? { ...binding, key: "wrela11/nat/next" }
          : binding,
      ),
    };
    const oldSource: SearchOverlaySource = {
      ...fixtureSource,
      readSnapshot() {
        return oldSnapshot;
      },
    };
    const newSource: SearchOverlaySource = {
      ...fixtureSource,
      readSnapshot() {
        return newSnapshot;
      },
    };
    let slowReads = 0;
    const slowThenCurrentSource: SearchOverlaySource = {
      ...fixtureSource,
      readSnapshot() {
        slowReads += 1;
        return slowReads === 1 ? oldSnapshot : newSnapshot;
      },
    };
    const store = new GatedSearchOverlayStore();
    await new SearchOverlay(oldSource, store, "1").rebuild();
    const slowOverlay = new SearchOverlay(slowThenCurrentSource, store, "1");
    const currentOverlay = new SearchOverlay(newSource, store, "1");

    const gate = store.pauseNextPut();
    const slowRebuild = slowOverlay.rebuild();
    await gate.started;
    const currentRebuild = await currentOverlay.rebuild();
    gate.release();
    await slowRebuild;
    const finalStatus = await currentOverlay.status();
    const finalSearch = await currentOverlay.search({
      mode: "exact",
      query: "wrela11/nat/next",
      limit: 10,
    });

    assert.deepEqual(
      {
        newerGeneration: currentRebuild.indexGeneration,
        activeGeneration: finalStatus.activeIndex?.indexGeneration,
        activeCatalogRevision: finalStatus.activeIndex?.catalogRevision,
        slowSnapshotReads: slowReads,
        newNameResults: totals(finalSearch),
      },
      {
        newerGeneration: currentRebuild.indexGeneration,
        activeGeneration: currentRebuild.indexGeneration,
        activeCatalogRevision: 4,
        slowSnapshotReads: 2,
        newNameResults: 1,
      },
    );
  },
);

test(
  "a rebuild captures its source only after a delayed head read completes",
  { timeout: 2_000 },
  async () => {
    const fixtureSource = createFixtureSearchOverlaySource();
    const oldSnapshot = await fixtureSource.readSnapshot();
    const newSnapshot: SearchOverlaySourceSnapshot = {
      ...oldSnapshot,
      catalogRevision: 4,
      catalogBindings: oldSnapshot.catalogBindings.map((binding) =>
        binding.key === "wrela11/nat/successor"
          ? { ...binding, key: "wrela11/nat/next" }
          : binding,
      ),
    };
    let currentSnapshot = oldSnapshot;
    const mutableSource: SearchOverlaySource = {
      ...fixtureSource,
      readSnapshot() {
        return currentSnapshot;
      },
    };
    const newSource: SearchOverlaySource = {
      ...fixtureSource,
      readSnapshot() {
        return newSnapshot;
      },
    };
    const store = new GatedSearchOverlayStore();
    await new SearchOverlay(mutableSource, store, "1").rebuild();
    const slowOverlay = new SearchOverlay(mutableSource, store, "1");
    const currentOverlay = new SearchOverlay(newSource, store, "1");

    const gate = store.pauseNextHeadRead();
    const delayedRebuild = slowOverlay.rebuild();
    await gate.started;
    currentSnapshot = newSnapshot;
    const newerGeneration = await currentOverlay.rebuild();
    gate.release();
    await delayedRebuild;

    const finalStatus = await currentOverlay.status();
    const finalSearch = await currentOverlay.search({
      mode: "exact",
      query: "wrela11/nat/next",
      limit: 10,
    });
    assert.deepEqual(
      {
        newerGeneration: newerGeneration.indexGeneration,
        activeGeneration: finalStatus.activeIndex?.indexGeneration,
        activeCatalogRevision: finalStatus.activeIndex?.catalogRevision,
        newNameResults: totals(finalSearch),
      },
      {
        newerGeneration: newerGeneration.indexGeneration,
        activeGeneration: newerGeneration.indexGeneration,
        activeCatalogRevision: 4,
        newNameResults: 1,
      },
    );
  },
);
