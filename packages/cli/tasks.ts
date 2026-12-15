import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkBudget, dispatchInfo, fingerprint, payload, toolsFor } from "../core/ask.ts";
import type { AskHost, AskResult, Delegation, Dispatch, Journal, Member, Outcome } from "../protocol/index.ts";
import { checkPaths, jobDir, loadDelivery, parseDelivery, saveArtifact, storeDelivery, workerPrompt } from "./artifacts.ts";
import { database, scopeOf } from "./receipts.ts";
import { deliveryPaths, other, type Team } from "./team.ts";
import type { Accepted } from "./mcp.ts";

export type TaskContext = { state: string; host: AskHost; origin: Member; team: Team; journal: Journal };
export type Job = { call: Dispatch; request: Delegation; prompt: string; dir: string; paths: string[]; started: number };

export function canDelegate({ host, team }: Pick<TaskContext, "host" | "team">) {
  return toolsFor(host, team.dispatchers.includes(host.memberId as Member)).includes("delegate");
}

function grant({ host, team, origin }: TaskContext) {
  const peer = other(host.memberId as Member);
  return fingerprint(JSON.stringify([origin, host.memberId, peer, deliveryPaths(host, team), host.shareSources, host.mode]));
}

function lookup(context: TaskContext, id: string) {
  const { state, host, origin } = context;
  return database(state, db => db.prepare(`SELECT dispatchId, status, reason, version, grantHash, delivery
    FROM activity WHERE scope=? AND parentId=? AND taskId=? AND originId=? AND tool='delegate'
    AND status!='rejected' ORDER BY rowid DESC LIMIT 1`)
    .get(scopeOf(host), host.taskId ?? host.sessionId, id, origin));
}

export function prepareTask(ctx: TaskContext, request: Delegation, signal?: AbortSignal): { receipt: AskResult } | { job: Job } {
  const started = performance.now();
  const { state, host, team, origin, journal } = ctx;
  const { maxDispatches, maxBytes } = checkBudget(host);
  const peerId = other(host.memberId as Member);
  const call = dispatchInfo(host, peerId, "delegate", request.requestId);
  const reworkOf = request.reworkOf || undefined;
  call.taskId = reworkOf ?? randomUUID();
  const paths = request.paths ?? [];
  let reserved = false;
  try {
    if (!canDelegate(ctx) || !request.requestId?.trim()) throw new Error("Delegation is not enabled for this host");
    signal?.throwIfAborted();
    checkPaths(paths, deliveryPaths(host, team));
    const shared = payload(request, peerId, host);
    const assignment = {
      deliverable: request.deliverable ?? request.message, dependencies: request.dependencies ?? [],
      acceptance: request.acceptance ?? [request.message], paths,
    };
    // The message itself may contain the whole contract. Do not send it three times.
    const input = { ...JSON.parse(shared), paths, deliverable: request.deliverable,
      acceptance: request.acceptance, dependencies: request.dependencies };
    const previous = reworkOf ? lookup(ctx, reworkOf) : undefined;
    if (reworkOf) {
      if (!previous || previous.grantHash !== grant(ctx)) throw new Error("Task scope or authorization changed");
      call.source = host.source === "test" ? "test" : "followup";
    }
    // Do not count an internally assigned UUID as input when comparing duplicate deliveries.
    const model = host.peerEffort ? call.selection.requested : host.peerModel;
    call.version = fingerprint(JSON.stringify([host.taskId ?? host.sessionId, grant(ctx), model, reworkOf, input]));
    const slot = journal.reserve(call, maxDispatches, shared);
    if (slot === "exhausted") throw new Error("Dispatch budget exhausted");
    if (slot !== "new") return { receipt: {
      ...slot, status: "unknown", peerId, elapsedMs: 0, totalTokens: null, model: null,
      reason: `原派发 ${slot.dispatchId} 已登记，未重复派发。请核对原状态，不要重发。`,
    } };
    reserved = true;
    if (previous) {
      if (!["completed", "blocked", "failed"].includes(String(previous.status)) || previous.delivery !== "delivered") {
        throw new Error("Task is not ready for follow-up");
      }
      input.previous = previous.status === "failed" ? { status: previous.status, reason: previous.reason } :
        loadDelivery(jobDir(state, String(previous.dispatchId)), paths);
    }
    const data = JSON.stringify(input);
    if (Buffer.byteLength(data) > maxBytes) throw new Error("Task and prior deliverables exceed the byte budget");
    const dir = jobDir(state, call.dispatchId);
    saveArtifact(join(dir, "assignment.json"), JSON.stringify({
      ...assignment, taskId: call.taskId, dispatchId: call.dispatchId, owner: host.memberId, assignee: peerId,
      version: call.version, materials: request.excerpts?.map(({ source, version }) => ({ source, version })),
    }, null, 2));
    database(state, db => {
      db.exec("BEGIN IMMEDIATE");
      if (previous) {
        const { changes } = db.prepare(`UPDATE activity SET acceptance='rework' WHERE dispatchId=?
          AND NOT EXISTS (SELECT 1 FROM activity WHERE previousId=? AND status!='rejected')`)
          .run(previous.dispatchId, previous.dispatchId);
        if (!changes) throw new Error("Task has a newer dispatch");
      }
      db.prepare(`UPDATE activity SET parentId=?,previousId=?,originId=?,delivery='running',
        pid=?,grantHash=?,artifact=? WHERE dispatchId=?`)
        .run(host.taskId ?? host.sessionId, previous?.dispatchId ?? null,
          origin, process.pid, grant(ctx), `tasks/${call.dispatchId}`, call.dispatchId);
      db.exec("COMMIT");
    });
    return { job: { call, request, dir, paths, prompt: workerPrompt(data, paths), started } };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Task rejected";
    if (reserved) journal.finish(call, { status: "rejected", reason, elapsedMs: 0, model: null, totalTokens: null });
    else journal.reject(call, reason);
    throw error;
  }
}

