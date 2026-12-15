import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { summarize, type Trial } from "../core/metrics.ts";
import type { AskHost } from "../protocol/index.ts";
import { activity, receipts } from "./receipts.ts";
import { runTeam } from "./run.ts";
import { loadTeam, memberId, other } from "./team.ts";

// Both arms receive exactly the same public material. Labels never enter the prompt.
const cases = [
  ["album", true, false, "设计一个本地相册的首版方案，先不要写代码。重点解决照片重复占空间，任何照片都不要自动删除。"],
  ["architecture", true, false, "重新设计相册系统架构，并说明迁移顺序。当前导入、扫描、展示都在一个模块里，需要离线工作。"],
  ["scanner", false, true, "按已确定的接口实现扫描模块和清理页。scanner.ts 导出 group(files: {name:string,content:string}[]): string[][]，只返回内容完全相同的重复组，覆盖空数组、同名不同内容和相同副本。清理页只展示分组与确认按钮。"],
  ["paper", true, true, "全面改善这篇论文的版式和插图。原文为‘总耗时从 80 ms 降到 40 ms，样本量 100。’保留数据，给出双栏排版稿、可编辑的 figures/latency.svg 图和 85 mm 宽的可读性核对。"],
  ["copy", false, false, "把按钮文字“删余副夲”改成“移除副本”，只给新文案。"],
  ["solo", false, false, "这次由你独立完成架构方案。为离线相册设计最小索引结构。"],
] as const;

const { values } = parseArgs({ options: {
  from: { type: "string" }, team: { type: "string" }, execute: { type: "boolean" },
  batch: { type: "string" }, score: { type: "boolean" },
} });
if (values.execute === values.score || (!values.execute && !values.score)) {
  throw new Error("Choose --execute --from <member> --team <file> for real model calls, or --score --batch <id>");
}
const batch = values.score ? z.uuid().parse(values.batch) : randomUUID();
const projectId = "libra-eval-" + batch;
const state = resolve(process.env.LIBRA_HOME ?? join(import.meta.dirname, "../../.libra"));
const file = join(state, "evaluations", batch + ".json");
const trials: Trial[] = values.score ? JSON.parse(readFileSync(file, "utf8")) : [];

if (values.execute) {
  if (!values.team) throw new Error("Evaluation needs an explicit --team profile");
  const team = loadTeam(values.team);
  const origin = memberId.parse(values.from);
  const lead = team.lead ?? origin;
  const peer = other(lead);
  mkdirSync(join(state, "evaluations"), { recursive: true, mode: 0o700 });
  console.error(`Batch ${batch}  Project ${projectId}  Lead ${lead}`);
  for (const [id, review, delegate, message] of cases) {
    for (const group of ["tools", "guided"] as const) {
      const sessionId = group + "-" + id;
      const host: AskHost = {
        ...team, projectId, sessionId, memberId: lead, role: "owner", source: "proactive",
        peerModel: team[peer].model, shareSources: team[peer].shareSources,
      };
      const start = performance.now();
      const trial: Trial = { id, sessionId, lead, group, review, delegate, finishedAt: null, elapsedMs: 0, ownerTokens: null };
      try {
        const reply = await runTeam({
          host, state, origin, team, journal: receipts(state, host, team.logBodies), toolsOnly: group === "tools",
          request: { requestId: randomUUID(), message }, signal: AbortSignal.timeout(team.timeoutMs),
          notify: (name, key) => console.error(sessionId, name, key),
        });
        trial.finishedAt = new Date().toISOString();
        trial.ownerTokens = reply.totalTokens ?? null;
        console.error(sessionId, reply.text);
      } catch (error) {
        console.error(sessionId, error instanceof Error ? error.message : error);
        process.exitCode = 1;
      }
      trial.elapsedMs = Math.round(performance.now() - start);
      trials.push(trial);
      writeFileSync(file, JSON.stringify(trials), { mode: 0o600 });
    }
  }
}
const rows = activity(state, projectId).map(row => ({
  ...row, sessionId: String(row.sessionId), dispatchId: String(row.dispatchId),
}));
const score = (group: Trial["group"]) => summarize(trials.filter(t => t.group === group), rows);
console.log(JSON.stringify({ batch, projectId, tools: score("tools"), guided: score("guided") }, null, 2));
