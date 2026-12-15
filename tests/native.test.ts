import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { observeStep } from "../adapters/antigravity/index.ts";
import { modelArgs, parseModels, resolveAntigravity } from "../adapters/antigravity/models.ts";
import { resolveCodex } from "../adapters/codex/index.ts";
import { canDevelop, delegate } from "../packages/cli/delegate.ts";
import { activity, receipts } from "../packages/cli/receipts.ts";
import { teamSchema } from "../packages/cli/team.ts";
import { authorizedRoot, observeWorkspace } from "../packages/cli/workspace.ts";
import { selectModel, type AskHost, type Execution } from "../packages/protocol/index.ts";
import { workspace } from "./fixtures.ts";

test("a native grant requires the authorized owner and exact project, independent of model choice", async t => {
  const state = workspace(t);
  const root = join(state, "project");
  mkdirSync(root);
  const host: AskHost = { memberId: "codex", projectId: root, sessionId: "owner", role: "owner" };
  const grant = { dispatchers: ["codex"], antigravity: { workspace: root } };
  const team = teamSchema.parse(grant);
  assert.equal(canDevelop(host, team), true);
  assert.equal(canDevelop(host, teamSchema.parse({ antigravity: grant.antigravity })), false);
  assert.equal(canDevelop(host, teamSchema.parse({ dispatchers: ["codex"], antigravity: { writePaths: ["one"] } })), false);
  assert.throws(() => teamSchema.parse({ antigravity: { workspace: "." } }), /absolute/);
  assert.throws(() => teamSchema.parse({ antigravity: { workspace: root, writePaths: ["one"] } }), /writePaths/);
  assert.throws(() => authorizedRoot(root, state), /must match/);
  for (const change of [
    { role: "responder" }, { role: "worker" }, { mode: "solo" }, { mode: "advice-only" },
    { mode: "review-only" }, { lead: "antigravity" }, { maxDispatches: 0 },
  ] as const) assert.equal(canDevelop({ ...host, ...change, peerModel: "selected" }, team), false);

  const ctx = { host, state, team, origin: "codex" as const, journal: receipts(state, host) };
  const input = { message: "只评审，不要写代码。", requestId: "r1", effort: "custom" };
  await assert.rejects(delegate(ctx, input), /Delegation requires/);
  await assert.rejects(delegate(ctx, { ...input, message: "做子任务", constraints: ["独立完成"] }), /Delegation requires/);
  await assert.rejects(delegate(ctx, { ...input, message: "做子任务", paths: ["x"] }), /isolated/);
  await assert.rejects(delegate(ctx, { ...input, message: "做子任务", excerpts: [
    { source: "x", text: "private", version: "1", shareWith: "codex" },
  ] }), /not shared/);
  const small = { ...host, maxBytes: 60 };
  await assert.rejects(delegate({ ...ctx, host: small }, { ...input, message: "做子任务", acceptance: ["长".repeat(60)] }), /budget/);
  const rows = activity(state, root);
  assert.equal(rows.length, 5);
  assert.ok(rows.every(r => r.status === "rejected" && !r.input && !r.acceptedAt && !r.output));
  assert.equal(existsSync(join(state, "tasks")), false);
});

test("native diff starts at actual staged, unstaged and untracked input and leaves the user's index and objects unchanged", async t => {
  const cwd = workspace(t);
  const git = (...args: string[]) => execFileSync("git", args, { cwd, windowsHide: true, encoding: "utf8" });
  const write = (name: string, value: string) => writeFileSync(join(cwd, name), value + "\n");
  git("init", "--quiet", "--template=");
  git("config", "core.autocrlf", "false");
  write(".gitignore", "*.ignored");
  write("existing", "committed");
  write("remove", "remove this");
  git("add", ".");
  git("-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgSign=false", "commit", "-qm", "base");
  write("existing", "staged");
  git("add", "existing");
  write("existing", "user input");
  write("new with space", "not in index");
  write("unrelated", "keep");
  write("private.ignored", "secret");
  const index = join(cwd, ".git/index");
  const before = readFileSync(index);
  const objects = git("count-objects", "-v");
  const state = join(cwd, "local state");
  const dir = join(state, "tasks", "one");
  const observed = await observeWorkspace(cwd, state, dir, async () => {
    assert.equal(readFileSync(join(cwd, "existing"), "utf8"), "user input\n");
    write("existing", "changed");
    write("new with space", "changed as well");
    write("added", "new file");
    write("private.ignored", "ignored change");
    write("local state/log", "internal");
    unlinkSync(join(cwd, "remove"));
  });
  assert.deepEqual(observed.files, ["added", "existing", "new with space", "remove"]);
  assert.deepEqual(observed.existingChanges, ["existing", "new with space"]);
  const patch = readFileSync(observed.diff!, "utf8");
  assert.match(patch, /-user input\n\+changed/);
  assert.match(patch, /-not in index\n\+changed as well/);
  assert.doesNotMatch(patch, /staged|committed|secret|ignored change|unrelated|internal/);
  assert.deepEqual(readFileSync(index), before);
  assert.equal(git("count-objects", "-v"), objects);
  assert.deepEqual(readdirSync(dir), ["changes.diff"]);
  const unchanged = await observeWorkspace(cwd, state, join(state, "tasks", "two"), async () => {});
  assert.equal(unchanged.diff, null);
  assert.deepEqual(unchanged.files, []);
});

