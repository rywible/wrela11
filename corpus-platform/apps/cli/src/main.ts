#!/usr/bin/env node

import { createFixtureCorpusOperations } from "@wrela/corpus-platform";

async function readStandardInput(): Promise<string> {
  process.stdin.setEncoding("utf8");
  let input = "";

  for await (const chunk of process.stdin) {
    input += chunk;
  }

  return input;
}

const operations = await createFixtureCorpusOperations();
let request: unknown;

try {
  request = JSON.parse(await readStandardInput());
} catch {
  request = null;
}

const response = await operations.invoke(request);

process.stdout.write(`${JSON.stringify(response)}\n`);
if (response.outcome.kind === "diagnostic") {
  process.exitCode = 1;
}
