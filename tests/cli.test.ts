import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { restrictMode, taskMode } from "../packages/cli/team.ts";
import { cli, fakeEnvironment, workspace } from "./fixtures.ts";

test("direct user restrictions narrow the managed task before the owner receives any tools", () => {
  assert.equal(taskMode("auto", "这次由你独立完成架构方案。"), "solo");
  assert.equal(taskMode("auto", "改版，禁止协作。"), "solo");
  assert.equal(taskMode("auto", "评审首版", ["请独立完成"]), "solo");
  assert.equal(taskMode("auto", "本次只评审，不要写代码。"), "review-only");
  assert.equal(taskMode("auto", "请只评审这份方案。"), "review-only");
  assert.equal(taskMode("auto", "请你只评审这份方案。"), "review-only");
  assert.equal(taskMode("auto", "代码可由你独立完成，接口已定。"), "auto");
  assert.equal(taskMode("auto", "请只评审这份方案，不要写代码。"), "review-only");
  assert.equal(taskMode("auto", "本次请仅做评审。"), "review-only");
  assert.equal(taskMode("auto", "请不要协作。"), "solo");
  assert.equal(taskMode("auto", "请先别改代码。"), "advice-only");
  assert.equal(taskMode("auto", "设计新产品，先不要写代码。"), "advice-only");
  assert.equal(taskMode("auto", "核对报告", ["禁止修改任何文件"]), "advice-only");
  assert.equal(restrictMode("advice-only", "auto"), "advice-only");
  assert.equal(restrictMode("review-only", "advice-only"), "review-only");
  assert.equal(taskMode("review-only", "请派发任务。"), "review-only");
  assert.equal(taskMode("solo", "只评审这个方案"), "solo");
  assert.equal(taskMode("auto", "这两个模块可以独立完成，按已定接口实现。"), "auto");
});

test("CLI sends only a validated stdin question and selected excerpts, once across restarts", t => {
  const env = fakeEnvironment(workspace(t));
  const run = (question: object) => spawnSync(process.execPath, [
    cli, "ask", "--from", "antigravity", "--stdin", "--session", "test", "--request", "first",
  ], { input: JSON.stringify(question), encoding: "utf8", env, windowsHide: true, timeout: 8000 });
  const log = { source: "scan.log:2", text: "read=42ms", version: "v1", shareWith: "codex" };
  const question = { message: "耗时在哪个阶段？", constraints: ["只读"], excerpts: [log] };
  assert.equal(run({ ...question, memberId: "codex" }).status, 1);
  assert.match(run({ ...question, excerpts: [{ ...log, shareWith: "another" }] }).stderr, /shareWith/);
  assert.match(run({ ...question, excerpts: [{ ...log, shareWith: "antigravity" }] }).stderr, /not shared/);
  assert.equal(existsSync(env.FAKE_LOG!), false);
  const first = run(question);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout.trim(), "OK");
  const duplicate = run(question);
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.stderr, /未重新派发/);
  const events = readFileSync(env.FAKE_LOG!, "utf8").trim().split("\n").map(line => JSON.parse(line));
  const turns = events.filter(e => e.method === "turn/start");
  assert.equal(turns.length, 1);
  const prompt = turns[0].params.input[0].text;
  assert.match(prompt, /耗时在哪个阶段？.*只读.*scan.log:2.*v1.*read=42ms/);
  assert.doesNotMatch(prompt, /shareWith/);
});

test("explicit team binds the lead, task overrides can only narrow permissions, logs are scoped", t => {
  const dir = workspace(t);
  const env = fakeEnvironment(dir);
  const team = join(dir, "team.json");
  const run = (command: string, from: string, args: string[] = []) => spawnSync(process.execPath,
    [cli, command, "--team", team, "--from", from, "--project", "album", "--session", "s", ...args],
    { encoding: "utf8", env, windowsHide: true, timeout: 8000 });
  writeFileSync(team, JSON.stringify({
    lead: "antigravity", decisions: { algorithm: "codex" }, maxDispatches: 1, codex: { model: "first" },
  }));
  assert.match(run("instructions", "codex").stdout, /负责人是 antigravity.*你是 codex/);
  assert.match(run("instructions", "antigravity").stdout, /algorithm.*codex/);
  assert.match(run("review", "codex", ["--offline", "草案"]).stderr, /Cannot forward/);
  assert.match(run("review", "antigravity", ["--mode", "solo", "草案"]).stderr, /Cannot forward/);
  const first = run("review", "antigravity", ["--model", "switched", "--offline", "--json", "草案"]);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(JSON.parse(first.stdout).peerId, "codex");
  assert.match(run("ask", "antigravity", ["--max-dispatches", "3", "--offline", "问"]).stderr, /budget/);
  const rows = JSON.parse(run("log", "codex").stdout);
  assert.deepEqual(rows.map((row: { status: string }) => row.status), ["rejected", "rejected", "answered", "rejected"]);
  assert.equal(rows[2].requestedModel, "switched");
  assert.equal(rows[2].model, "offline");
  assert.equal(rows[2].source, "test");
  assert.equal(rows[2].input, null);
  assert.equal(rows[2].output, null);
  assert.equal(existsSync(env.FAKE_LOG!), false);
});
