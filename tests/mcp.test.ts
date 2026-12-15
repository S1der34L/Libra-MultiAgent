import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import test, { type TestContext } from "node:test";
import { cli, fakeEnvironment, workspace } from "./fixtures.ts";

async function connect(t: TestContext, env: NodeJS.ProcessEnv, ...args: string[]) {
  const child = spawn(process.execPath, [cli, "mcp", ...args], { env, windowsHide: true, timeout: 10_000 });
  const closed = once(child, "close");
  let errors = "";
  child.stderr.on("data", chunk => { errors += chunk; });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  t.after(async () => {
    child.stdin.end();
    const [status] = await closed;
    assert.equal(status, 0, errors);
  });
  const send = (data: object) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...data }) + "\n");
  async function rpc(id: number, method: string, params: object) {
    send({ id, method, params });
    const line = await lines.next();
    assert.ok(!line.done, errors);
    const response = JSON.parse(line.value);
    assert.equal(response.id, id);
    assert.equal(response.jsonrpc, "2.0");
    return response;
  }
  const init = await rpc(1, "initialize", {
    protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "libra-test", version: "1" },
  });
  assert.equal(init.result.serverInfo.name, "libra");
  send({ method: "notifications/initialized" });
  return Object.assign(rpc, { instructions: init.result.instructions as string | undefined });
}

test("stdio registers read-only tools, protects host fields and dispatches one Codex turn", async t => {
  const dir = workspace(t);
  const env = fakeEnvironment(dir);
  const rpc = await connect(t, env, "--from", "antigravity", "--max-dispatches", "1");
  const list = await rpc(2, "tools/list", {});
  assert.deepEqual(list.result.tools.map((tool: { name: string }) => tool.name), ["ask", "review", "models"]);
  assert.match(rpc.instructions!, /定稿.*主动调用 Libra review/);
  assert.doesNotMatch(rpc.instructions!, /delegate/);
  const { inputSchema } = list.result.tools[0];
  assert.deepEqual(inputSchema.required, ["message"]);
  assert.deepEqual(Object.keys(inputSchema.properties), ["message", "model", "effort"]);
  assert.equal(inputSchema.additionalProperties, false);
  const ask = { name: "ask", arguments: { message: "公开问题" } };
  const invalid = await rpc(3, "tools/call", {
    name: "ask", arguments: { message: "公开问题", memberId: "other", excerpts: [] },
  });
  assert.ok(invalid.error || invalid.result.isError);
  const first = await rpc(4, "tools/call", ask);
  assert.deepEqual(first.result.content[0], { type: "text", text: "OK" });
  assert.match(first.result.content[1].text, /未确认/);
  assert.equal(first.result._meta.peer, "codex");
  const repeat = await rpc(4, "tools/call", ask);
  assert.deepEqual(repeat, first);
  const again = await rpc(5, "tools/call", { ...ask, name: "review" });
  assert.equal(again.result.isError, true);
  assert.match(again.result.content[0].text, /budget exhausted/);
  const log = readFileSync(env.FAKE_LOG!, "utf8").trim().split("\n").map(l => JSON.parse(l));
  assert.equal(log.filter(r => r.method === "turn/start").length, 1);
});

test("a Codex host receives the simulated Antigravity response on its own stdio connection", async t => {
  const rpc = await connect(t, fakeEnvironment(workspace(t)), "--from", "codex", "--offline");
  const answer = await rpc(2, "tools/call", { name: "ask", arguments: { message: "能直接重发吗？" } });
  assert.equal(answer.result._meta.peer, "antigravity");
  assert.equal(answer.result.isError, false);
  assert.match(answer.result.content[0].text, /离线模拟.*不要重发/);
});

test("Codex thread and call IDs isolate concurrent chats and survive a change of transport ID", async t => {
  const env = fakeEnvironment(workspace(t));
  const open = () => connect(t, env, "--from", "codex", "--offline", "--max-dispatches", "1");
  const rpc = await open();
  const call = (threadId: string, callId: string) => ({
    name: "ask", arguments: { message: "公开问题" }, _meta: { threadId, callId, private: "not shared" },
  });
  const first = await rpc(2, "tools/call", call("thread-A", "call-1"));
  assert.equal(first.result.isError, false);
  const replay = await rpc(3, "tools/call", call("thread-A", "call-1"));
  assert.deepEqual(replay.result, first.result);
  const fresh = await rpc(4, "tools/call", call("thread-B", "call-1"));
  assert.equal(fresh.result.isError, false);
  const next = await open();
  const duplicate = await next(5, "tools/call", call("thread-A", "call-1"));
  assert.equal(duplicate.result._meta.status, "unknown");
  const overBudget = await next(6, "tools/call", call("thread-A", "call-2"));
  assert.match(overBudget.result.content[0].text, /budget exhausted/);
});

test("a responder cannot forward work via stdio", async t => {
  const env = { ...fakeEnvironment(workspace(t)), LIBRA_RESPONDER: "1" };
  const rpc = await connect(t, env, "--from", "codex", "--offline");
  const result = await rpc(2, "tools/list", {});
  assert.ok(result.error || result.result.tools.length === 0);
  const call = await rpc(3, "tools/call", { name: "ask", arguments: { message: "loop" } });
  assert.ok(call.error || call.result.isError);
});

