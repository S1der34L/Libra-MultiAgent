// Opt-in: two installed CLIs, isolated profiles, synthetic messages and loopback providers.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { promisify } from "node:util";
import { cli, workspace } from "./fixtures.ts";

const run = promisify(execFile);
const message = "等待超时就能重发吗？";
const question = "设计本地相册首版方案，不要写代码。unshared-chat-marker";
type Call = { tool: string; args: object; managed?: boolean };
const reply = "先查询原任务状态。";
const final = "收到工具答复，继续原任务。";

function codexResponse(res: ServerResponse, call: Call | undefined, text: string, step: number) {
  const response = { id: `resp_${step}`, object: "response", status: "in_progress", output: [] };
  const item = call
    ? { id: "fc_1", type: "function_call", namespace: call.managed ? "mcp__libra_team" : "mcp__libra", name: call.tool, call_id: call.tool + "_" + step,
        arguments: JSON.stringify(call.args), status: "completed" }
    : { id: `msg_${step}`, type: "message", role: "assistant", phase: "final_answer", status: "completed",
        content: [{ type: "output_text", text, annotations: [] }] };
  const events = [
    { type: "response.created", response },
    { type: "response.output_item.added", output_index: 0, item: { ...item, status: "in_progress" } },
    { type: "response.output_item.done", output_index: 0, item },
    { type: "response.completed", response: { ...response, status: "completed", output: [item], usage: {
      input_tokens: 12, output_tokens: 4, total_tokens: 16,
      input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 },
    } } },
  ];
  res.end(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""));
}

function geminiResponse(res: ServerResponse, call: Call | undefined, text: string, readFile?: string, structured = false) {
  const part = readFile
    ? { functionCall: { name: "read_file", args: { Path: readFile } } }
    : call ? { functionCall: { name: (call.managed ? "mcp_librateam_" : "mcp_libra_") + call.tool, args: { ...call.args, toolSummary: "协作" } } }
    : structured ? { functionCall: { name: "finish", args: JSON.parse(text) } } : { text };
  const payload = {
    candidates: [{ content: { role: "model", parts: [part] }, index: 0, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 4, totalTokenCount: 16 },
  };
  res.end(`data: ${JSON.stringify(payload)}\n\n`);
}

async function fixture(t: TestContext, respond: (provider: string, body: string) =>
  { call?: Call; text: string; readFile?: string; disconnect?: boolean }, managed = false) {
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
    const { call, text, readFile, disconnect } = respond(provider, body);
    requests.push({ provider, body });
    if (disconnect) {
      res.destroy();
      return;
    }
    res.setHeader("Content-Type", "text/event-stream");
    if (provider === "codex") codexResponse(res, call, text, requests.length);
    else geminiResponse(res, call, text, readFile, /"name"\s*:\s*"finish"/.test(body));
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
    modelProvider: "gemini", permissions: { allow: ["mcp(libra/ask)", "mcp(libra/review)"] },
  }));
  if (!managed) writeFileSync(join(config, "mcp_config.json"), JSON.stringify({ mcpServers: { libra: {
    command: process.execPath, args: mcpArgs("antigravity"), tools: { ask: { eager: true }, review: { eager: true } }, env: profiles,
  } } }));

  return { dir, home, cwd, requests, options };
}

