import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";

const cliPath = new URL("../apps/cli/src/main.ts", import.meta.url);

test("JSON CLI returns the core corpus_status envelope without terminal prose", async () => {
  const request = {
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_status",
    input: {},
  };
  const core = await createFixtureCorpusOperations();
  const expected = await core.invoke(request);

  const cli = spawnSync(process.execPath, [cliPath.pathname], {
    encoding: "utf8",
    input: `${JSON.stringify(request)}\n`,
  });

  assert.deepEqual(
    {
      status: cli.status,
      stderr: cli.stderr,
      response: JSON.parse(cli.stdout),
    },
    {
      status: 0,
      stderr: "",
      response: expected,
    },
  );
});
