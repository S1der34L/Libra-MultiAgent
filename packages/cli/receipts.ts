import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AskHost } from "../protocol/index.ts";

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

// Only explicitly named sessions survive stdio restarts. Never store questions or replies.
export function receipts(dir: string, { projectId, sessionId, memberId }: AskHost) {
  const scope = hash(JSON.stringify([projectId, sessionId, memberId]));
  return (requestId: string, limit: number) => {
    mkdirSync(dir, { recursive: true });
    const db = new DatabaseSync(join(dir, "requests.sqlite"), { timeout: 1000 });
    try {
      db.exec(`CREATE TABLE IF NOT EXISTS dispatched (
        scope TEXT, request TEXT, PRIMARY KEY(scope, request)
      ) WITHOUT ROWID`);
      const id = hash(requestId);
      // Admission and budget consumption must be one atomic operation across processes.
      const { changes } = db.prepare(`INSERT INTO dispatched (scope, request)
        SELECT ?, ? WHERE (SELECT count(*) FROM dispatched WHERE scope = ?) < ?
        ON CONFLICT DO NOTHING`).run(scope, id, scope, limit);
      if (changes) return "new" as const;
      const existing = db.prepare("SELECT 1 FROM dispatched WHERE scope = ? AND request = ?").get(scope, id);
      return existing ? "duplicate" as const : "exhausted" as const;
    } finally {
      db.close();
    }
  };
}
