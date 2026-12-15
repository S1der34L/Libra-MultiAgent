import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { checkPaths } from "../packages/cli/artifacts.ts";
import { teamSchema } from "../packages/cli/team.ts";
import { activity, database, receipts, report } from "../packages/cli/receipts.ts";
import {
  acceptTask, acknowledge, canDelegate, finishTask, prepareTask, recover, takeDelivery, type TaskContext,
} from "../packages/cli/tasks.ts";
import type { AskHost, Delegation, Outcome } from "../packages/protocol/index.ts";
import { workspace } from "./fixtures.ts";

const path = "scanner/index.ts";
const ask: Delegation = {
  requestId: "1", message: "实现完全相同文件分组", deliverable: "扫描模块",
  acceptance: ["相同内容归为一组", "不删除照片"], dependencies: ["扫描接口 v1"], paths: [path],
  excerpts: [{ source: path, text: "export const v = 0;\n", shareWith: "antigravity", version: "v1" }],
};
function completed(name = path): Outcome {
  return {
    status: "answered", elapsedMs: 210, model: "fixture", totalTokens: 12,
    text: JSON.stringify({
      status: "completed", summary: "生成了交付物", files: [{ path: name, text: "export const v = 1;\n" }],
      checks: [{ name: "scan", result: "passed", evidence: "self-report" }], unfinished: [],
    }),
  };
}
function start(ctx: TaskContext, input: Delegation) {
  const prepared = prepareTask(ctx, input);
  if ("receipt" in prepared) return { ...prepared, job: undefined };
  return { receipt: acceptTask(ctx, prepared.job), job: prepared.job };
}

function setup(t: TestContext) {
  const state = workspace(t);
  const team = teamSchema.parse({ lead: "codex", dispatchers: ["codex"], antigravity: { writePaths: [path] } });
  const host: AskHost = { projectId: "a", sessionId: "s", memberId: "codex", role: "owner", mode: "auto" };
  const context = (overrides: Partial<AskHost> = {}): TaskContext => {
    const bound = { ...host, ...overrides };
    return { state, team, origin: "codex", host: bound, journal: receipts(state, bound) };
  };
  return { ctx: context(), context, state, host };
}

test("reserving a dispatch ID does not imply a worker accepted the task", t => {
  const { ctx, state } = setup(t);
  const prepared = prepareTask(ctx, ask);
  assert.ok("job" in prepared);
  const [row] = activity(state, "a", "s");
  assert.equal(row.status, "dispatched");
  assert.equal(row.acceptedAt, null);
  assert.equal(start(ctx, ask).receipt.status, "unknown");
  ctx.journal.finish(prepared.job.call, {
    status: "rejected", elapsedMs: 8, model: null, totalTokens: null, reason: "permission denied",
  });
  assert.throws(() => acceptTask(ctx, prepared.job), /no longer awaiting/);
  const [failed] = activity(state, "a", "s");
  assert.equal(failed.acceptedAt, null);
  assert.equal(failed.delivery, null);
  assert.deepEqual(recover(ctx), []);
});

