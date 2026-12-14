import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, delimiter } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { loadBrokerSession, sendBrokerShutdown } from "../vendor/codex-plugin-antigravity/scripts/lib/broker-lifecycle.mjs";
import { codex } from "../adapters/codex/index.ts";
import { antigravity } from "../adapters/antigravity/index.ts";
import { collectInitial } from "../packages/core/index.ts";

const upstream = fileURLToPath(new URL("../vendor/codex-plugin-antigravity/", import.meta.url));

test("both adapters accept the original review schema using local fixtures", async t => {
  const dir = mkdtempSync(join(tmpdir(), "libra-"));
  const left = join(dir, "left"), right = join(dir, "right");
  mkdirSync(left);
  mkdirSync(right);
  const previous = process.env;
  process.env = {
    HOME: dir, TMPDIR: dir, CODEX_HOME: dir, CODEX_COMPANION_DATA: dir,
    PATH: dir + delimiter + previous.PATH, FAKE_LOG: join(dir, "rpc.log"),
    FAKE_CODEX: join(upstream, "tests/fake-codex.mjs"),
    CODEX_COMPANION_RPC_TIMEOUT_MS: "3000", CODEX_COMPANION_IDLE_TIMEOUT_MS: "3000"
  };
  t.after(async () => {
    try {
      const broker = loadBrokerSession(left);
      if (broker) await sendBrokerShutdown(broker.endpoint);
    } finally {
      process.env = previous;
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  });
  writeFileSync(join(dir, "codex"), '#!/bin/sh\nexec node "$FAKE_CODEX" "$@"\n', { mode: 0o700 });
  writeFileSync(join(dir, "agy"), `#!/usr/bin/env node
const args = process.argv.slice(2);
if (!["--sandbox","--mode=plan","--disable-slash-commands","--json-schema","--output-format=json"]
    .every(x => args.includes(x)) || args.includes("--continue")) process.exit(1);
console.log(JSON.stringify({status:"SUCCESS",structured_output:{
  verdict:"approve",summary:"second",findings:[],next_steps:[]
}}));`, { mode: 0o700 });
  const schema = JSON.parse(readFileSync(join(upstream, "schemas/review-output.schema.json"), "utf8"));
  const result = await collectInitial({
    host: "cli", assignment: { prompt: "fixture", schema },
    workers: [codex(left), antigravity(right)]
  });
  assert.equal(result.status, "collected", JSON.stringify(result));
  assert.equal(result.submissions.length, 2);
  const rpc = readFileSync(process.env.FAKE_LOG!, "utf8").trim().split("\n").map(row => JSON.parse(row));
  const start = rpc.find(x => x.method === "thread/start").params;
  assert.equal(start.ephemeral, true);
  assert.equal(start.sandbox, "read-only");
  assert.deepEqual(rpc.find(x => x.method === "turn/start").params.outputSchema, schema);
});
