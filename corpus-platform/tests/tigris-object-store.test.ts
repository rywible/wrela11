import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";

import {
  FIXTURE_CORPUS_STATE,
  ObjectStorePreconditionFailed,
} from "@wrela/corpus-platform";
import {
  TigrisConfigurationError,
  TigrisObjectStoreError,
  createTigrisOfficialCorpusRepository,
  createTigrisObjectStore,
  createTigrisObjectStoreFromEnvironment,
} from "@wrela/corpus-platform/tigris";

function writeS3Error(
  response: import("node:http").ServerResponse,
  status: number,
  code: string,
) {
  response.writeHead(status, {
    "content-type": "application/xml",
    "x-amz-request-id": "local-fixture-request",
  });
  response.end(
    `<Error><Code>${code}</Code><Message>local fixture failure</Message><RequestId>local-fixture-request</RequestId></Error>`,
  );
}

async function startLocalS3Fixture(context: {
  readonly after: (callback: () => void) => void;
}): Promise<string> {
  const objects = new Map<
    string,
    { readonly bytes: Buffer; readonly etag: string }
  >();
  let version = 0;
  const server = createServer(async (request, response) => {
    const key = new URL(request.url ?? "/", "http://local.invalid").pathname;
    const current = objects.get(key);
    if (request.method === "GET") {
      if (current === undefined) {
        writeS3Error(response, 404, "NoSuchKey");
        return;
      }
      response.writeHead(200, {
        "content-type": "application/octet-stream",
        "content-length": current.bytes.byteLength,
        etag: current.etag,
        "x-amz-request-id": "local-fixture-request",
      });
      response.end(current.bytes);
      return;
    }
    if (request.method !== "PUT") {
      writeS3Error(response, 405, "MethodNotAllowed");
      return;
    }

    const ifNoneMatch = request.headers["if-none-match"];
    const ifMatch = request.headers["if-match"];
    if (
      (ifNoneMatch === "*" && current !== undefined) ||
      (typeof ifMatch === "string" && current?.etag !== ifMatch)
    ) {
      writeS3Error(response, 412, "PreconditionFailed");
      return;
    }

    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      chunks.push(Buffer.from(chunk));
    }
    const etag = `"local-${++version}"`;
    objects.set(key, { bytes: Buffer.concat(chunks), etag });
    response.writeHead(200, {
      etag,
      "x-amz-request-id": "local-fixture-request",
    });
    response.end();
  });
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  context.after(() => server.close());
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

async function startFailingS3Fixture(
  context: { readonly after: (callback: () => void) => void },
  status: number,
  code: string,
): Promise<string> {
  const server = createServer((_request, response) => {
    writeS3Error(response, status, code);
  });
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  context.after(() => server.close());
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

test("Tigris object reads and conditional writes preserve the observed ETag", async (context) => {
  const endpoint = await startLocalS3Fixture(context);
  const store = createTigrisObjectStore({
    bucket: "fixture-bucket",
    endpoint,
    region: "auto",
    forcePathStyle: true,
    credentials: {
      accessKeyId: "local-fixture-access-key",
      secretAccessKey: "local-fixture-secret-key",
    },
  });

  assert.equal(await store.getObject("official/head"), null);
  const initial = await store.putObject(
    "official/head",
    new TextEncoder().encode("generation-0"),
    { kind: "absent" },
  );
  assert.deepEqual(await store.getObject("official/head"), {
    bytes: new TextEncoder().encode("generation-0"),
    etag: initial.etag,
  });

  await assert.rejects(
    store.putObject(
      "official/head",
      new TextEncoder().encode("must-not-replace"),
      { kind: "absent" },
    ),
    ObjectStorePreconditionFailed,
  );

  const replaced = await store.putObject(
    "official/head",
    new TextEncoder().encode("generation-1"),
    { kind: "etag", etag: initial.etag },
  );
  await assert.rejects(
    store.putObject(
      "official/head",
      new TextEncoder().encode("stale-generation"),
      { kind: "etag", etag: initial.etag },
    ),
    ObjectStorePreconditionFailed,
  );
  assert.deepEqual(await store.getObject("official/head"), {
    bytes: new TextEncoder().encode("generation-1"),
    etag: replaced.etag,
  });
});

test("a missing Tigris bucket is not reported as a missing object", async (context) => {
  const endpoint = await startFailingS3Fixture(context, 404, "NoSuchBucket");
  const store = createTigrisObjectStore({
    bucket: "missing-fixture-bucket",
    endpoint,
    region: "auto",
    forcePathStyle: true,
    credentials: {
      accessKeyId: "local-fixture-access-key",
      secretAccessKey: "local-fixture-secret-key",
    },
  });

  await assert.rejects(
    store.getObject("official/head"),
    TigrisObjectStoreError,
  );
});

test("incomplete managed-secret configuration fails without exposing credential values", () => {
  const accessKeyId = "never-expose-access-key-fixture";
  const secretAccessKey = "never-expose-secret-key-fixture";

  assert.throws(
    () =>
      createTigrisObjectStoreFromEnvironment({
        AWS_ACCESS_KEY_ID: accessKeyId,
        AWS_SECRET_ACCESS_KEY: secretAccessKey,
        AWS_ENDPOINT_URL_S3: "https://t3.storage.dev",
        AWS_REGION: "auto",
      }),
    (error) =>
      error instanceof TigrisConfigurationError &&
      error.code === "missing_configuration" &&
      !error.message.includes(accessKeyId) &&
      !error.message.includes(secretAccessKey),
  );
});

test("a fresh repository reads the complete official head through Tigris", async (context) => {
  const endpoint = await startLocalS3Fixture(context);
  const options = {
    bucket: "official-corpus-fixture",
    endpoint,
    region: "auto",
    forcePathStyle: true,
    credentials: {
      accessKeyId: "local-fixture-access-key",
      secretAccessKey: "local-fixture-secret-key",
    },
  } as const;
  const metadata = {
    checkerContractId: FIXTURE_CORPUS_STATE.compatibility.checkerContract.id,
    foundationRoot: FIXTURE_CORPUS_STATE.foundationRoot,
    kernelLock: FIXTURE_CORPUS_STATE.kernelRelease,
    semanticRoot: {
      manifestVersion:
        FIXTURE_CORPUS_STATE.compatibility.semanticRootManifest.version,
      root: FIXTURE_CORPUS_STATE.pinnedSemanticRoot,
    },
  } as const;
  const writer = createTigrisOfficialCorpusRepository(options);
  const published = await writer.initializeGenesis({
    ...metadata,
    checkerViews: {
      rust: new TextEncoder().encode("rust-Tigris-genesis-view"),
      go: new TextEncoder().encode("go-Tigris-genesis-view"),
    },
  });

  const freshReader = createTigrisOfficialCorpusRepository(options);

  assert.deepEqual(await freshReader.readOfficialSnapshot(metadata), published);
});