test("two stdio processes claiming the same delivery start only one external turn", async t => {
  const env = fakeEnvironment(workspace(t));
  const open = () => connect(t, env, "--from", "antigravity", "--session", "same-session");
  const clients = await Promise.all([open(), open()]);
  const replies = await Promise.all(clients.map(rpc => rpc(2, "tools/call", {
    name: "ask", arguments: { message: "same question" },
  })));
  assert.deepEqual(replies.map(r => r.result._meta.status).sort(), ["answered", "unknown"]);
  const log = readFileSync(env.FAKE_LOG!, "utf8").trim().split("\n").map(line => JSON.parse(line));
  assert.equal(log.filter(item => item.method === "turn/start").length, 1);
});

test("review-only and independent tasks narrow both discovery and execution, including the control group", async t => {
  const env = fakeEnvironment(workspace(t));
  const review = await connect(t, env, "--from", "codex", "--offline", "--mode", "review-only");
  const tools = await review(2, "tools/list", {});
  assert.deepEqual(tools.result.tools.map((item: { name: string }) => item.name), ["review"]);
  assert.doesNotMatch(review.instructions!, /用 ask|delegate/);
  const args = { message: "检查相册初稿" };
  const result = await review(3, "tools/call", { name: "review", arguments: args });
  assert.match(result.result.content[0].text, /相似连拍/);
  assert.equal(result.result._meta.status, "answered");
  assert.ok(result.result._meta.dispatchId);
  const denied = await review(4, "tools/call", { name: "ask", arguments: args });
  assert.ok(denied.error || denied.result.isError);
  const solo = await connect(t, env, "--from", "codex", "--offline", "--mode", "solo");
  const empty = await solo(2, "tools/list", {});
  assert.ok(empty.error || !empty.result.tools.length);
  const baseline = await connect(t, env, "--from", "codex", "--offline", "--tools-only");
  assert.equal(baseline.instructions, undefined);
  assert.equal((await baseline(2, "tools/list", {})).result.tools.length, 2);
});

test("ordinary MCP exposes synchronous development only with an explicit grant and binds identity outside the arguments", async t => {
  const dir = workspace(t);
  const file = join(dir, "team.json");
  const env: NodeJS.ProcessEnv = { ...process.env, LIBRA_HOME: dir };
  delete env.CODEX_THREAD_ID;
  writeFileSync(file, JSON.stringify({ dispatchers: ["codex"], antigravity: { workspace: dir } }));
  const args = ["--from", "codex", "--team", file, "--project", dir];
  const rpc = await connect(t, env, ...args);
  const list = await rpc(2, "tools/list", {});
  assert.deepEqual(list.result.tools.map((item: { name: string }) => item.name), ["ask", "review", "delegate", "models"]);
  assert.match(rpc.instructions!, /同步委派/);
  assert.doesNotMatch(rpc.instructions!, /接单后继续|只允许交付文字/);
  const schema = list.result.tools[2].inputSchema;
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(Object.keys(schema.properties).sort(),
    ["acceptance", "constraints", "deliverable", "dependencies", "effort", "message", "model"]);
  const task = { name: "delegate", arguments: { message: "检查任务" } };
  const missing = await rpc(3, "tools/call", task);
  assert.equal(missing.result.isError, true);
  assert.match(missing.result.content[0].text, /threadId/);
  const escape = await rpc(4, "tools/call", {
    ...task, arguments: { ...task.arguments, workspace: dir }, _meta: { threadId: "owner", callId: "a" },
  });
  assert.ok(escape.error || escape.result.isError);
  const denied = await rpc(5, "tools/call", {
    ...task, arguments: { message: "请只评审此任务", effort: "x" }, _meta: { threadId: "owner", callId: "b" },
  });
  assert.match(denied.result.content[0].text, /Delegation requires/);
  const restricted = await connect(t, env, ...args, "--mode", "advice-only");
  const tools = await restricted(2, "tools/list", {});
  assert.ok(!tools.result.tools.some((item: { name: string }) => item.name === "delegate"));
});

test("Antigravity review uses one independent Codex turn with no owner instructions and a stable receipt", async t => {
  const env = fakeEnvironment(workspace(t));
  const rpc = await connect(t, env, "--from", "antigravity", "--model", "fixture");
  const req = { name: "review", arguments: { message: "初稿按画面相似度去重" },
    _meta: { "antigravity.google/conversation_id": "agy-A", progressToken: "call-A" } };
  const review = await rpc(2, "tools/call", req);
  assert.equal(review.result._meta.model, "fixture");
  assert.deepEqual(review.result._meta.selection.requested, { model: "fixture" });
  assert.deepEqual(review.result._meta.selection.launched, { model: "fixture", effort: "low" });
  assert.deepEqual(review.result._meta.selection.confirmed, { model: "fixture", effort: null });
  assert.deepEqual((await rpc(3, "tools/call", req)).result, review.result);
  const turns = readFileSync(env.FAKE_LOG!, "utf8").trim().split("\n").map(l => JSON.parse(l))
    .filter(e => e.method === "turn/start");
  assert.equal(turns.length, 1);
  const prompt = turns[0].params.input[0].text;
  assert.match(prompt, /独立的只读评审者/);
  assert.match(prompt, /依据.*替代方案/);
  assert.match(prompt, /初稿按画面相似度去重/);
  assert.doesNotMatch(prompt, /Libra 团队|call-A|agy-A|你负责规划/);
});
