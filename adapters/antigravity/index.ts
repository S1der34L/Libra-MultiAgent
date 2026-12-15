import { execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  NotDispatched, turnUsage, UnknownPeerState, type Channel, type Execution, type ModelTrace,
  type Peer, type Reply, type Worker,
} from "../../packages/protocol/index.ts";
import { antigravityChoice, modelArgs } from "./models.ts";

const execute = promisify(execFile);
function settings(cwd: string, channel?: Channel) {
  const deny = ["read_file(*)", "write_file(*)", "command(*)", "read_url(*)", "execute_url(*)", "download_url(*)"];
  const allow: string[] = [];
  if (channel?.tools.length) {
    const config = join(cwd, ".agents");
    mkdirSync(config, { recursive: true });
    const tools = Object.fromEntries(channel.tools.map(tool => [tool, { eager: true }]));
    writeFileSync(join(config, "mcp_config.json"), JSON.stringify({ mcpServers: { librateam: {
      command: channel.command, args: channel.args, tools, timeoutSeconds: 600,
    } } }), { flag: "wx", mode: 0o600 });
    allow.push(...channel.tools.map(tool => `mcp(librateam/${tool})`));
  } else deny.push("mcp(*)");
  return JSON.stringify({ toolPermission: allow.length ? "request-review" : "strict", permissions: { deny, allow } });
}

function userTurn(content: string) {
  return JSON.stringify({ event: "user", message: { content } }) + "\n";
}

interface StreamResult {
  status: string;
  response: string;
  error?: string;
  usage?: { total_tokens?: number };
  model?: string;
  effort?: string;
  denied_actions?: unknown[];
  structured_output?: unknown;
}

function parseEvent(line: string): {
  event: string;
  init?: Pick<StreamResult, "model" | "effort">;
  step_update?: Parameters<typeof observeStep>[0];
  result?: StreamResult;
} {
  try {
    return JSON.parse(line);
  } catch (cause) {
    throw new UnknownPeerState("Invalid Antigravity stream event", { cause });
  }
}

export function observeStep(step: {
  state?: string; step_type?: string; tool_info?: {
    name: string; parameters?: { CommandLine?: string }; exit_code?: number;
    output?: string; error?: { message?: string };
  };
}, execution: Execution) {
  const tool = step.tool_info;
  if (step.state !== "DONE" || step.step_type !== "tool" || !tool) return;
  const error = tool.error?.message;
  if (error && /permission denied|approval required|denied by policy/i.test(error)) {
    execution.denied.push(error);
  }
  if (tool.name !== "run_command") return;
  const command = tool.parameters?.CommandLine;
  const exitCode = tool.exit_code ?? null;
  if (command) execution.commands.push({
    command, output: tool.output, error, exitCode,
    status: tool.error || exitCode ? "failed" : exitCode === 0 ? "succeeded" : "unverified",
  });
}

function finalReply(result: StreamResult | undefined, structured = false) {
  if (!result || ["RUNNING", "WAITING"].includes(result.status)) {
    throw new UnknownPeerState("Missing final Antigravity result");
  }
  if (result.status !== "SUCCESS") throw new Error(result.error || `Antigravity: ${result.status}`);
  if (!result.response && result.denied_actions?.length) throw new Error("Antigravity denied the requested tool");
  if (structured && !result.structured_output) throw new Error("Missing structured Antigravity delivery");
  return { text: structured ? JSON.stringify(result.structured_output) : result.response, totalTokens: result.usage?.total_tokens,
    ...(typeof result.model === "string" ? { model: result.model } : {}) };
}

