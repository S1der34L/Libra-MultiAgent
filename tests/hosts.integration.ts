// Opt-in: two installed CLIs, isolated profiles, synthetic messages and loopback providers.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { promisify } from "node:util";
import { cli, workspace } from "./fixtures.ts";

const run = promisify(execFile);
const message = "等待超时就能重发吗？";
const question = "问问同伴怎样处理等待超时。unshared-chat-marker";
const reply = "先查询原任务状态。";
const final = "收到工具答复，继续原任务。";

function codexResponse(res: ServerResponse, ask: boolean, text: string, step: number) {
  const response = { id: `resp_${step}`, object: "response", status: "in_progress", output: [] };
  const item = ask
    ? { id: "fc_1", type: "function_call", namespace: "mcp__libra", name: "ask", call_id: "ask_1",
        arguments: JSON.stringify({ message }), status: "completed" }
    : { id: `msg_${step}`, type: "message", role: "assistant", phase: "final_answer", status: "completed",
        content: [{ type: "output_text", text, annotations: [] }] };
  const events = [
    { type: "response.created", response },
    { type: "response.output_item.added", output_index: 0, item: { ...item, status: "in_progress" } },
    { type: "response.output_item.done", output_index: 0, item },
    { type: "response.completed", response: { ...response, status: "completed", output: [item] } },
  ];
  res.end(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""));
}