// A reserved ID is not an acceptance. Wait for turn/start or the native conversation's init event.
export function acceptTask(ctx: TaskContext, job: Job): Accepted {
  const { dispatchId, taskId, peerId } = job.call;
  const elapsedMs = Math.round(performance.now() - job.started);
  const updated = database(ctx.state, db => db.prepare(`UPDATE activity SET status='accepted',acceptedAt=?,waitMs=?
    WHERE scope=? AND dispatchId=? AND status='dispatched' AND delivery='running'`)
    .run(new Date().toISOString(), elapsedMs, scopeOf(ctx.host), dispatchId));
  if (!updated.changes) throw new Error("Task is no longer awaiting acceptance");
  return {
    status: "accepted", peerId, taskId, dispatchId, model: null, elapsedMs, totalTokens: null,
    text: `已接单。任务 ${taskId}，派发 ${dispatchId}。请继续自己的部分，宿主会通知你。`,
  };
}

export function finishTask(ctx: TaskContext, job: Job, outcome: Outcome) {
  const { state, host } = ctx;
  let status: string = outcome.status;
  let reason: string | null = null;
  let verification = "unverified";
  const current = lookup(ctx, job.call.taskId);
  if (!current || current.dispatchId !== job.call.dispatchId || current.version !== job.call.version ||
      current.status !== "accepted") return false;
  if (outcome.status === "answered") {
    try {
      const result = parseDelivery(outcome.text, job.paths, checkBudget(host).maxBytes);
      storeDelivery(job.dir, result, job.request.excerpts);
      status = result.status;
      // A worker's claim is not a verified test run.
      if (result.checks.every(c => c.result === "not-run")) verification = "not-run";
    } catch (error) {
      status = "failed";
      reason = error instanceof Error && /^(Not authorized|Delivery exceeds)/.test(error.message)
        ? error.message : "Invalid or inaccessible delivery";
    }
  } else {
    if (outcome.status === "rejected") status = "failed";
    reason = outcome.status === "unknown" ? "Unknown execution state; do not resend" :
      outcome.status === "rejected" ? "Worker startup refused" : "Worker execution failed";
  }
  return database(state, db => db.prepare(`UPDATE activity SET status=?, reason=?, delivery='pending',
    completedAt=?, executionMs=?, totalTokens=?, model=?, verification=?, selection=? WHERE dispatchId=?
    AND version=? AND status='accepted'`)
    .run(status, reason, new Date().toISOString(), status === "unknown" ? null : outcome.elapsedMs,
      outcome.totalTokens, outcome.model, verification, JSON.stringify(job.call.selection), job.call.dispatchId, job.call.version).changes === 1);
}

