import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { activity, database, receipts, report } from "../packages/cli/receipts.ts";
import { dispatchInfo } from "../packages/core/ask.ts";
import { createAsk, createSession } from "../packages/core/index.ts";
import type { AskHost, Peer } from "../packages/protocol/index.ts";
import { workspace } from "./fixtures.ts";

test("0.3 journal upgrade preserves receipts and stores model choices without command output or prompts", t => {
  const dir = workspace(t);
  const host: AskHost = { projectId: "p", sessionId: "s", memberId: "codex", role: "owner", peerModel: "member" };
  const journal = receipts(dir, host);
  const prior = dispatchInfo(host, "antigravity", "review", "r1");
  assert.equal(journal.reserve(prior, 2, "private input"), "new");
  database(dir, db => db.exec("ALTER TABLE activity DROP COLUMN selection"));
  const preserved = journal.reserve(prior, 2, "private input");
  assert.deepEqual(preserved, { dispatchId: prior.dispatchId, taskId: prior.taskId });
  const call = dispatchInfo(host, "antigravity", "delegate", "r2", { effort: "detailed" });
  assert.equal(journal.reserve(call, 2, "private task"), "new");
  call.selection.launched = { model: "member-detailed" };
  journal.finish(call, {
    status: "unknown", reason: "timeout", model: null, elapsedMs: 100, totalTokens: null, selection: call.selection,
    development: {
      mode: "synchronous", files: ["changed"], diff: "changes.diff", existingChanges: [], denied: [], verification: "unverified",
      commands: [{ command: "private command", output: "private result", exitCode: null, status: "unverified" }],
    },
  });
  assert.deepEqual(journal.reserve({ ...call, requestId: "retry" }, 2, "private task"),
    { dispatchId: call.dispatchId, taskId: call.taskId });
  const rows = activity(dir, "p", "s");
  assert.equal(rows[0].selection, null);
  assert.deepEqual(rows[1].selection, {
    requested: { model: "member", effort: "detailed" }, launched: { model: "member-detailed" },
    confirmed: { model: null, effort: null },
  });
  assert.equal(rows[1].status, "unknown");
  assert.equal(rows[1].artifact, `tasks/${call.dispatchId}/changes.diff`);
  assert.doesNotMatch(JSON.stringify(rows), /private/);
});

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
  const file = readFileSync(join(dir, "requests.sqlite"));
  for (const marker of ["question-marker", "reply-marker", "request-marker"]) assert.equal(file.includes(marker), false);
  const records = activity(dir, host.projectId, host.sessionId);
  assert.deepEqual(records.map(row => row.status), ["answered", "rejected"]);
  assert.equal(records[0].totalTokens, null);
  assert.equal(records[0].adoption, "unknown");
  assert.equal(records[0].source, "unknown");
  assert.equal(records[0].input, null);
  assert.equal(records[0].output, null);
  assert.equal(activity(dir, "another").length, 1);
  const id = String(records[0].dispatchId);
  assert.throws(() => report(dir, { ...host, sessionId: "another" }, id, { adoption: "adopted" }), /No matching/);
  report(dir, host, id, { adoption: "partial", impact: "范围缩小", verification: "defect-found" });
  const updated = activity(dir, host.projectId, host.sessionId)[0];
  assert.equal(updated.adoption, "partial");
  assert.equal(updated.verification, "defect-found");
  assert.equal(updated.impact, "范围缩小");
});