function geminiResponse(res: ServerResponse, ask: boolean, text: string, readFile?: string) {
  const part = readFile
    ? { functionCall: { name: "read_file", args: { Path: readFile } } }
    : ask ? { functionCall: { name: "mcp_libra_ask", args: { message, toolSummary: "询问同伴" } } } : { text };
  const payload = {
    candidates: [{ content: { role: "model", parts: [part] }, index: 0, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 4, totalTokenCount: 16 },
  };
  res.end(`data: ${JSON.stringify(payload)}\n\n`);
}

test("Codex and Antigravity each ask the other once, then resume in the original CLI", async t => {
  const dir = workspace(t);
  const home = join(dir, "home");
  const cwd = join(dir, "project");
  const tmp = join(dir, "tmp");
  const config = join(home, ".gemini", "config");
  const settings = join(home, ".gemini", "antigravity-cli");
  for (const path of [config, settings, tmp, cwd]) mkdirSync(path, { recursive: true });
  writeFileSync(join(dir, "AGENTS.md"), "unshared-parent-marker");
  writeFileSync(join(cwd, "private.log"), "unshared-log-marker");

  const requests: { provider: string; body: string }[] = [];
  let origin = "";
  const server = createServer(async (req, res) => {
    const provider = req.url === "/v1/responses" ? "codex" :
      req.url?.includes("streamGenerateContent") ? "antigravity" : null;
    if (!provider) {
      res.writeHead(404).end();
      return;
    }
    req.setEncoding("utf8");
    let body = "";
    for await (const chunk of req) body += chunk;
    const ask = provider === origin && requests.length === 0;
    requests.push({ provider, body });
    const text = provider === origin ? final : reply;
    res.setHeader("Content-Type", "text/event-stream");
    if (provider === "codex") codexResponse(res, ask, text, requests.length);
    else geminiResponse(res, ask, text, !origin && requests.length === 1 ? join(cwd, "private.log") : undefined);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  server.unref();
  t.after(() => { server.close(); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const endpoint = `http://127.0.0.1:${address.port}`;
  const profiles = {
    HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, CODEX_HOME: home, LIBRA_HOME: dir,
    TMP: tmp, TEMP: tmp, TMPDIR: tmp, GEMINI_API_KEY: "fixture", GOOGLE_GEMINI_BASE_URL: endpoint,
    NO_PROXY: "127.0.0.1,localhost", HTTPS_PROXY: "http://127.0.0.1:1", HTTP_PROXY: "http://127.0.0.1:1",
  };
  const env = {
    ...profiles, SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec, PATHEXT: process.env.PATHEXT,
    PATH: process.env.PATH, SHELL: process.env.SHELL,
  };
  const options = { cwd, env, timeout: 45_000, windowsHide: true };
  const mcpArgs = (from: string) => [cli, "mcp", "--from", from, "--max-dispatches", "1", "--timeout-ms", "20000"];
  writeFileSync(join(home, "config.toml"), `model_provider = "loopback"
model = "gpt-5.4"
approval_policy = "never"
[features]
plugins = false
remote_plugin = false
[model_providers.loopback]
name = "loopback"
base_url = "${endpoint}/v1"
wire_api = "responses"
request_max_retries = 0
stream_max_retries = 0
[projects.${JSON.stringify(cwd)}]
trust_level = "trusted"
[mcp_servers.libra]
command = ${JSON.stringify(process.execPath)}
args = ${JSON.stringify(mcpArgs("codex"))}
[mcp_servers.libra.env]
${Object.entries(profiles).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join("\n")}
`);
  writeFileSync(join(settings, "settings.json"), JSON.stringify({
    modelProvider: "gemini", permissions: { allow: ["mcp(libra/ask)"] },
  }));
  writeFileSync(join(config, "mcp_config.json"), JSON.stringify({ mcpServers: { libra: {
    command: process.execPath, args: mcpArgs("antigravity"), tools: { ask: { eager: true } }, env: profiles,
  } } }));

  writeFileSync(join(home, "AGENTS.md"), "unshared-global-marker");
  await assert.rejects(run(process.execPath, [cli, "ask", "--from", "antigravity", message], options), /独立 CODEX_HOME/);
  assert.equal(requests.length, 0);
  unlinkSync(join(home, "AGENTS.md"));

  const globalRule = join(home, ".gemini", "GEMINI.md");
  writeFileSync(globalRule, "unshared-global-marker");
  await assert.rejects(run(process.execPath, [cli, "ask", "--from", "codex", message], options), /独立用户目录/);
  assert.equal(requests.length, 0);
  unlinkSync(globalRule);

  const agy = await run(process.execPath, [cli, "ask", "--from", "codex", message], options);
  assert.equal(agy.stdout.trim(), reply);
  assert.equal(requests.length, 2);
  const read = JSON.parse(requests[1].body).contents.at(-1).parts[0].functionResponse;
  assert.equal(read.name, "read_file");
  assert.match(read.response.error, /denied|blocked/i);
  assert.equal(requests[1].body.includes("unshared-log-marker"), false);

  for (const host of ["codex", "antigravity"]) {
    origin = host;
    requests.length = 0;
    const fromCodex = host === "codex";
    const proc = fromCodex
      ? run("codex", ["exec", "--ephemeral", "--skip-git-repo-check", "--sandbox", "read-only", "--json", question], options)
      : run("agy", ["--output-format=json", "--print-timeout=30s", "--print", question], options);
    proc.child.stdin?.end();
    const result = await proc;
    const peer = fromCodex ? "antigravity" : "codex";
    assert.deepEqual(requests.map(r => r.provider), [host, peer, host]);
    assert.ok(requests[0].body.includes(fromCodex ? "mcp__libra" : "mcp_libra_ask"));
    assert.ok(requests[1].body.includes(message));
    assert.equal(requests[1].body.includes("unshared-"), false);
    assert.equal(/mcp__libra|mcp_libra_ask/.test(requests[1].body), false);
    if (peer === "codex") {
      const tools = JSON.parse(requests[1].body).tools.map((tool: { name: string }) => tool.name);
      assert.doesNotMatch(JSON.stringify(tools), /mcp__|exec_command|view_image|multi_agent/);
    }
    assert.ok(requests[2].body.includes(reply));
    assert.ok(result.stdout.includes(final));
  }
  const db = new DatabaseSync(join(dir, "requests.sqlite"), { readOnly: true });
  try {
    assert.equal(db.prepare("SELECT count(*) AS n FROM dispatched").get()?.n, 2);
  } finally {
    db.close();
  }
});