test("a selected directory without Git metadata is compared without creating a repo or reading the parent", async t => {
  const parent = workspace(t);
  const cwd = join(parent, "selected");
  mkdirSync(cwd);
  const state = join(cwd, ".libra");
  const observed = await observeWorkspace(cwd, state, join(state, "tasks", "d"), async () => {
    writeFileSync(join(parent, "outside"), "outside");
    writeFileSync(join(cwd, "inside"), "inside");
    writeFileSync(join(state, "internal"), "internal");
  });
  assert.deepEqual(observed.files, ["inside"]);
  assert.equal(existsSync(join(cwd, ".git")), false);
});

test("model and effort are per call, resolved against each native catalog without fixed tiers", () => {
  const defaults = { model: "series-brief", effort: "brief" };
  const catalog = parseModels("series-brief   Series (Brief)\nseries-thorough   Series (Thorough)\nfixed   Fixed\n",
    "--effort   Reasoning effort (brief|thorough)");
  const args = (change: Parameters<typeof selectModel>[1]) =>
    modelArgs(resolveAntigravity(selectModel(defaults, change), catalog));
  assert.deepEqual(args({ model: "fixed" }), ["--model", "fixed"]);
  assert.deepEqual(args({ effort: "thorough" }), ["--model", "series-thorough"]);
  assert.deepEqual(args({ model: "series-thorough", effort: "thorough" }), ["--model", "series-thorough"]);
  assert.deepEqual(args({ model: "series", effort: "brief" }), ["--model", "series-brief"]);
  assert.deepEqual(args({}), ["--model", "series-brief"]);
  assert.deepEqual(modelArgs(resolveAntigravity({ effort: "thorough" }, catalog)), ["--effort", "thorough"]);
  assert.deepEqual(modelArgs({}), []);
  assert.throws(() => args({ effort: "other" }), /brief, thorough/);
  assert.throws(() => args({ model: "missing" }), /series-brief.*fixed/);
  const models = [
    { model: "one", efforts: ["a", "b"], defaultEffort: "a", isDefault: true },
    { model: "two", efforts: ["b", "c"], defaultEffort: "c" },
    { model: "fixed", efforts: [] },
  ];
  assert.deepEqual(resolveCodex({ model: "two" }, "one", models), { model: "two", effort: "c" });
  assert.deepEqual(resolveCodex({ effort: "a" }, "one", models), { effort: "a" });
  assert.deepEqual(resolveCodex({ model: "fixed" }, "one", models), { model: "fixed" });
  assert.throws(() => resolveCodex({ model: "one", effort: "c" }, "one", models), /a, b/);
  assert.throws(() => resolveCodex({ model: "fixed", effort: "a" }, "one", models), /不支持/);
});

test("only native completed tool events are command evidence, with missing exit codes left unconfirmed", () => {
  const observation: Execution = { commands: [], denied: [], onStart() {} };
  const tool = { name: "run_command", parameters: { CommandLine: "node --test" }, output: "pass" };
  observeStep({ state: "ACTIVE", step_type: "tool", tool_info: tool }, observation);
  observeStep({ state: "DONE", step_type: "agent_response", tool_info: tool }, observation);
  assert.equal(observation.commands.length, 0);
  observeStep({ state: "DONE", step_type: "tool", tool_info: tool }, observation);
  assert.equal(observation.commands[0].exitCode, null);
  assert.equal(observation.commands[0].status, "unverified");
  assert.equal(observation.commands[0].output, "pass");
  observeStep({ state: "DONE", step_type: "tool", tool_info: { ...tool, exit_code: 1, error: { message: "permission denied" } } }, observation);
  assert.equal(observation.commands[1].exitCode, 1);
  assert.equal(observation.commands[1].status, "failed");
  observeStep({ state: "DONE", step_type: "tool", tool_info: { ...tool, exit_code: 0 } }, observation);
  assert.equal(observation.commands[2].status, "succeeded");
  assert.deepEqual(observation.denied, ["permission denied"]);
});
