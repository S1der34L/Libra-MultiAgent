import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { z } from "zod";
import { fingerprint } from "../core/ask.ts";
import type { AskHost, Dispatch, Journal, Outcome } from "../protocol/index.ts";

export const reportSchema = z.strictObject({
  adoption: z.enum(["adopted", "partial", "declined"]).optional(),
  impact: z.string().trim().min(1).max(500).optional(),
  suggestions: z.strictObject({
    verified: z.int().nonnegative(), effective: z.int().nonnegative(),
  }).refine(n => n.effective <= n.verified, "Effective recommendations must have been verified").optional(),
  verification: z.enum(["unverified", "not-run", "passed", "failed", "defect-found"]).optional(),
  acceptance: z.enum(["accepted", "rework", "rejected"]).optional(),
});

export function database<T>(dir: string, use: (db: DatabaseSync) => T): T {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, "requests.sqlite"), { timeout: 2000 });
  try {
    // Keep the 0.2 receipts. Old requests must never become dispatchable after an upgrade.
    db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS dispatched (
      scope TEXT, request TEXT, PRIMARY KEY(scope, request)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS activity (
      dispatchId TEXT PRIMARY KEY, scope TEXT, request TEXT, projectId TEXT, sessionId TEXT,
      taskId TEXT, sender TEXT, peerId TEXT, tool TEXT, source TEXT, version TEXT,
      requestedModel TEXT, model TEXT, startedAt TEXT, acceptedAt TEXT, completedAt TEXT,
      status TEXT, reason TEXT, waitMs INTEGER, executionMs INTEGER, totalTokens INTEGER,
      verification TEXT DEFAULT 'unverified', acceptance TEXT DEFAULT 'pending',
      adoption TEXT DEFAULT 'unknown', impact TEXT, artifact TEXT, input TEXT, output TEXT,
      parentId TEXT, previousId TEXT, originId TEXT, delivery TEXT, pid INTEGER, grantHash TEXT,
      verifiedSuggestions INTEGER, effectiveSuggestions INTEGER, selection TEXT
    );
    CREATE INDEX IF NOT EXISTS by_request ON activity(scope,request);
    CREATE INDEX IF NOT EXISTS by_session ON activity(projectId,sessionId,taskId);
    CREATE UNIQUE INDEX IF NOT EXISTS one_active_worker ON activity(scope, taskId)
      WHERE tool='delegate' AND status='accepted';`);
    if (!db.prepare("SELECT 1 FROM pragma_table_info('activity') WHERE name='selection'").get()) {
      db.exec("ALTER TABLE activity ADD COLUMN selection TEXT");
    }
    db.exec("COMMIT");
    return use(db);
  } finally {
    db.close();
  }
}

export function scopeOf({ projectId, sessionId, memberId }: AskHost) {
  return fingerprint(JSON.stringify([projectId, sessionId, memberId]));
}

// Raw adapter errors can echo prompts, arguments, paths and credentials. Keep those out of the log.
function failure(reason: string) {
  if (/not signed in|sign in|authentication failed/i.test(reason)) return "authentication required";
  if (/超时|timeout|timed out/i.test(reason)) return "timeout";
  if (/取消|cancel|abort/i.test(reason)) return "cancelled";
  if (/connection|断连|closed|disconnect/i.test(reason)) return "disconnected";
  if (/ENOENT|unavailable|not found/i.test(reason)) return "unavailable";
  if (/权限|全局规则|额外指令|permission|denied/i.test(reason)) return "permission denied";
  if (/invalid|missing|malformed/i.test(reason)) return "invalid response";
  return "execution failed";
}

export function receipts(dir: string, host: AskHost, logBodies = false): Journal {
  const scope = scopeOf(host);
  function record(db: DatabaseSync, call: Dispatch, state: string, reason: string | null, body?: string) {
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO activity (
      dispatchId,scope,request,projectId,sessionId,taskId,sender,peerId,tool,source,version,
      requestedModel,startedAt,completedAt,status,reason,input,selection
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      call.dispatchId, scope, fingerprint(call.requestId), host.projectId, host.sessionId, call.taskId,
      call.sender, call.peerId, call.tool, call.source, call.version, call.selection.requested.model ?? null,
      now, state === "rejected" ? now : null, state, reason, logBodies && body ? body : null,
      JSON.stringify(call.selection),
    );
  }

  return {
    reserve(call, limit, body) {
      return database(dir, db => {
        // Serialize budget checks and the receipt + journal insert across stdio processes.
        db.exec("BEGIN IMMEDIATE");
        const key = fingerprint(call.requestId);
        if (db.prepare("SELECT 1 FROM dispatched WHERE scope=? AND request=?").get(scope, key)) {
          const prior = db.prepare(`SELECT dispatchId,taskId,version,tool FROM activity
            WHERE scope=? AND request=? AND status!='rejected'`).get(scope, key);
          if (prior && (prior.version !== call.version || prior.tool !== call.tool)) {
            throw new Error("Request ID already used for different input");
          }
          return { dispatchId: String(prior?.dispatchId ?? key), taskId: String(prior?.taskId ?? call.taskId) };
        }
        // A model can repeat an unchanged draft or assignment under a fresh RPC ID.
        // Compare in the same transaction as the budget. Rework has its own revision chain.
        if (call.tool !== "ask") {
          const same = db.prepare(`SELECT dispatchId,taskId FROM activity
            WHERE scope=? AND tool=? AND version=? AND requestedModel IS ? AND status!='rejected'
            AND previousId IS NULL AND (tool='delegate' OR taskId=?) LIMIT 1`)
            .get(scope, call.tool, call.version, call.selection.requested.model ?? null, call.taskId);
          if (same) return { dispatchId: String(same.dispatchId), taskId: String(same.taskId) };
        }
        const used = db.prepare("SELECT count(*) AS n FROM dispatched WHERE scope=?").get(scope)!;
        if (Number(used.n) >= limit) return "exhausted";
        db.prepare("INSERT INTO dispatched VALUES (?,?)").run(scope, key);
        record(db, call, "dispatched", null, body);
        db.exec("COMMIT");
        return "new";
      });
    },
    reject(call, reason) {
      // Only fixed boundary messages may be retained, never rejected inputs.
      const safe = /^(Cannot forward |Missing |Excerpt is not shared|Question and shared context|Dispatch budget|Request ID already|Delegation |Task |Invalid |Not authorized)/.test(reason);
      database(dir, db => record(db, call, "rejected", safe ? reason : "Request rejected"));
    },
    finish(call: Dispatch, outcome: Outcome) {
      const answered = outcome.status === "answered";
      database(dir, db => {
        db.exec("BEGIN IMMEDIATE");
        const { changes } = db.prepare(`UPDATE activity SET status=?,reason=?,completedAt=?,waitMs=?,
          executionMs=?,totalTokens=?,model=?,output=?,input=CASE WHEN ?='rejected' THEN NULL ELSE input END,
          delivery=NULL, selection=coalesce(?,selection), artifact=coalesce(?,artifact), verification=coalesce(?,verification)
          WHERE scope=? AND dispatchId=? AND status='dispatched'`)
          .run(outcome.status, answered ? null : failure(outcome.reason), new Date().toISOString(),
            outcome.elapsedMs, ["unknown", "rejected"].includes(outcome.status) ? null : outcome.elapsedMs,
            outcome.totalTokens, outcome.model, logBodies && answered ? outcome.text : null,
            outcome.status, outcome.selection ? JSON.stringify(outcome.selection) : null,
            outcome.development?.diff ? `tasks/${call.dispatchId}/changes.diff` : null,
            outcome.development?.verification ?? null, scope, call.dispatchId);
        if (changes && outcome.status === "rejected") {
          db.prepare("DELETE FROM dispatched WHERE scope=? AND request=?").run(scope, fingerprint(call.requestId));
        }
        db.exec("COMMIT");
      });
    },
  };
}

export function activity(dir: string, projectId: string, sessionId?: string, taskId?: string, dispatchId?: string) {
  const args: SQLInputValue[] = [projectId];
  let where = "projectId=?";
  if (sessionId) { where += " AND sessionId=?"; args.push(sessionId); }
  if (taskId) { where += " AND taskId=?"; args.push(taskId); }
  if (dispatchId) { where += " AND dispatchId=?"; args.push(dispatchId); }
  return database(dir, db => db.prepare(`SELECT dispatchId,projectId,sessionId,taskId,sender,peerId,
    tool,source,version,requestedModel,model,startedAt,acceptedAt,completedAt,status,reason,waitMs,
    executionMs,totalTokens,verification,acceptance,adoption,impact,artifact,input,output,
    parentId,previousId,originId,delivery,verifiedSuggestions,effectiveSuggestions,selection
    FROM activity WHERE ${where} ORDER BY rowid`).all(...args).map(row => Object.assign(row, {
      selection: row.selection ? JSON.parse(String(row.selection)) : null,
    })));
}

export function report(dir: string, host: AskHost, id: string, data: unknown) {
  const { adoption, impact, verification, acceptance, suggestions } = reportSchema.parse(data);
  if (!adoption && !impact && !verification && !acceptance && !suggestions) throw new Error("Missing report");
  database(dir, db => {
    const { changes } = db.prepare(`UPDATE activity SET adoption=coalesce(?,adoption),impact=coalesce(?,impact),
      verification=coalesce(?,verification),acceptance=coalesce(?,acceptance),
      verifiedSuggestions=coalesce(?,verifiedSuggestions),effectiveSuggestions=coalesce(?,effectiveSuggestions)
      WHERE scope=? AND dispatchId=? AND status IN ('answered','completed','blocked')
      AND (? IS NULL OR tool='delegate') AND (? IS NULL OR tool IN ('ask','review'))
      AND (? IS NULL OR tool='review')`)
      .run(adoption ?? null, impact ?? null, verification ?? null, acceptance ?? null,
        suggestions?.verified ?? null, suggestions?.effective ?? null, scopeOf(host), id,
        acceptance ?? null, adoption ?? null, suggestions?.verified ?? null);
    if (!changes) throw new Error("No matching result in this session for this report");
  });
}