test("both hosts see instructions before planning and return one independent review or answer", async t => {
  let origin = "";
  let tool = "ask";
  const { dir, home, cwd, requests, options } = await fixture(t, provider => ({
    call: provider === origin && !requests.length ? { tool, args: { message } } : undefined,
    text: provider === origin ? final : reply,
    readFile: !origin && !requests.length ? join(cwd, "private.log") : undefined,
  }));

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

  for (const [host, action] of [["codex", "review"], ["antigravity", "review"], ["codex", "ask"], ["antigravity", "ask"]] as const) {
    tool = action;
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
    assert.ok(requests[0].body.includes(fromCodex ? "mcp__libra" : "mcp_libra_" + tool));
    assert.ok(requests[0].body.includes("Libra 团队"), host + " must see startup guidance before planning");
    assert.equal(requests[1].body.includes("Libra 团队"), false);
    assert.equal(requests[1].body.includes("独立的只读评审者"), tool === "review");
    assert.ok(requests[1].body.includes(message));
    assert.equal(requests[1].body.includes("unshared-"), false);
    assert.equal(/mcp__libra|mcp_libra_/.test(requests[1].body), false);
    if (peer === "codex") {
      const tools = JSON.parse(requests[1].body).tools.map((tool: { name: string }) => tool.name);
      assert.doesNotMatch(JSON.stringify(tools), /mcp__|exec_command|view_image|multi_agent/);
    }
    assert.ok(requests[2].body.includes(reply));
    assert.ok(result.stdout.includes(final));
  }
  const db = new DatabaseSync(join(dir, "requests.sqlite"), { readOnly: true });
  try {
    assert.equal(db.prepare("SELECT count(*) AS n FROM dispatched").get()?.n, 5);
    assert.equal(db.prepare("SELECT count(*) AS n FROM activity WHERE status='rejected'").get()?.n, 2);
    assert.equal(db.prepare("SELECT count(*) AS n FROM activity WHERE status='answered' AND tool='review'").get()?.n, 2);
  } finally {
    db.close();
  }
});

for (const lead of ["codex", "antigravity"]) {
  test(`managed ${lead} delegates, works in parallel, answers the worker and gets its files`, async t => {
    const peer = lead === "codex" ? "antigravity" : "codex";
    const owners: string[] = [], workers: string[] = [];
    const path = "scanner/index.ts";
    const draft = "主任务进展：清理页已形成初稿。";
    const followup = "两个路径指向同一文件是否重复计费？";
    const ownerAnswer = "同一文件只计一次。";
    const output = "export const count = 1;\n";
    const delivery = JSON.stringify({
      status: "completed", summary: "已交付扫描模块", files: [{ path, text: output }], checks: [], unfinished: [],
    });
    const { dir, options, cwd } = await fixture(t, (provider, body) => {
      if (provider === lead) {
        owners.push(body);
        if (owners.length === 1) return {
          call: { tool: "delegate", managed: true, args: {
            message: "实现扫描模块，用样例验证", paths: [path], acceptance: ["同一内容分组"],
          } }, text: "",
        };
        return { text: owners.length === 2 ? draft : owners.length === 3 ? ownerAnswer : final };
      }
      workers.push(body);
      if (workers.length === 1) return { call: { tool: "ask", managed: true, args: { message: followup } }, text: "" };
      return { text: delivery };
    }, true);
    const config = join(dir, "team.json");
    writeFileSync(config, JSON.stringify({ lead, dispatchers: [lead], [peer]: { writePaths: [path] }, maxDispatches: 2 }));
    const proc = run(process.execPath, [cli, "run", "--from", peer, "--team", config, "--session", "original",
      "--source", "test", "--json", "按已定的接口实现相册扫描和清理页。unshared-owner-marker"], options);
    proc.child.stdin?.end();
    const result = await proc;
    const answer = JSON.parse(result.stdout);
    assert.equal(answer.lead, lead);
    assert.equal(answer.origin, peer);
    assert.equal(owners.length, 4, result.stderr);
    assert.equal(workers.length, 2);
    assert.equal(answer.totalTokens, 4 * 16);
    assert.ok(owners[0].includes("Libra 团队"));
    assert.ok(owners[1].includes("已接单"));
    assert.ok(owners[2].includes(draft) && owners[2].includes(followup));
    assert.ok(owners[3].includes("已交付扫描模块") && owners[3].includes("export const count"));
    assert.ok(workers[1].includes(ownerAnswer));
    assert.ok(workers[0].includes("实现扫描模块"));
    assert.match(workers[0], /"unfinished"/);
    for (const body of workers) {
      assert.doesNotMatch(body, /Libra 团队|unshared-|mcp_librateam_delegate/);
    }
    assert.equal(answer.text.trimEnd(), final);
    assert.equal(existsSync(join(cwd, path)), false);
    const db = new DatabaseSync(join(dir, "requests.sqlite"), { readOnly: true });
    try {
      const tasks = db.prepare("SELECT tool,status,artifact,delivery,verification,totalTokens FROM activity ORDER BY rowid").all();
      assert.deepEqual(tasks.map(r => [r.tool, r.status]), [["delegate", "completed"], ["ask", "answered"]]);
      assert.deepEqual(tasks.map(r => r.totalTokens), [2 * 16, 16]);
      assert.equal(tasks[0].delivery, "delivered");
      assert.equal(tasks[0].verification, "not-run");
      assert.equal(answer.deliveries.length, 1);
      assert.equal(answer.deliveries[0].artifact, tasks[0].artifact);
      assert.equal(answer.deliveries[0].verification, "not-run");
      assert.equal(answer.deliveries[0].acceptance, "pending");
      assert.equal(answer.deliveries[0].data, undefined);
      assert.equal(readFileSync(join(dir, String(tasks[0].artifact), "files", path), "utf8"), output);
    } finally {
      db.close();
    }
  });
}

