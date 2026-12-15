import { randomUUID } from "node:crypto";
import { resolve, join } from "node:path";
import { json } from "node:stream/consumers";
import { parseArgs } from "node:util";
import { z } from "zod";
import { createSession } from "../core/index.ts";
import { checkBudget } from "../core/ask.ts";
import type { AskHost, AskRequest, Member } from "../protocol/index.ts";
import { instructions, loadTeam, memberId, mode, other, restrictMode, source } from "./team.ts";
import { member } from "./peers.ts";
import { activity, receipts, report } from "./receipts.ts";

const state = resolve(process.env.LIBRA_HOME ?? join(import.meta.dirname, "../../.libra"));
const input = z.strictObject({
  message: z.string(),
  constraints: z.array(z.string()).optional(),
  excerpts: z.array(z.strictObject({
    source: z.string(), version: z.string(), text: z.string(), shareWith: memberId,
  })).optional(),
});

export async function runCli(command: string, args: string[]) {
  const { values: v, positionals } = parseArgs({
    args, allowPositionals: true,
    options: {
      from: { type: "string" }, model: { type: "string" }, team: { type: "string" },
      offline: { type: "boolean", default: false }, stdin: { type: "boolean" }, json: { type: "boolean" },
      project: { type: "string" }, session: { type: "string" }, request: { type: "string" },
      task: { type: "string" }, source: { type: "string" }, mode: { type: "string" },
      dispatch: { type: "string" }, "log-bodies": { type: "boolean" }, "tools-only": { type: "boolean" },
      resume: { type: "boolean" },
      "max-dispatches": { type: "string" }, "timeout-ms": { type: "string" }, "max-bytes": { type: "string" },
    },
  });
  const projectId = v.project ?? process.cwd();
  const responder = process.env.LIBRA_RESPONDER === "1";
  if (responder && command !== "mcp") throw new Error("Responders cannot initiate collaboration");
  if (command === "log") {
    console.log(JSON.stringify(activity(state, projectId, v.session, v.task, v.dispatch), null, 2));
    return;
  }
  if (v.resume && (command !== "run" || !v.session)) throw new Error("Use run --resume --session <id>");
  const takesQuestion = ["ask", "review", "run"].includes(command) && !v.resume;
  if (!v.from || positionals.length !== (takesQuestion && !v.stdin ? 1 : 0) ||
      (!takesQuestion && command !== "report" && (v.stdin || v.request !== undefined))) {
    throw new Error(`Usage: ${command} --from <codex|antigravity> [--team file] [--offline]${takesQuestion ? ' ("message" | --stdin)' : ""}`);
  }
  const origin = memberId.parse(v.from);
  const team = loadTeam(v.team);
  const id: Member = command === "run" || command === "report" ? team.lead ?? origin : origin;
  const peer = other(id);
  const policy = mode.parse(v.mode ?? team.mode);
  const limit = (value: string | undefined, preset: number) =>
    value === undefined ? preset : v.team ? Math.min(preset, Number(value)) : Number(value);
  const host: AskHost = {
    projectId, sessionId: v.session ?? randomUUID(), memberId: id, lead: team.lead, taskId: v.task,
    role: responder ? "responder" : "owner", shareSources: team[peer].shareSources,
    peerModel: v.model ?? team[peer].model, source: v.offline ? "test" : source.parse(v.source ?? "unknown"),
    mode: restrictMode(team.mode, policy),
    timeoutMs: limit(v["timeout-ms"], team.timeoutMs),
    maxBytes: limit(v["max-bytes"], team.maxBytes),
    maxDispatches: limit(v["max-dispatches"], team.maxDispatches),
  };
  checkBudget(host);
  if (v.model) team[peer].model = v.model;
  const bodies = v["log-bodies"] ?? team.logBodies;
  function open(sessionId = host.sessionId) {
    const context = { ...host, sessionId };
    return createSession(context, [
      member(state, "codex", v.offline, host.peerModel), member(state, "antigravity", v.offline, host.peerModel),
    ], receipts(state, context, bodies));
  }

  if (command === "instructions") {
    console.log(instructions(host, team));
    return;
  }
  if (command === "report") {
    if (!v.session || !v.dispatch) throw new Error("report requires --session and --dispatch; pipe a JSON report to stdin");
    report(state, host, v.dispatch, await json(process.stdin));
    return;
  }
  if (command === "mcp") {
    const { serve } = await import("./mcp.ts");
    serve({ host, team, open, toolsOnly: v["tools-only"] });
    return;
  }
  const question = v.stdin ? input.parse(await json(process.stdin)) : { message: positionals[0] };
  const request: AskRequest = { ...question, requestId: v.request ?? randomUUID() };
  const cancel = new AbortController();
  const stop = () => cancel.abort();
  process.once("SIGINT", stop);
  try {
    if (command === "run") {
      if (v.offline) throw new Error("run requires configured CLIs. Use ask or review --offline for fixtures.");
      const { runTeam } = await import("./run.ts");
      console.error(`Libra session ${host.sessionId} | ${state}`);
      const delivered = new Set<string>();
      const result = await runTeam({
        host, origin, team, state, journal: receipts(state, host, bodies),
        toolsOnly: v["tools-only"], signal: cancel.signal, request: v.resume ? undefined : request,
        notify(event, dispatchId) {
          if (event === "delivery") delivered.add(dispatchId);
          console.error(`Libra ${event} ${dispatchId}`);
        },
      });
      // A model can claim success in prose. Show the host's independent record for this run.
      const deliveries = delivered.size ? activity(state, projectId, host.sessionId)
        .filter(row => delivered.has(String(row.dispatchId)))
        .map(({ taskId, dispatchId, status, verification, acceptance, artifact }) =>
          ({ taskId, dispatchId, status, verification, acceptance, artifact })) : [];
      console.log(v.json ? JSON.stringify({ ...result, deliveries }) : result.text);
      if (deliveries.length && !v.json) {
        console.error("Libra 宿主验收记录（pending 表示尚未验收，unverified 表示尚未核验）");
        for (const row of deliveries) {
          console.error(`${row.artifact} | 交付 ${row.status} | 验证 ${row.verification} | 验收 ${row.acceptance}`);
        }
      }
      return;
    }
    if (command !== "ask" && command !== "review") throw new Error("Unknown command");
    const result = await open()[command](request, cancel.signal);
    if (v.json) console.log(JSON.stringify(result));
    else if (result.status === "answered") console.log(result.text);
    else console.error(result.reason);
    if (result.status !== "answered") process.exitCode = 1;
  } finally {
    process.removeListener("SIGINT", stop);
  }
}
