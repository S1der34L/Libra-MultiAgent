import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Worker } from "../../packages/protocol/index.ts";

const execute = promisify(execFile);

export function antigravity(cwd: string, model?: string): Worker {
  return {
    id: "antigravity",
    async run({ prompt, schema }) {
      // Fresh print session. Plan mode alone does not isolate a filesystem.
      const proc = execute("agy", [
        "--mode=plan", "--sandbox", "--disable-slash-commands",
        "--output-format=json", "--json-schema", JSON.stringify(schema),
        "--print-timeout=120s", ...(model ? ["--model", model] : []),
        "--print", prompt
      ], { cwd, timeout: 130_000, maxBuffer: 2 ** 20 });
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