async function chat(
  file: string, args: string[], cwd: string, signal: AbortSignal, prompt: string,
  selection?: ModelTrace, channel?: Channel, execution?: Execution,
) {
  const env: NodeJS.ProcessEnv = { ...process.env, LIBRA_RESPONDER: "1" };
  for (const key of ["CODEX_THREAD_ID", "CODEX_SESSION_ID", "CODEX_TOOL_CALL_ID", "CODEX_MCP_PARENT_BINDING", "CODEX_APP_TOOLS_PIPE_PATH"]) {
    delete env[key];
  }
  const child = spawn(file, [...args, "--input-format=stream-json", "--output-format=stream-json"],
    { cwd, signal, windowsHide: true, env });
  let failure: Error | undefined;
  let stderr = "";
  child.on("error", error => { failure = error; });
  child.stdin.on("error", error => { failure = error; });
  child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-2048); });
  const exit = new Promise<number | null>(resolve => child.once("close", resolve));
  let reply: Reply | undefined;
  let previousTokens: number | undefined = 0;
  let done = false;
  let started = false;
  const lines = createInterface({ input: child.stdout });
  try {
    if (channel?.next) child.stdin.write(userTurn(prompt));
    else child.stdin.end(userTurn(prompt));
    for await (const line of lines) {
      if (!line.trim()) continue;
      signal.throwIfAborted();
      const { event, step_update, init, result } = parseEvent(line);
      if (selection && (event === "init" || event === "result")) {
        const reported = event === "init" ? init : result;
        if (typeof reported?.model === "string") selection.confirmed.model = reported.model;
        if (typeof reported?.effort === "string") selection.confirmed.effort = reported.effort;
        const { launched, confirmed } = selection;
        if ((launched?.model && confirmed.model && launched.model !== confirmed.model) ||
            (launched?.effort && confirmed.effort && launched.effort !== confirmed.effort)) {
          const reason = `Antigravity 确认的模型或强度和请求不符。请用 models 核对选项。${JSON.stringify(selection)}`;
          throw event === "init" ? new UnknownPeerState(reason) : new Error(reason);
        }
      }
      if (event === "init" && !started) {
        started = true;
        channel?.onStart?.();
        execution?.onStart();
      }
      if (event === "step_update" && step_update && execution) observeStep(step_update, execution);
      if (event !== "result") continue;
      if (execution && result?.denied_actions?.length) {
        for (const action of result.denied_actions) execution.denied.push(typeof action === "string" ? action : JSON.stringify(action));
      }
      reply = finalReply(result, !!channel?.outputSchema);
      const followup = await channel?.next?.({ ...reply, totalTokens: turnUsage(reply.totalTokens, previousTokens) });
      previousTokens = reply.totalTokens;
      if (followup === undefined) {
        done = true;
        if (channel?.next) child.stdin.end();
      } else child.stdin.write(userTurn(followup));
    }
    const status = await exit;
    if (failure) throw failure;
    if (!started && !reply && status && stderr.trim()) throw new NotDispatched(stderr.trim());
    if (!done || !reply || status !== 0) throw new UnknownPeerState(`Antigravity conversation closed. ${stderr}`);
    if (execution && !started) throw new UnknownPeerState("Antigravity did not confirm startup");
    return reply;
  } finally {
    lines.close();
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
}

// Development inherits the authorized workspace, project settings, native tools
// and approval policy. It never enters the isolated consultation path below.
export function develop(cwd: string, execution: Execution): Peer {
  return {
    id: "antigravity",
    async answer(prompt, signal, _tool, selection) {
      const launch = await antigravityChoice(cwd, selection?.requested ?? {}, signal);
      signal.throwIfAborted();
      if (selection) selection.launched = launch;
      return chat("agy", modelArgs(launch), cwd, signal, prompt, selection, undefined, execution);
    },
  };
}

export function antigravity(
  cwd: string, model?: string, [file, ...args]: [string, ...string[]] = ["agy"],
  channel?: Channel,
): Worker & Peer {
  const common = [...args, "--mode=plan", "--sandbox", "--disable-slash-commands"];
  return {
    id: "antigravity",
    async answer(prompt, signal, _tool, selection) {
      signal.throwIfAborted();
      const launch = selection ? await antigravityChoice(cwd, selection.requested, signal) : { model };
      signal.throwIfAborted();
      const flags = [
        ...common, ...modelArgs(launch), "--settings", settings(cwd, channel),
        ...(channel?.outputSchema ? ["--json-schema", JSON.stringify(channel.outputSchema)] : []),
      ];
      if (selection) selection.launched = launch;
      return chat(file, flags, cwd, signal, prompt, selection, channel);
    },
    async run({ prompt, schema }) {
      // Fresh print session. Plan mode alone does not isolate a filesystem.
      const proc = execute(file, [
        ...common, ...modelArgs({ model }), "--output-format=json", "--json-schema", JSON.stringify(schema), "--print-timeout=120s",
        "--print", prompt
      ], { cwd, windowsHide: true, timeout: 130_000, maxBuffer: 2 ** 20 });
      proc.child.stdin?.end();
      const { stdout } = await proc;
      const result = JSON.parse(stdout);
      if (result?.status !== "SUCCESS" || result.structured_output == null) {
        throw new Error("Antigravity did not return a structured result");
      }
      return result.structured_output;
    },
  };
}