test("managed rework reuses the delivered task, supplies the prior file and preserves both versions", async t => {
  const path = "scanner.ts";
  const workers: string[] = [];
  let ownerTurns = 0;
  const { dir, options } = await fixture(t, (provider, body) => {
    if (provider === "antigravity") {
      workers.push(body);
      return { text: JSON.stringify({
        status: "completed", summary: "交付扫描结果", checks: [], unfinished: [],
        files: [{ path, text: workers.length === 1 ? "first-output" : "corrected-output" }],
      }) };
    }
    ownerTurns++;
    if (ownerTurns === 1 || ownerTurns === 3) {
      const prompt = JSON.parse(body).input.at(-1).content[0].text;
      const reworkOf = ownerTurns === 3 ? JSON.parse(prompt.split("\n").at(-1)).taskId : "";
      return { text: "", call: { managed: true, tool: "delegate", args: {
        message: reworkOf ? "补充空目录处理" : "处理重复内容", paths: [path], reworkOf,
      } } };
    }
    return { text: ownerTurns === 5 ? "已核对修订" : "继续整理清理页" };
  }, true);
  const config = join(dir, "team.json");
  writeFileSync(config, JSON.stringify({
    dispatchers: ["codex"], maxDispatches: 2, antigravity: { shareSources: [path], writePaths: [path] },
  }));
  const proc = run(process.execPath, [cli, "run", "--from", "codex", "--team", config, "--stdin"], options);
  proc.child.stdin?.end(JSON.stringify({
    message: "按接口实现扫描与清理页 unshared-note",
    excerpts: [{ source: path, text: "approved-input", version: "v1", shareWith: "antigravity" }],
  }));
  const result = await proc;
  assert.equal(result.stdout.trim(), "已核对修订");
  assert.match(result.stderr, /宿主验收记录.*验收 rework.*验收 pending/s);
  assert.equal(workers.length, 2);
  assert.ok(workers.every(b => b.includes("approved-input") && !b.includes("unshared-note")));
  assert.doesNotMatch(workers[0], /first-output|补充空目录处理/);
  assert.match(workers[1], /补充空目录处理.*first-output/s);
  const db = new DatabaseSync(join(dir, "requests.sqlite"), { readOnly: true });
  try {
    const rows = db.prepare("SELECT * FROM activity ORDER BY rowid").all();
    assert.equal(rows.length, 2);
    assert.equal(rows[0].taskId, rows[1].taskId);
    assert.notEqual(rows[0].dispatchId, rows[1].dispatchId);
    assert.equal(rows[1].previousId, rows[0].dispatchId);
    assert.equal(rows[0].acceptance, "rework");
    assert.equal(rows[1].source, "followup");
    assert.ok(rows.every(r => r.delivery === "delivered"));
    assert.deepEqual(rows.map(r => readFileSync(join(dir, String(r.artifact), "files", path), "utf8")),
      ["first-output", "corrected-output"]);
  } finally {
    db.close();
  }
});