test("opt-in bodies never include unselected history, rejected input or raw failure output", async t => {
  const dir = workspace(t);
  const host: AskHost = { projectId: "p", sessionId: "s", memberId: "A", role: "owner", source: "explicit" };
  const answer: Peer["answer"] = async prompt => {
    if (prompt.includes("fail")) throw new Error("provider secret-marker");
    return { text: "reply", totalTokens: 10, model: "actual" };
  };
  const ask = createAsk(host, [{ id: "A", answer }, { id: "B", answer }], receipts(dir, host, true));
  const req = { requestId: "a", message: "selected", history: "secret-marker" };
  await ask(req);
  await ask({ requestId: "b", message: "fail" });
  await assert.rejects(ask({ requestId: "c", message: "secret-marker", excerpts: [
    { source: "x", version: "r", text: "secret-marker", shareWith: "A" },
  ] }));
  const rows = activity(dir, "p", "s");
  assert.deepEqual(rows.map(r => r.status), ["answered", "failed", "rejected"]);
  assert.equal(rows[0].model, "actual");
  assert.equal(rows[0].totalTokens, 10);
  assert.equal(rows[0].source, "explicit");
  assert.equal(rows[0].output, "reply");
  assert.equal(rows[0].input, JSON.stringify({ message: "selected" }));
  assert.equal(rows[2].input, null);
  assert.equal(readFileSync(join(dir, "requests.sqlite")).includes("secret-marker"), false);
});

test("old hash receipts still consume budget and cannot be replayed as a new review", async t => {
  const dir = workspace(t);
  const host: AskHost = { projectId: "p", sessionId: "s", memberId: "A", role: "owner", maxDispatches: 1 };
  const digest = (value: string) => createHash("sha256").update(value).digest("hex");
  const db = new DatabaseSync(join(dir, "requests.sqlite"));
  db.exec("CREATE TABLE dispatched (scope TEXT, request TEXT, PRIMARY KEY(scope,request)) WITHOUT ROWID");
  db.prepare("INSERT INTO dispatched VALUES (?,?)").run(digest('["p","s","A"]'), digest("prior"));
  db.close();
  const answer = async () => assert.fail("old requests must never reach a model");
  const session = createSession(host, [{ id: "A", answer }, { id: "B", answer }], receipts(dir, host));
  const input = { requestId: "prior", message: "不能重复执行" };
  assert.equal((await session.ask(input)).status, "unknown");
  await assert.rejects(session.review({ ...input, requestId: "new" }), /budget/);
});

test("identical reviews use one dispatch but a new task, revision or reviewer stays independent", async t => {
  const dir = workspace(t);
  const host: AskHost = { projectId: "p", sessionId: "s", memberId: "A", role: "owner", taskId: "t" };
  let runs = 0;
  const answer = async () => ({ text: "review " + ++runs });
  const open = (ctx = host) => createSession(ctx, [{ id: "A", answer }, { id: "B", answer }], receipts(dir, ctx));
  const req = { requestId: "1", message: "第一版初稿" };
  const session = open();
  const first = await session.review(req);
  assert.deepEqual(await session.review({ ...req, requestId: "2" }), first);
  const duplicate = await open().review({ ...req, requestId: "3" });
  assert.equal(duplicate.dispatchId, first.dispatchId);
  assert.equal(duplicate.status, "unknown");
  assert.equal(runs, 1);
  await session.review({ requestId: "4", message: "新约束改变了初稿" });
  await open({ ...host, taskId: "changed" }).review({ ...req, requestId: "5" });
  await open({ ...host, peerModel: "other-model" }).review({ ...req, requestId: "6" });
  assert.equal(runs, 4);
  assert.equal(activity(dir, "p", "s").length, 4);
});

test("query and feedback bind to one dispatch; missing recommendation counts stay unknown", async t => {
  const dir = workspace(t);
  const host: AskHost = { projectId: "p", sessionId: "s", memberId: "A", role: "owner", taskId: "t" };
  const answer = async () => ({ text: "建议" });
  const session = createSession(host, [{ id: "A", answer }, { id: "B", answer }], receipts(dir, host));
  const first = await session.review({ requestId: "a", message: "架构" });
  await session.review({ requestId: "b", message: "新版架构" });
  const id = first.dispatchId;
  assert.throws(() => report(dir, host, id, { suggestions: { verified: 1, effective: 2 } }));
  report(dir, host, id, { adoption: "partial", suggestions: { verified: 3, effective: 1 } });
  const [row] = activity(dir, "p", "s", "t", id);
  assert.equal(row.effectiveSuggestions, 1);
  assert.equal(row.verifiedSuggestions, 3);
  assert.equal(activity(dir, "p", "s")[1].verifiedSuggestions, null);
  assert.equal(activity(dir, "other", "s", "t", id).length, 0);
});
