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

function normalizeOperationDefinition(
  value: unknown,
): OperationDefinition<any, any> | null {
  if (!isJsonRecord(value)) {
    return null;
  }

  const writeCompatibilityProperty = Object.getOwnPropertyDescriptor(
    value,
    "writeCompatibility",
  );
  if (
    (writeCompatibilityProperty === undefined &&
      "writeCompatibility" in value) ||
    (writeCompatibilityProperty !== undefined &&
      !("value" in writeCompatibilityProperty))
  ) {
    return null;
  }
  const writeCompatibility = writeCompatibilityProperty?.value;
  const name = value.name;
  const description = value.description;
  const inputSchema = value.inputSchema;
  const accepts = value.accepts;
  const execute = value.execute;

  if (
    typeof name !== "string" ||
    typeof description !== "string" ||
    !isJsonRecord(inputSchema) ||
    !isWriteCompatibilityMetadata(writeCompatibility) ||
    typeof accepts !== "function" ||
    typeof execute !== "function"
  ) {
    return null;
  }

  return Object.freeze({
    name,
    description,
    inputSchema,
    ...(writeCompatibility === undefined
      ? {}
      : {
          writeCompatibility: Object.freeze({
            searchOverlaySchema: writeCompatibility.searchOverlaySchema,
          }),
        }),
    accepts: accepts as OperationDefinition<any, any>["accepts"],
    execute: execute as OperationDefinition<any, any>["execute"],
  });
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
      const definition = normalizeOperationDefinition(contribution);
      if (definition === null) {
        throw new Error(
          `operation module ${entry.name} does not export a valid operation contribution`,
        );
      }
      definitions.push(definition);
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