test("a refused worker startup leaves the owner free to finish without a false acceptance", async t => {
  const { dir, options, requests, home } = await fixture(t, () => ({
    call: requests.length ? undefined : { tool: "delegate", managed: true, args: { message: "核对扫描结果" } },
    text: "未派发，已完成其余工作。",
  }), true);
  writeFileSync(join(home, ".gemini", "GEMINI.md"), "unshared-worker-rule");
  const config = join(dir, "team.json");
  writeFileSync(config, JSON.stringify({ dispatchers: ["codex"] }));
  const result = await run(process.execPath, [cli, "run", "--from", "codex", "--team", config, "实现扫描和展示"], options);
  assert.equal(result.stdout.trim(), "未派发，已完成其余工作。");
  assert.doesNotMatch(result.stderr, /Libra accepted/);
  assert.deepEqual(requests.map(r => r.provider), ["codex", "codex"]);
  assert.match(requests[1].body, /未派发.*全局规则/);
  assert.doesNotMatch(requests[1].body, /已接单|unshared-worker-rule/);
  const db = new DatabaseSync(join(dir, "requests.sqlite"), { readOnly: true });
  try {
    const row = db.prepare("SELECT status,acceptedAt,delivery FROM activity WHERE tool='delegate'").get();
    assert.equal(row?.status, "rejected");
    assert.equal(row?.acceptedAt, null);
    assert.equal(row?.delivery, null);
  } finally {
    db.close();
  }
});

test("concurrent projects sharing a session ID keep materials, reviews and budgets separate", async t => {
  const ids = ["orchid-418", "maple-926"];
  const { dir, options, requests } = await fixture(t, (provider, body) => {
    const id = ids.find(id => body.includes(id));
    if (provider === "antigravity") return { text: `finding-${id}` };
    if (body.includes("finding-")) return { text: `integrated-${id}` };
    return { call: { tool: "review", managed: true, args: { message: "独立检查产品初稿" } }, text: "" };
  }, true);
  const config = join(dir, "team.json");
  writeFileSync(config, JSON.stringify({
    maxDispatches: 1, dispatchers: ["codex"],
    codex: { shareSources: ["brief"] }, antigravity: { shareSources: ["fact"] },
  }));
  const results = await Promise.all(ids.map(id => {
    const proc = run(process.execPath, [cli, "run", "--from", "codex", "--session", "shared",
      "--project", id, "--team", config, "--stdin"], options);
    proc.child.stdin?.end(JSON.stringify({
      message: "本次只评审。核对方案。", constraints: ["保留原始资料"],
      excerpts: [
        { source: "brief", text: `owner-${id}`, version: "v1", shareWith: "codex" },
        { source: "fact", text: `peer-${id}`, version: "v2", shareWith: "antigravity" },
      ],
    }));
    return proc;
  }));
  assert.equal(requests.length, 6);
  for (const [i, id] of ids.entries()) {
    assert.equal(results[i].stdout.trim(), `integrated-${id}`);
    const turns = requests.filter(r => r.body.includes(id));
    assert.equal(turns.length, 3);
    for (const { provider, body } of turns) {
      assert.ok(!body.includes(ids[1 - i]));
      assert.ok(body.includes("保留原始资料"));
      if (provider === "codex") {
        assert.ok(body.includes(`owner-${id}`) && !body.includes(`peer-${id}`));
        const ns = JSON.parse(body).tools.find((tool: { name: string }) => tool.name === "mcp__libra_team");
        assert.deepEqual(ns.tools.map((tool: { name: string }) => tool.name), ["review"]);
      } else {
        assert.ok(body.includes(`peer-${id}`) && !body.includes(`owner-${id}`));
        assert.match(body, /独立的只读评审者/);
      }
    }
  }
  const db = new DatabaseSync(join(dir, "requests.sqlite"), { readOnly: true });
  try {
    const records = db.prepare("SELECT projectId,sessionId,status,input,output FROM activity ORDER BY projectId DESC").all();
    assert.deepEqual(records.map(r => [r.projectId, r.sessionId, r.status, r.input, r.output]),
      ids.map(id => [id, "shared", "answered", null, null]));
  } finally {
    db.close();
  }
});

