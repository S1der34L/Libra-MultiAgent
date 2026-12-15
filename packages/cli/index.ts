import { collectInitial } from "../core/index.ts";
import { binaryAvailable } from "../../vendor/codex-plugin-antigravity/scripts/lib/process.mjs";

const mode = process.argv[2];
if (["ask", "review", "delegate", "models", "run", "mcp", "instructions", "log", "report"].includes(mode)) {
  try {
    const { runCli } = await import("./ask.ts");
    await runCli(mode, process.argv.slice(3));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
} else if (mode === "doctor") {
  const available = { codex: binaryAvailable("codex"), agy: binaryAvailable("agy", ["--version"], { shell: false }) };
  console.log(JSON.stringify(available, null, 2));
  if (!available.codex.available || !available.agy.available) process.exitCode = 1;
} else if (mode === "demo") {
  // Simulated initial agreement from the design appendix. Neither worker calls a model.
  const result = await collectInitial({
    host: "cli",
    assignment: {
      prompt: "等待超时是否足以证明原任务已经终止？",
      schema: {
        type: "object", additionalProperties: false, required: ["position"],
        properties: { position: { enum: ["yes", "no", "unknown"] } }
      },
    },
    workers: [
      { id: "fixture-A", run: async () => ({ position: "yes" }) },
      { id: "fixture-B", run: async () => ({ position: "yes" }) }
    ],
  });
  console.log(JSON.stringify({ mode: "offline", ...result }, null, 2));
  if (result.status !== "collected") process.exitCode = 1;
  else console.log("两份初判均已收齐。两人一致仍需查证。参见设计文档第 6 节的反例。");
} else {
  console.error("Usage: node packages/cli/index.ts <doctor|demo|ask|review|delegate|models|run|mcp|instructions|log|report>");
  process.exitCode = 2;
}
