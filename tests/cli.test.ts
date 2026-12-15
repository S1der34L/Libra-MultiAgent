import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { cli, fakeEnvironment, workspace } from "./fixtures.ts";

test("CLI sends only a validated stdin question and selected excerpts, once across restarts", t => {
  const env = fakeEnvironment(workspace(t));
  const run = (question: object) => spawnSync(process.execPath, [
    cli, "ask", "--from", "antigravity", "--stdin", "--session", "test", "--request", "first",
  ], { input: JSON.stringify(question), encoding: "utf8", env, windowsHide: true, timeout: 8000 });
  const log = { source: "scan.log:2", text: "read=42ms", version: "v1", shareWith: "codex" };
  const question = { message: "耗时在哪个阶段？", constraints: ["只读"], excerpts: [log] };
  assert.equal(run({ ...question, memberId: "codex" }).status, 1);
  assert.match(run({ ...question, excerpts: [{ ...log, shareWith: "another" }] }).stderr, /not shared/);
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
