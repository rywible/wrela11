import type {
  CorpusOperations,
  OperationRequestContext,
} from "@wrela/corpus-platform";

export interface JsonCliRun {
  readonly exitCode: 0 | 1;
  readonly stdout: string;
  readonly stderr: "";
}

export async function runJsonCli(
  operations: CorpusOperations,
  input: string,
  requestContext: OperationRequestContext = {
    transport: "cli",
    authenticated: null,
  },
): Promise<JsonCliRun> {
  let request: unknown;

  try {
    request = JSON.parse(input);
  } catch {
    request = null;
  }

  const response = await operations.invoke(request, requestContext);

  return {
    exitCode: response.outcome.kind === "success" ? 0 : 1,
    stdout: `${JSON.stringify(response)}\n`,
    stderr: "",
  };
}