// Claim only the original session's current revision. A crash between sending and acknowledging
// leaves a visible 'delivering' receipt; it must not trigger an automatic second notification.
export function takeDelivery(ctx: TaskContext, dispatchId?: string) {
  const { state, host, origin, team } = ctx;
  return database(state, db => {
    db.exec("BEGIN IMMEDIATE");
    const row = db.prepare(`SELECT taskId,dispatchId,status,version,reason,artifact FROM activity AS a
      WHERE a.scope=? AND a.parentId=? AND a.originId=? AND a.grantHash=? AND a.delivery='pending'
      AND (? IS NULL OR a.dispatchId=?)
      AND NOT EXISTS (SELECT 1 FROM activity b WHERE b.previousId=a.dispatchId AND b.status!='rejected')
      ORDER BY rowid LIMIT 1`)
      .get(scopeOf(host), host.taskId ?? host.sessionId, origin, grant(ctx), dispatchId ?? null, dispatchId ?? null);
    if (!row) return;
    const dir = jobDir(state, String(row.dispatchId));
    const assignment = JSON.parse(readFileSync(join(dir, "assignment.json"), "utf8"));
    if (assignment.version !== row.version || assignment.dispatchId !== row.dispatchId || assignment.taskId !== row.taskId) {
      throw new Error("Task artifact version mismatch");
    }
    const data = ["completed", "blocked"].includes(String(row.status)) ?
      loadDelivery(dir, deliveryPaths(host, team)) : null;
    db.prepare("UPDATE activity SET delivery='delivering' WHERE dispatchId=?").run(row.dispatchId);
    db.exec("COMMIT");
    return { ...row, data, assignment, taskId: String(row.taskId), dispatchId: String(row.dispatchId), status: String(row.status) };
  });
}

export function acknowledge(ctx: TaskContext, id: string, delivered = true) {
  return database(ctx.state, db => db.prepare(`UPDATE activity SET delivery=?
    WHERE dispatchId=? AND scope=? AND originId=? AND delivery='delivering'`)
    .run(delivered ? "delivered" : "pending", id, scopeOf(ctx.host), ctx.origin).changes === 1);
}

// A dead supervising process is evidence of a lost connection, not of worker termination.
export function recover(ctx: TaskContext) {
  const { state, host, origin } = ctx;
  return database(state, db => {
    const rows = db.prepare(`SELECT dispatchId,pid,artifact,delivery FROM activity
      WHERE scope=? AND originId=? AND parentId=? AND delivery IN ('running','delivering','pending')`)
      .all(scopeOf(host), origin, host.taskId ?? host.sessionId);
    for (const row of rows) {
      if (row.delivery !== "running") continue;
      try {
        process.kill(Number(row.pid), 0);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
        db.prepare(`UPDATE activity SET status='unknown',delivery='pending',reason='Host disconnected; do not resend'
          WHERE dispatchId=? AND status IN ('dispatched','accepted')`).run(row.dispatchId);
      }
    }
    return rows.map(r => r.artifact);
  });
}
