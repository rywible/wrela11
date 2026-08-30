import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import type {
  CorpusOperations,
  OperationRequestContext,
} from "@wrela/corpus-platform";
import { isJsonRecord } from "@wrela/corpus-platform/protocol";

export interface CorpusHttpServerOptions {
  readonly resolveRequestContext?: (
    request: IncomingMessage,
  ) => OperationRequestContext | Promise<OperationRequestContext>;
}

const DEFAULT_HTTP_REQUEST_CONTEXT: OperationRequestContext = Object.freeze({
  transport: "http",
  authenticated: null,
});

async function readBody(request: IncomingMessage): Promise<string> {
  request.setEncoding("utf8");
  let body = "";

  for await (const chunk of request) {
    body += chunk;
  }

  return body;
}

function operationFrom(request: IncomingMessage): string | null {
  if (request.method !== "POST" || request.url === undefined) {
    return null;
  }

  const pathname = new URL(request.url, "http://corpus.local").pathname;
  const match = /^\/operations\/([^/]+)$/.exec(pathname);
  if (match?.[1] === undefined) {
    return null;
  }

  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

function writeEnvelope(
  response: ServerResponse,
  envelope: Awaited<ReturnType<CorpusOperations["invoke"]>>,
): void {
  response.statusCode =
    envelope.outcome.kind === "success"
      ? 200
      : envelope.outcome.code === "operation_failed"
        ? 500
        : envelope.outcome.code === "operation_not_supported"
          ? 404
          : 400;
  response.setHeader("content-type", "application/json; charset=utf-8");
  response.end(`${JSON.stringify(envelope)}\n`);
}

async function handle(
  operations: CorpusOperations,
  request: IncomingMessage,
  response: ServerResponse,
  options: CorpusHttpServerOptions,
): Promise<void> {
  let decoded: unknown;

  try {
    decoded = JSON.parse(await readBody(request));
  } catch {
    decoded = null;
  }

  const operation = operationFrom(request);
  const operationRequest = isJsonRecord(decoded)
    ? { ...decoded, operation }
    : decoded;
  const requestContext =
    (await options.resolveRequestContext?.(request)) ??
    DEFAULT_HTTP_REQUEST_CONTEXT;
  const envelope = await operations.invoke(operationRequest, requestContext);

  writeEnvelope(response, envelope);
}

async function handleSafely(
  operations: CorpusOperations,
  request: IncomingMessage,
  response: ServerResponse,
  options: CorpusHttpServerOptions,
): Promise<void> {
  try {
    await handle(operations, request, response, options);
  } catch {
    try {
      if (!response.headersSent) {
        writeEnvelope(response, await operations.invoke(null));
      } else if (!response.writableEnded) {
        response.end();
      }
    } catch {
      response.destroy();
    }
  }
}

export function createCorpusHttpServer(
  operations: CorpusOperations,
  options: CorpusHttpServerOptions = {},
) {
  return createServer((request, response) => {
    void handleSafely(operations, request, response, options);
  });
}
