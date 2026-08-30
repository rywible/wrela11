import assert from "node:assert/strict";
import test from "node:test";

import {
  InMemorySearchOverlayStore,
  buildSearchIndexGeneration,
  createFixtureSearchOverlaySource,
} from "@wrela/corpus-platform";

test("immutable generation storage rejects bytes that do not match their content digest", async () => {
  const source = createFixtureSearchOverlaySource();
  const generation = buildSearchIndexGeneration(
    await source.readSnapshot(),
    "1",
  );
  const tamperedBytes = generation.contentBytes.slice();
  tamperedBytes[0] = tamperedBytes[0] === 0x7b ? 0x5b : 0x7b;
  const store = new InMemorySearchOverlayStore();

  await assert.rejects(
    async () =>
      store.putGeneration({
        ...generation,
        contentBytes: tamperedBytes,
      }),
    /content digest/,
  );
  assert.equal(await store.readGeneration(generation.indexGeneration), null);
});

test("generation reads cannot mutate retained immutable content", async () => {
  const source = createFixtureSearchOverlaySource();
  const generation = buildSearchIndexGeneration(
    await source.readSnapshot(),
    "1",
  );
  const store = new InMemorySearchOverlayStore();
  await store.putGeneration(generation);
  const firstRead = await store.readGeneration(generation.indexGeneration);
  assert.ok(firstRead);

  (firstRead.content.documents as unknown[]).pop();
  firstRead.contentBytes[0] = 0;
  const secondRead = await store.readGeneration(generation.indexGeneration);
  assert.ok(secondRead);

  assert.deepEqual(
    {
      documentCount: secondRead.content.documents.length,
      firstByte: secondRead.contentBytes[0],
    },
    {
      documentCount: 5,
      firstByte: 0x7b,
    },
  );
});

test("source enumeration order cannot change generation bytes or identity", async () => {
  const source = createFixtureSearchOverlaySource();
  const snapshot = await source.readSnapshot();
  const ordered = buildSearchIndexGeneration(snapshot, "1");
  const reversed = buildSearchIndexGeneration(
    {
      ...snapshot,
      formalRecords: [...snapshot.formalRecords].reverse(),
      catalogBindings: [...snapshot.catalogBindings].reverse(),
    },
    "1",
  );

  assert.deepEqual(
    {
      generation: reversed.indexGeneration,
      contentDigest: reversed.contentDigest,
      bytes: reversed.contentBytes,
    },
    {
      generation: ordered.indexGeneration,
      contentDigest: ordered.contentDigest,
      bytes: ordered.contentBytes,
    },
  );
});
