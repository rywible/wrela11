import type { OperationDefinition } from "../operation.ts";
import {
  traceCompatibility,
  type CompatibilityTrace,
} from "../compatibility.ts";
import type {
  CorpusCompatibility,
  KernelReleaseIdentity,
} from "../state.ts";

export type CorpusStatusInput = Record<string, never>;

export interface CorpusStatusResult {
  readonly compatibility: CorpusCompatibility;
  readonly compatibilityTrace: CompatibilityTrace;
  readonly kernelRelease: KernelReleaseIdentity;
  readonly foundationRoot: string;
  readonly pinnedSemanticRoot: string;
  readonly officialCorpus: {
    readonly root: string;
    readonly headGeneration: number;
  };
  readonly supportedCapabilities: readonly string[];
}

function isEmptyObject(input: unknown): input is CorpusStatusInput {
  return (
    typeof input === "object" &&
    input !== null &&
    !Array.isArray(input) &&
    Object.keys(input).length === 0
  );
}

export const operation: OperationDefinition<
  CorpusStatusInput,
  CorpusStatusResult
> = {
  name: "corpus_status",
  description:
    "Report the active compatibility identities and official corpus checkpoint.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
  },
  accepts: isEmptyObject,
  execute(_input, context) {
    return {
      kind: "success",
      result: {
        compatibility: context.state.compatibility,
        compatibilityTrace: traceCompatibility(context.state),
        kernelRelease: context.state.kernelRelease,
        foundationRoot: context.state.foundationRoot,
        pinnedSemanticRoot: context.state.pinnedSemanticRoot,
        officialCorpus: context.state.officialCorpus,
        supportedCapabilities: context.supportedCapabilities,
      },
    };
  },
};
