import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import type { CorpusOperations } from "@wrela/corpus-platform";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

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
  return match?.[1] === undefined ? null : decodeURIComponent(match[1]);
}

async function handle(
  operations: CorpusOperations,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  let decoded: unknown;

  try {
    decoded = JSON.parse(await readBody(request));
  } catch {
    decoded = null;
  }

  const operation = operationFrom(request);
  const operationRequest = isRecord(decoded)
    ? { ...decoded, operation }
    : decoded;
  const envelope = await operations.invoke(operationRequest);

  response.statusCode =
    envelope.outcome.kind === "success"
      ? 200
      : envelope.outcome.code === "operation_not_supported"
        ? 404
        : 400;
  response.setHeader("content-type", "application/json; charset=utf-8");
  response.end(`${JSON.stringify(envelope)}\n`);
}

export function createCorpusHttpServer(operations: CorpusOperations) {
  return createServer((request, response) => {
    void handle(operations, request, response);
  });
}