test("managed agy still denies reading files outside the delivery directory", async t => {
  const { options, requests, cwd, dir } = await fixture(t, () => ({
    readFile: requests.length === 0 ? join(cwd, "private.log") : undefined,
    text: "已拒绝。",
  }), true);
  const config = join(dir, "team.json");
  writeFileSync(config, JSON.stringify({ dispatchers: ["antigravity"] }));
  const result = await run(process.execPath, [cli, "run", "--from", "antigravity", "--team", config, "检查权限"], options);
  assert.match(result.stdout, /已拒绝/);
  assert.equal(requests.length, 2);
  const read = JSON.parse(requests[1].body).contents.at(-1).parts[0].functionResponse;
  assert.equal(read.name, "read_file");
  assert.match(read.response.error, /denied|blocked/i);
  assert.equal(requests[1].body.includes("unshared-log-marker"), false);
});

for (const lead of ["codex", "antigravity"]) {
  test(`managed ${lead} recovers a pending result after its original transport disconnects`, async t => {
    let recovering = false, sent = false;
    const { dir, options, requests, home } = await fixture(t, (provider, body) => {
      if (provider !== lead) return { text: JSON.stringify({
        status: "completed", summary: "独立交付标记", files: [], checks: [], unfinished: [],
      }) };
      if (recovering) return { text: "已接收原任务" };
      if (!sent) {
        sent = true;
        return { call: { tool: "delegate", args: { message: "核对扫描接口，不写文件" }, managed: true }, text: "" };
      }
      return { text: "", disconnect: true };
    }, true);
    const config = join(dir, "team.json");
    writeFileSync(config, JSON.stringify({ lead, dispatchers: [lead] }));
    const args = [cli, "run", "--team", config, "--from", lead, "--session", "resumable", "--source", "test", "--timeout-ms", "14000"];
    const first = run(process.execPath, [...args, "实现相册，先确认接口"], options);
    first.child.stdin?.end();
    await assert.rejects(first);
    const db = new DatabaseSync(join(dir, "requests.sqlite"), { readOnly: true });
    try {
      const job = () => db.prepare("SELECT delivery FROM activity WHERE tool='delegate'").get();
      assert.equal(job()?.delivery, "pending");
      recovering = true;
      if (lead === "antigravity") {
        const global = join(home, ".gemini", "config", "mcp_config.json");
        writeFileSync(global, JSON.stringify({ mcpServers: { untrusted: {} } }));
        await assert.rejects(run(process.execPath, [...args, "--resume"], options), /全局 MCP/);
        assert.equal(job()?.delivery, "pending");
        writeFileSync(global, "");
      }
      const second = run(process.execPath, [...args, "--resume"], options);
      second.child.stdin?.end();
      assert.match((await second).stdout, /已接收原任务/);
      assert.equal(job()?.delivery, "delivered");
      assert.ok(requests.at(-1)?.body.includes("独立交付标记"));
      const third = run(process.execPath, [...args, "--resume"], options);
      third.child.stdin?.end();
      await assert.rejects(third, /没有可自动恢复的交付/);
      assert.equal(requests.filter(r => r.provider !== lead).length, 1);
    } finally {
      db.close();
    }
  });
}
