import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { UnknownPeerState, type Peer, type Worker } from "../../packages/protocol/index.ts";

const execute = promisify(execFile);
const responderSettings = JSON.stringify({
  toolPermission: "strict",
  permissions: { deny: [
    "read_file(*)", "write_file(*)", "command(*)", "mcp(*)",
    "read_url(*)", "execute_url(*)", "download_url(*)",
  ] },
});

function finalReply(stdout: string, failure?: Error) {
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
  if (failure) throw failure;
  return { text: result.response, totalTokens: result.usage?.total_tokens };
}

export function antigravity(
  cwd: string, model?: string, [file, ...args]: [string, ...string[]] = ["agy"],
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
      const proc = execute(file, [
        ...common, "--settings", responderSettings,
        "--input-format=stream-json", "--output-format=stream-json",
      ], { cwd, signal, windowsHide: true, maxBuffer: 2 ** 20,
        env: { ...process.env, LIBRA_RESPONDER: "1" } });
      proc.child.stdin?.end(JSON.stringify({ event: "user", message: { content: prompt } }) + "\n");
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
