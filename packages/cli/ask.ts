import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { globSync, mkdirSync, mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve, join } from "node:path";
import { json } from "node:stream/consumers";
import { parseArgs, promisify } from "node:util";
import { z } from "zod";
import { antigravity } from "../../adapters/antigravity/index.ts";
import { codex } from "../../adapters/codex/index.ts";
import { createAsk } from "../core/index.ts";
import type { AskHost, Peer } from "../protocol/index.ts";

const state = resolve(process.env.LIBRA_HOME ?? join(import.meta.dirname, "../../.libra"));
const execute = promisify(execFile);

const input = z.strictObject({
  message: z.string(),
  constraints: z.array(z.string()).optional(),
  excerpts: z.array(z.strictObject({
    source: z.string(), version: z.string(), text: z.string(), shareWith: z.string(),
  })).optional(),
});

async function prepareAntigravity(cwd: string, signal: AbortSignal) {
  // Global rules enter the model context before tool permissions apply.
  const rules = globSync([
    "{AGENTS,GEMINI}.md", "config/{AGENTS,GEMINI}.md", "config/rules.json",
    "config/rules/*.md", "config/plugins/*/rules/*.md",
  ], { cwd: join(homedir(), ".gemini") });
  if (rules.length) throw new Error("Antigravity 检测到全局规则。请为答疑端配置不含全局规则的独立用户目录。");

  // Stop ancestor rule discovery at this empty repo. Never inherit the host's GIT_DIR.
  await execute("git", ["init", "--quiet", "--template="], {
    cwd, signal, windowsHide: true,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: cwd, USERPROFILE: cwd },
  });
}

function member(id: "codex" | "antigravity", offline: boolean, model?: string): Peer {
  return {
    id,
    async answer(prompt, signal) {
      if (offline) {
        return { text: `[离线模拟 · ${id}] 等待超时只能说明等待结束。先查原任务，状态未知时不要重发。` };
      }
      const root = join(state, "peers");
      mkdirSync(root, { recursive: true });
      const cwd = mkdtempSync(join(root, id + "-"));
      try {
        if (id === "antigravity") await prepareAntigravity(cwd, signal);
        const adapter = id === "codex" ? codex : antigravity;
        return await adapter(cwd, model).answer(prompt, signal);
      } finally {
        // On Windows agy can release the working directory after its process exits.
        await rm(cwd, { recursive: true, force: true, maxRetries: 5 });
      }
    },
  };
}

export async function runAskHost(mode: "ask" | "mcp", args: string[]) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: {
      from: { type: "string" }, model: { type: "string" },
      offline: { type: "boolean", default: false }, stdin: { type: "boolean" },
      project: { type: "string" }, session: { type: "string" }, request: { type: "string" },
      "max-dispatches": { type: "string" }, "timeout-ms": { type: "string" }, "max-bytes": { type: "string" },
    },
  });
  if ((values.from !== "codex" && values.from !== "antigravity") ||
      positionals.length !== (mode === "ask" && !values.stdin ? 1 : 0) ||
      (mode === "mcp" && (values.stdin || values.request !== undefined))) {
    throw new Error(`Usage: ${mode} --from <codex|antigravity> [--offline] [--model <peer-model>]${mode === "ask" ? ' ("message" | --stdin)' : ""}`);
  }
  const role = process.env.LIBRA_RESPONDER === "1" ? "responder" : "owner";
  const memberId = values.from;
  async function open(sessionId = values.session) {
    const host: AskHost = {
      projectId: values.project ?? process.cwd(), sessionId: sessionId ?? randomUUID(),
      memberId, role,
      timeoutMs: values["timeout-ms"] === undefined ? undefined : Number(values["timeout-ms"]),
      maxBytes: values["max-bytes"] === undefined ? undefined : Number(values["max-bytes"]),
      maxDispatches: values["max-dispatches"] === undefined ? undefined : Number(values["max-dispatches"]),
    };
    const reserve = sessionId ? (await import("./receipts.ts")).receipts(state, host) : undefined;
    return createAsk(host, [
      member("codex", values.offline, values.model), member("antigravity", values.offline, values.model),
    ], reserve);
  }

  if (mode === "mcp") {
    const { serve } = await import("./mcp.ts");
    serve(memberId, role === "owner" ? open : undefined);
    return;
  }
  const ask = await open();
  const question = values.stdin ? input.parse(await json(process.stdin)) : { message: positionals[0] };
  const cancel = new AbortController();
  const stop = () => cancel.abort();
  process.once("SIGINT", stop);
  try {
    const result = await ask({ ...question, requestId: values.request ?? randomUUID() }, cancel.signal);
    if (result.status !== "answered") throw new Error(result.reason);
    console.log(result.text);
  } finally {
    process.removeListener("SIGINT", stop);
  }
}
