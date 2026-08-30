import { createHash } from "node:crypto";

export interface CompatibilityDeclarationRegistry {
  readonly resolve: (identity: string) => string | undefined;
}

export interface RetainedCompatibilityDeclaration {
  readonly identity: string;
  readonly bytes: string;
}

const CONTENT_IDENTITY = /^sha256:[0-9a-f]{64}$/;

function contentIdentity(bytes: string): string {
  return `sha256:${createHash("sha256").update(bytes, "utf8").digest("hex")}`;
}

export function createCompatibilityDeclarationRegistry(
  declarations: readonly RetainedCompatibilityDeclaration[],
): CompatibilityDeclarationRegistry {
  const retained = new Map<string, string>();

  for (const declaration of declarations) {
    if (!CONTENT_IDENTITY.test(declaration.identity)) {
      throw new Error(
        `compatibility declaration identity is not content-addressed: ${declaration.identity}`,
      );
    }
    if (typeof declaration.bytes !== "string") {
      throw new Error(
        `compatibility declaration bytes are not UTF-8 text: ${declaration.identity}`,
      );
    }
    if (contentIdentity(declaration.bytes) !== declaration.identity) {
      throw new Error(
        `compatibility declaration bytes do not match ${declaration.identity}`,
      );
    }
    if (retained.has(declaration.identity)) {
      throw new Error(
        `duplicate retained compatibility declaration: ${declaration.identity}`,
      );
    }
    retained.set(declaration.identity, declaration.bytes);
  }

  return Object.freeze({
    resolve(identity: string): string | undefined {
      return retained.get(identity);
    },
  });
}

export function resolveCompatibilityDeclaration(
  registry: CompatibilityDeclarationRegistry,
  identity: string,
): unknown {
  if (!CONTENT_IDENTITY.test(identity)) {
    throw new Error(
      `compatibility selector identity is not content-addressed: ${identity}`,
    );
  }

  const bytes = registry.resolve(identity);
  if (bytes === undefined) {
    throw new Error(`compatibility declaration is not retained: ${identity}`);
  }
  if (typeof bytes !== "string") {
    throw new Error(
      `compatibility declaration bytes are not UTF-8 text: ${identity}`,
    );
  }
  if (contentIdentity(bytes) !== identity) {
    throw new Error(`compatibility declaration bytes do not match ${identity}`);
  }

  try {
    return JSON.parse(bytes);
  } catch {
    throw new Error(`compatibility declaration is not valid JSON: ${identity}`);
  }
}