test("a worker can only create the selected isolated copies, and cannot grant itself paths", t => {
  const { ctx, state } = setup(t);
  for (const invalid of ["C:/test", "/root", "../x", "a//b", "a\\b", "dir/.", ".git/config", "aux.txt", "x:ads"]) {
    assert.throws(() => checkPaths([invalid], [invalid]), /Not authorized/);
  }
  assert.throws(() => checkPaths(["A", "a"], ["A", "a"]));
  writeFileSync(join(state, "private.txt"), "unshared");
  assert.throws(() => start(ctx, { ...ask, paths: ["private.txt"] }), /Not authorized/);
  const { job } = start(ctx, ask);
  assert.ok(job);
  assert.doesNotMatch(job.prompt, /unshared|Libra 团队/);
  assert.equal(finishTask(ctx, job, completed("private.txt")), true);
  assert.equal(readFileSync(join(state, "private.txt"), "utf8"), "unshared");
  assert.equal(existsSync(join(job.dir, "files")), false);
  const rows = activity(state, "a", "s");
  assert.deepEqual(rows.map(r => r.status), ["rejected", "failed"]);
  assert.equal(rows[1].acceptance, "pending");
  assert.equal(rows[1].verification, "unverified");
  const delivery = takeDelivery(ctx)!;
  acknowledge(ctx, delivery.dispatchId);
  const correction = start(ctx, { ...ask, reworkOf: job.call.taskId, requestId: "correct-path" });
  assert.match(correction.job!.prompt, /"previous":\{"status":"failed","reason":"Not authorized/);
  assert.doesNotMatch(correction.job!.prompt, /private.txt|unshared/);
});

test("accepted jobs recover only in the original project, role and session, with one notification and no implicit pass", t => {
  const { ctx, context, host, state } = setup(t);
  const { job, receipt } = start(ctx, ask);
  assert.ok(job);
  assert.equal(receipt.status, "accepted");
  assert.notEqual(receipt.taskId, receipt.dispatchId);
  const duplicate = start(context(), ask);
  assert.equal(duplicate.job, undefined);
  assert.equal(duplicate.receipt.status, "unknown");
  assert.equal(duplicate.receipt.dispatchId, receipt.dispatchId);
  const repeated = start(context(), { ...ask, requestId: "same-work-new-id", reworkOf: "" });
  assert.equal(repeated.job, undefined);
  assert.equal(repeated.receipt.dispatchId, receipt.dispatchId);
  assert.equal(takeDelivery(ctx), undefined);
  assert.equal(finishTask(ctx, job, completed()), true);
  assert.equal(finishTask(ctx, job, completed()), false);
  assert.match(readFileSync(join(job.dir, "changes.diff"), "utf8"), /-export const v = 0;\n\+export const v = 1;/);
  assert.match(readFileSync(join(job.dir, "files", path), "utf8"), /= 1/);
  assert.equal(takeDelivery(context({ projectId: "b" })), undefined);
  assert.equal(takeDelivery(context({ sessionId: "other" })), undefined);
  assert.equal(takeDelivery({ ...ctx, origin: "antigravity" }), undefined);
  assert.equal(takeDelivery(context({ shareSources: [] })), undefined);
  const restored = context();
  const event = takeDelivery(restored);
  assert.equal(event?.dispatchId, receipt.dispatchId);
  assert.deepEqual(event?.assignment.acceptance, ask.acceptance);
  assert.equal(event?.data?.files[0].path, path);
  assert.equal(takeDelivery(restored), undefined);
  assert.equal(acknowledge(restored, receipt.dispatchId), true);
  assert.equal(acknowledge(restored, receipt.dispatchId), false);
  const [row] = activity(state, "a", "s");
  assert.equal(row.verification, "unverified");
  assert.equal(row.acceptance, "pending");
  assert.equal(row.delivery, "delivered");
  assert.equal(row.totalTokens, 12);
  assert.equal(row.executionMs, 210);
  report(state, host, receipt.dispatchId, { verification: "defect-found", acceptance: "rework" });
  const followup = start(restored, {
    ...ask, message: "遗漏空目录", requestId: "2", reworkOf: receipt.taskId,
  });
  assert.equal(followup.job?.call.taskId, receipt.taskId);
  assert.notEqual(followup.receipt.dispatchId, receipt.dispatchId);
  assert.match(followup.job!.prompt, /遗漏空目录.*previous.*export const v = 1/s);
  assert.equal(finishTask(ctx, job, completed()), false);
  assert.equal(finishTask(ctx, followup.job!, {
    status: "unknown", reason: "timeout", elapsedMs: 10, totalTokens: null, model: null,
  }), true);
  assert.equal(finishTask(ctx, followup.job!, completed()), false);
  const rows = activity(state, "a", "s");
  assert.deepEqual(rows.map(r => r.status), ["completed", "unknown"]);
  assert.equal(rows[1].previousId, rows[0].dispatchId);
  assert.equal(rows[0].verification, "defect-found");
  assert.equal(rows[1].executionMs, null);
  assert.equal(rows[1].source, "followup");
});

test("the dispatch boundary rejects unapproved roles, recursive work and out-of-scope continuations", t => {
  const { context, ctx } = setup(t);
  for (const denied of [context({ role: "worker" }), context({ role: "responder" }), context({ mode: "solo" }),
    context({ mode: "review-only" }), context({ lead: "antigravity" }), context({ memberId: "antigravity" })]) {
    assert.equal(canDelegate(denied), false);
    assert.throws(() => start(denied, ask), /not enabled/);
  }
  const advice = context({ mode: "advice-only", sessionId: "design" });
  assert.throws(() => start(advice, ask), /Not authorized/);
  const assignment = start(advice, { message: "分析方案", requestId: "2" });
  assert.match(assignment.job!.prompt, /不要生成代码或文件/);
  assert.equal(finishTask(advice, assignment.job!, completed()), true);
  assert.equal(takeDelivery(advice)?.status, "failed");
  const first = start(ctx, ask);
  assert.throws(() => start(context({ projectId: "b" }), {
    ...ask, reworkOf: first.receipt.taskId, requestId: "3",
  }), /Task scope/);
  assert.throws(() => start(ctx, { ...ask, reworkOf: first.receipt.taskId, requestId: "4" }), /not ready/);
});

test("recovery never resubmits a lost process, and late output cannot replace the unknown state", t => {
  const { ctx, state } = setup(t);
  const { job } = start(ctx, ask);
  database(state, db => db.exec("UPDATE activity SET pid=2147483646 WHERE status='accepted'"));
  assert.equal(recover(ctx).length, 1);
  assert.equal(finishTask(ctx, job!, completed()), false);
  assert.equal(takeDelivery(ctx)?.data, null);
  assert.equal(activity(state, "a")[0].status, "unknown");
  assert.equal(start(ctx, ask).job, undefined);
});
