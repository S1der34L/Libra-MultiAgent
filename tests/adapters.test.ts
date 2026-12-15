import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { loadBrokerSession, sendBrokerShutdown } from "../vendor/codex-plugin-antigravity/scripts/lib/broker-lifecycle.mjs";
import { codex } from "../adapters/codex/index.ts";
import { antigravity } from "../adapters/antigravity/index.ts";
import { collectInitial } from "../packages/core/index.ts";
import { UnknownPeerState } from "../packages/protocol/index.ts";
import { fakeEnvironment, upstream, workspace } from "./fixtures.ts";

test("both adapters accept the original review schema using local fixtures", async t => {
  const previous = process.env;
  t.after(async () => {
    try {
      const broker = loadBrokerSession(left);
      if (broker) await sendBrokerShutdown(broker.endpoint);
    } finally {
      process.env = previous;
    }
  });
  const dir = workspace(t);
  const left = join(dir, "left"), right = join(dir, "right");
  mkdirSync(left);
  mkdirSync(right);
  process.env = fakeEnvironment(dir);
  const fixture = join(dir, "agy.mjs");
  writeFileSync(fixture, `
const args = process.argv.slice(2);
if (!["--sandbox","--mode=plan","--disable-slash-commands","--json-schema","--output-format=json"]
    .every(x => args.includes(x)) || args.includes("--continue")) process.exit(1);
console.log(JSON.stringify({status:"SUCCESS",structured_output:{
  verdict:"approve",summary:"second",findings:[],next_steps:[]
}}));`, { mode: 0o700 });
  const schema = JSON.parse(readFileSync(join(upstream, "schemas/review-output.schema.json"), "utf8"));
  const result = await collectInitial({
    host: "cli", assignment: { prompt: "fixture", schema },
    workers: [codex(left), antigravity(right, undefined, [process.execPath, fixture])]
  });
  assert.equal(result.status, "collected", JSON.stringify(result));
  assert.equal(result.submissions.length, 2);
  const rpc = readFileSync(process.env.FAKE_LOG!, "utf8").trim().split("\n").map(row => JSON.parse(row));
  const start = rpc.find(x => x.method === "thread/start").params;
  assert.equal(start.ephemeral, true);
  assert.equal(start.sandbox, "read-only");
  assert.deepEqual(rpc.find(x => x.method === "turn/start").params.outputSchema, schema);
});

test("Codex opens one fresh read-only text turn per question, without a Broker", async t => {
  const dir = workspace(t);
  const previous = process.env;
  process.env = fakeEnvironment(dir);
  t.after(() => { process.env = previous; });
  const peer = codex(dir, "fixture");
  for (const prompt of ["question one", "question two"]) {
    const result = await peer.answer(prompt, AbortSignal.timeout(5000));
    assert.equal(result.text, "OK");
  }
  const rpc = readFileSync(process.env.FAKE_LOG!, "utf8").trim().split("\n").map(row => JSON.parse(row));
  assert.equal(rpc.filter(x => x.method === "initialize").length, 2);
  assert.equal(rpc.filter(x => x.method === "thread/start").length, 2);
  assert.equal(rpc.filter(x => x.method === "thread/resume").length, 0);
  for (const { params } of rpc.filter(x => x.method === "thread/start")) {
    assert.equal(params.ephemeral, true);
    assert.equal(params.sandbox, "read-only");
    assert.equal(params.approvalPolicy, "never");
    assert.deepEqual(params.environments, []);
    assert.equal(params.config["features.shell_tool"], false);
    assert.equal(params.model, "fixture");
  }
  const turns = rpc.filter(x => x.method === "turn/start");
  assert.deepEqual(turns.map(x => x.params.input[0].text), ["question one", "question two"]);
  assert.ok(turns.every(x => !x.params.outputSchema));
  assert.equal(loadBrokerSession(dir), null);
});

test("Antigravity receives exactly one stdin prompt and returns only the final text and usage", async t => {
  const dir = workspace(t);
  const fixture = join(dir, "agy.mjs");
  writeFileSync(fixture, `
    import assert from "node:assert/strict";
    import { readFileSync } from "node:fs";
    const args = process.argv.slice(2);
    for (const flag of ["--sandbox", "--mode=plan", "--disable-slash-commands", "--input-format=stream-json",
        "--output-format=stream-json", "--model", "fixture"]) assert.ok(args.includes(flag));
    for (const flag of ["--continue", "--conversation", "--json-schema", "question"]) assert.ok(!args.includes(flag));
    assert.equal(process.env.LIBRA_RESPONDER, "1");
    const settings = JSON.parse(args[args.indexOf("--settings") + 1]);
    assert.equal(settings.toolPermission, "strict");
    for (const deny of ["read_file(*)", "write_file(*)", "mcp(*)", "command(*)"])
      assert.ok(settings.permissions.deny.includes(deny));
    assert.deepEqual(JSON.parse(readFileSync(0, "utf8")), {event: "user", message: {content: "question"}});
    console.log(JSON.stringify({ event: "step_update", step_update: {text_delta:"hidden"} }));
    console.log(JSON.stringify({ event: "result", result: {
      status: "SUCCESS", response: "原文答复", usage: {total_tokens: 90}
    }}));
  `);
  const peer = antigravity(dir, "fixture", [process.execPath, fixture]);
  assert.deepEqual(await peer.answer("question", AbortSignal.timeout(5000)), { text: "原文答复", totalTokens: 90 });
});

test("Codex requests interruption of the accepted turn, and a disconnect stays unknown", async t => {
  const dir = workspace(t);
  const previous = process.env;
  process.env = fakeEnvironment(dir);
  t.after(() => { process.env = previous; });
  const peer = codex(dir);
  process.env.FAKE_MODE = "silent";
  await assert.rejects(peer.answer("public", AbortSignal.timeout(1500)), UnknownPeerState);
  process.env.FAKE_MODE = "disconnect";
  await assert.rejects(peer.answer("another", AbortSignal.timeout(5000)), UnknownPeerState);
  const rpc = readFileSync(process.env.FAKE_LOG!, "utf8").trim().split("\n").map(row => JSON.parse(row));
  assert.equal(rpc.filter(x => x.method === "turn/start").length, 2);
  assert.deepEqual(rpc.filter(x => x.method === "turn/interrupt").map(x => x.params), [
    { threadId: "fixture-thread", turnId: "fixture-turn" },
  ]);
});

test("Antigravity needs a completed stream and preserves explicit failures on nonzero exit", async t => {
  const dir = workspace(t);
  const fixture = join(dir, "dropped.mjs");
  writeFileSync(fixture, `
    import { readFileSync } from "node:fs";
    const mode = JSON.parse(readFileSync(0, "utf8")).message.content;
    if (mode === "truncated") console.log('{"event":"result"');
    else if (mode === "dropped") console.log(JSON.stringify({ event: "step_update", step_update: {text_delta: "initial"} }));
    else {
      console.log(JSON.stringify({ event: "result", result: { status:mode, error:"model unavailable" } }));
      process.exitCode = 1;
    }
  `);
  const peer = antigravity(dir, undefined, [process.execPath, fixture]);
  for (const message of ["dropped", "truncated", "WAITING"]) {
    await assert.rejects(peer.answer(message, AbortSignal.timeout(5000)), UnknownPeerState);
  }
  await assert.rejects(peer.answer("ERROR", AbortSignal.timeout(5000)), /model unavailable/);
});
