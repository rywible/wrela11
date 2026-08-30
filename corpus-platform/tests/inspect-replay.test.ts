import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import {
  AUTHORING_PROTOCOL_VERSION,
  createFixtureCorpusOperations,
} from "@wrela/corpus-platform";

const REALIZATION_CLAIM_ID =
  "2faf6e828492b5af5d610fc547a719808c3547f572954d3e6fbc5e4e8640a7aa";
const REALIZATION_PROOF_ID =
  "273b35215885b54312979cc88d7b40f9d711e8cc8f4b09ffd0ed543caff5ae7c";

test("Corpus Proof inspection supplies its complete released-Checker replay request", async () => {
  const operations = await createFixtureCorpusOperations();
  const response = await operations.invoke({
    authoringProtocolVersion: AUTHORING_PROTOCOL_VERSION,
    operation: "corpus_inspect",
    input: {
      generation: 1,
      kind: "proof",
      identity: REALIZATION_PROOF_ID,
    },
  });
  assert.ok("result" in response);
  const result = response.result as {
    readonly replay: {
      readonly requestKind: string;
      readonly checkerContract: { readonly id: string };
      readonly processProtocolVersion: string;
      readonly expectedAcceptance: {
        readonly claim: { readonly kind: string; readonly identity: string };
        readonly proof: { readonly kind: string; readonly identity: string };
      };
      readonly canonicalRequest: {
        readonly mediaType: string;
        readonly encoding: string;
        readonly byteLength: number;
        readonly data: string;
      };
    };
  };
  const requestBytes = Buffer.from(result.replay.canonicalRequest.data, "base64");

  assert.deepEqual(
    {
      ...result.replay,
      canonicalRequest: {
        ...result.replay.canonicalRequest,
        data: {
          header: requestBytes.subarray(0, 12).toString("base64"),
          sha256: createHash("sha256").update(requestBytes).digest("hex"),
        },
      },
    },
    {
      requestKind: "checker_request",
      checkerContract: {
        id: "1432546f23540c788088e2c5a0bd6ba9adb6eaa72db0cd1200dbd3f2498e1b65",
      },
      processProtocolVersion: "1",
      expectedAcceptance: {
        claim: { kind: "claim", identity: REALIZATION_CLAIM_ID },
        proof: { kind: "proof", identity: REALIZATION_PROOF_ID },
      },
      canonicalRequest: {
        mediaType: "application/vnd.wrela.checker-request-v1",
        encoding: "base64",
        byteLength: 33_921,
        data: {
          header: "V1JDSQABAQAAhHYA",
          sha256:
            "8a7c353f010ea63c7895a5d71025731326f48dbf447adf1dbdb889f14c9fb0c3",
        },
      },
    },
  );
});
