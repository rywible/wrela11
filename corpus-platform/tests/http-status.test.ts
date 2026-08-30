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

test("HTTP malformed operation route returns a diagnostic instead of escaping the handler", async (context) => {
  const operations = await createFixtureCorpusOperations();
  const server = createCorpusHttpServer(operations);
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  context.after(() => server.close());
  const address = server.address() as AddressInfo;

  const response = await fetch(
    `http://127.0.0.1:${address.port}/operations/%`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
        input: {},
      }),
      signal: AbortSignal.timeout(1_000),
    },
  );
  const envelope = (await response.json()) as {
    readonly authoringProtocolVersion: string;
    readonly operation: string | null;
    readonly outcome: { readonly kind: string; readonly code: string };
    readonly stage: string;
    readonly observedCorpusRoot: string;
    readonly diagnostic: {
      readonly path: readonly (string | number)[];
      readonly expected?: string;
      readonly actual?: unknown;
    };
  };

  assert.deepEqual(
    {
      status: response.status,
      envelope: {
        authoringProtocolVersion: envelope.authoringProtocolVersion,
        operation: envelope.operation,
        outcome: envelope.outcome,
        stage: envelope.stage,
        observedCorpusRoot: envelope.observedCorpusRoot,
        diagnostic: {
          path: envelope.diagnostic.path,
          expected: envelope.diagnostic.expected,
          actual: envelope.diagnostic.actual,
        },
      },
    },
    {
      status: 400,
      envelope: {
        authoringProtocolVersion: "1.0",
        operation: null,
        outcome: {
          kind: "diagnostic",
          code: "invalid_request",
        },
        stage: "request_validation",
        observedCorpusRoot:
          "sha256:1:4e3c54f2e857929fcb49659b21d9b23535ab273d47cb3e95122d62df669a133f",
        diagnostic: {
          path: ["operation"],
          expected: "string",
          actual: null,
        },
      },
    },
  );
});
