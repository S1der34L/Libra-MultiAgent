import { runAppServerTurn, parseStructuredOutput } from "../../vendor/codex-plugin-antigravity/scripts/lib/codex.mjs";
import type { Worker } from "../../packages/protocol/index.ts";

export function codex(cwd: string, model?: string): Worker {
  return {
    id: "codex",
    async run({ prompt, schema }) {
      const turn = await runAppServerTurn(cwd, {
        prompt, model, sandbox: "read-only", persistThread: false, outputSchema: schema
      });
      if (turn.status !== 0) throw new Error("Codex turn failed");
      const { parsed, parseError } = parseStructuredOutput(turn.finalMessage);
      if (parseError) throw new Error("Codex returned invalid JSON");
      return parsed;
    },
  };
}
