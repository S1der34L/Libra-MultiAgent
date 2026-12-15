import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { receipts } from "../packages/cli/receipts.ts";
import { createAsk } from "../packages/core/index.ts";
import type { AskHost, Peer } from "../packages/protocol/index.ts";
import { workspace } from "./fixtures.ts";

test("reconnecting preserves the dispatch budget and duplicate receipts without retaining any content", async t => {
  const dir = workspace(t);
  const host: AskHost = {
    projectId: "project-marker", sessionId: "chat-marker", memberId: "A", role: "owner", maxDispatches: 1,
  };
  const request = { requestId: "request-marker", message: "question-marker" };
  let count = 0;
  const answer: Peer["answer"] = async () => ({ text: "reply-marker" + ++count });
  function open(context: AskHost) {
    return createAsk(context, [{ id: "A", answer }, { id: "B", answer }], receipts(dir, context));
  }
  assert.equal((await open(host)(request)).status, "answered");
  const restored = open(host);
  assert.equal((await restored(request)).status, "unknown");
  await assert.rejects(restored({ ...request, requestId: "other" }), /budget exhausted/);
  assert.equal(count, 1);
  const parallel = await Promise.all([
    open({ ...host, projectId: "another" })(request),
    open({ ...host, sessionId: "another" })(request),
  ]);
  assert.deepEqual(parallel.map(r => r.status), ["answered", "answered"]);
  assert.equal(count, 3);
  assert.equal(readFileSync(join(dir, "requests.sqlite")).includes("-marker"), false);
});
