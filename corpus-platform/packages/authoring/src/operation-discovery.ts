import { readdir } from "node:fs/promises";
import { isJsonRecord } from "../../protocol/src/index.ts";

import {
  createOperationService,
  type CorpusOperations,
  type OperationDefinition,
  type OperationResources,
} from "./operation.ts";
import { isWriteCompatibilityMetadata } from "./compatibility.ts";
import type { CorpusState } from "./state.ts";
import type { CorpusOperationDependencies } from "./catalog.ts";

function isOperationDefinition(
  value: unknown,
): value is OperationDefinition<any, any> {
  return (
    isJsonRecord(value) &&
    typeof value.name === "string" &&
    typeof value.description === "string" &&
    isJsonRecord(value.inputSchema) &&
    isWriteCompatibilityMetadata(value.writeCompatibility) &&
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
      const contribution = isJsonRecord(loaded) ? loaded.operation : undefined;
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
  dependencies?: CorpusOperationDependencies,
  resources: OperationResources = {},
): Promise<CorpusOperations> {
  return createOperationService(
    state,
    await discoverOperationDefinitions(directories),
    dependencies,
    resources,
  );
}
