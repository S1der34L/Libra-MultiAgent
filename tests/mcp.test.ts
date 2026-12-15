import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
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
  return rpc;
}

test("stdio exposes only ask(message), protects host fields and dispatches one Codex turn", async t => {
  const dir = workspace(t);
  const env = fakeEnvironment(dir);
  const rpc = await connect(t, env, "--from", "antigravity", "--max-dispatches", "1");
  const list = await rpc(2, "tools/list", {});
  assert.deepEqual(list.result.tools.map((tool: { name: string }) => tool.name), ["ask"]);
  const { inputSchema } = list.result.tools[0];
  assert.deepEqual(inputSchema.required, ["message"]);
  assert.deepEqual(Object.keys(inputSchema.properties), ["message"]);
  assert.equal(inputSchema.additionalProperties, false);
  const ask = { name: "ask", arguments: { message: "公开问题" } };
  const invalid = await rpc(3, "tools/call", {
    name: "ask", arguments: { message: "公开问题", memberId: "other", excerpts: [] },
  });
  assert.ok(invalid.error || invalid.result.isError);
  const first = await rpc(4, "tools/call", ask);
  assert.deepEqual(first.result.content, [{ type: "text", text: "OK" }]);
  assert.equal(first.result._meta.peer, "codex");
  const repeat = await rpc(4, "tools/call", ask);
  assert.deepEqual(repeat, first);
  const again = await rpc(5, "tools/call", ask);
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
