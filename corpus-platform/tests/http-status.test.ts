import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";

import { createCorpusHttpServer } from "@wrela/corpus-platform/http";
import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";

test("HTTP endpoint returns the core corpus_status envelope", async (context) => {
  const operations = await createFixtureCorpusOperations();
  const server = createCorpusHttpServer(operations);
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  context.after(() => server.close());

  const address = server.address() as AddressInfo;
  const request = {
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_status",
    input: {},
  };
  const expected = await operations.invoke(request);

  const response = await fetch(
    `http://127.0.0.1:${address.port}/operations/corpus_status`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        authoringProtocolVersion: request.authoringProtocolVersion,
        input: request.input,
      }),
    },
  );

  assert.deepEqual(
    {
      status: response.status,
      contentType: response.headers.get("content-type"),
      body: await response.json(),
    },
    {
      status: 200,
      contentType: "application/json; charset=utf-8",
      body: expected,
    },
  );
});
