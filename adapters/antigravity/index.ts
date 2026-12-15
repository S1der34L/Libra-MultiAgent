import { execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { turnUsage, UnknownPeerState, type Channel, type Peer, type Reply, type Worker } from "../../packages/protocol/index.ts";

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

function finalReply(stdout: string, failure?: Error, structured = false) {
  const last = stdout.trimEnd().split("\n").at(-1);
  if (!last) throw failure ?? new UnknownPeerState("Antigravity connection closed without a result");
  let event;
  try {
    event = JSON.parse(last);
  } catch (cause) {
    throw new UnknownPeerState("Invalid Antigravity result event", { cause });
  }
  const result = event.result;
  if (event.event !== "result" || !result || ["RUNNING", "WAITING"].includes(result.status)) {
    throw new UnknownPeerState("Missing final Antigravity result");
  }
  if (result.status !== "SUCCESS") throw new Error(result.error || `Antigravity: ${result.status}`);
  if (!result.response && result.denied_actions?.length) throw new Error("Antigravity denied the requested tool");
  if (failure) throw failure;
  if (structured && !result.structured_output) throw new Error("Missing structured Antigravity delivery");
  return { text: structured ? JSON.stringify(result.structured_output) : result.response, totalTokens: result.usage?.total_tokens,
    ...(typeof result.model === "string" ? { model: result.model } : {}) };
}

// stream-json keeps a single native conversation open while the owner receives worker events.
async function chat(file: string, args: string[], cwd: string, signal: AbortSignal, prompt: string, channel: Channel) {
  const child = spawn(file, args, { cwd, signal, windowsHide: true, env: { ...process.env, LIBRA_RESPONDER: "1" } });
  let failure: Error | undefined;
  let stderr = "";
  child.on("error", error => { failure = error; });
  child.stdin.on("error", error => { failure = error; });
  child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-2048); });
  const exit = new Promise<number | null>(resolve => child.once("close", resolve));
  let reply: Reply | undefined;
  let previousTokens: number | undefined = 0;
  let done = false;
  const lines = createInterface({ input: child.stdout });
  try {
    child.stdin.write(userTurn(prompt));
    for await (const line of lines) {
      if (!line.trim()) continue;
      const { event } = JSON.parse(line);
      if (event === "init" && !signal.aborted) channel.onStart?.();
      if (event !== "result") continue;
      reply = finalReply(line, undefined, !!channel.outputSchema);
      const followup = await channel.next?.({ ...reply, totalTokens: turnUsage(reply.totalTokens, previousTokens) });
      previousTokens = reply.totalTokens;
      if (followup === undefined) {
        done = true;
        child.stdin.end();
      } else child.stdin.write(userTurn(followup));
    }
    const status = await exit;
    if (failure) throw failure;
    if (!done || !reply || status !== 0) throw new UnknownPeerState(`Antigravity conversation closed. ${stderr}`);
    return reply;
  } finally {
    lines.close();
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
}

export function antigravity(
  cwd: string, model?: string, [file, ...args]: [string, ...string[]] = ["agy"],
  channel?: Channel,
): Worker & Peer {
  const common = [
    ...args, "--mode=plan", "--sandbox", "--disable-slash-commands",
    ...(model ? ["--model", model] : []),
  ];
  return {
    id: "antigravity",
    async answer(prompt, signal) {
      signal.throwIfAborted();
      // One stdin event, then EOF. No question in argv, history resume, or schema.
      const flags = [
        ...common, "--settings", settings(cwd, channel),
        ...(channel?.outputSchema ? ["--json-schema", JSON.stringify(channel.outputSchema)] : []),
        "--input-format=stream-json", "--output-format=stream-json",
      ];
      if (channel) return chat(file, flags, cwd, signal, prompt, channel);
      const proc = execute(file, flags, { cwd, signal, windowsHide: true, maxBuffer: 2 ** 20,
        env: { ...process.env, LIBRA_RESPONDER: "1" } });
      proc.child.stdin?.end(userTurn(prompt));
      return proc.then(
        ({ stdout }) => finalReply(stdout),
        error => finalReply(error.stdout ?? "", error),
      );
    },
    async run({ prompt, schema }) {
      // Fresh print session. Plan mode alone does not isolate a filesystem.
      const proc = execute(file, [
        ...common, "--output-format=json", "--json-schema", JSON.stringify(schema), "--print-timeout=120s",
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
