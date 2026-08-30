#!/usr/bin/env node

import { createFixtureCorpusOperations } from "@wrela/corpus-platform";
import { runJsonCli } from "./adapter.ts";

async function readStandardInput(): Promise<string> {
  process.stdin.setEncoding("utf8");
  let input = "";

  for await (const chunk of process.stdin) {
    input += chunk;
  }

  return input;
}

const operations = await createFixtureCorpusOperations();
const result = await runJsonCli(operations, await readStandardInput());

process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.exitCode;
