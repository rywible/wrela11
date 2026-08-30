import { readdir } from "node:fs/promises";

import {
  createOperationService,
  type CorpusOperations,
  type OperationDefinition,
} from "./operation.ts";
import type { CorpusState } from "./state.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOperationDefinition(
  value: unknown,
): value is OperationDefinition<any, any> {
  return (
    isRecord(value) &&
    typeof value.name === "string" &&
    typeof value.description === "string" &&
    isRecord(value.inputSchema) &&
    typeof value.accepts === "function" &&
    typeof value.execute === "function"
  );
}

function isOperationModule(filename: string): boolean {
  return (
    filename.endsWith(".operation.ts") ||
    filename.endsWith(".operation.js") ||
    filename.endsWith(".operation.mjs")
  );
}

function asDirectoryUrl(directory: URL): URL {
  if (directory.pathname.endsWith("/")) {
    return directory;
  }

  const normalized = new URL(directory.href);
  normalized.pathname = `${normalized.pathname}/`;
  return normalized;
}

export async function discoverOperationDefinitions(
  directories: readonly URL[],
): Promise<readonly OperationDefinition<any, any>[]> {
  const definitions: OperationDefinition<any, any>[] = [];

  for (const candidate of directories) {
    const directory = asDirectoryUrl(candidate);
    const entries = (await readdir(directory, { withFileTypes: true })).sort(
      (left, right) =>
        left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
    );

    for (const entry of entries) {
      if (!entry.isFile() || !isOperationModule(entry.name)) {
        continue;
      }

      const loaded: unknown = await import(new URL(entry.name, directory).href);
      const contribution = isRecord(loaded) ? loaded.operation : undefined;
      if (!isOperationDefinition(contribution)) {
        throw new Error(
          `operation module ${entry.name} does not export a valid operation contribution`,
        );
      }
      definitions.push(contribution);
    }
  }

  return definitions;
}

export async function createDiscoveredOperationService(
  state: CorpusState,
  directories: readonly URL[],
): Promise<CorpusOperations> {
  return createOperationService(
    state,
    await discoverOperationDefinitions(directories),
  );
}
