import { runAppServerTurn, parseStructuredOutput } from "../../vendor/codex-plugin-antigravity/scripts/lib/codex.mjs";
import { CodexAppServerClient } from "../../vendor/codex-plugin-antigravity/scripts/lib/app-server.mjs";
import type { AppServerNotification } from "../../vendor/codex-plugin-antigravity/scripts/lib/app-server-protocol.d.ts";
import { UnknownPeerState, type Peer, type Worker } from "../../packages/protocol/index.ts";

export function codex(cwd: string, model?: string): Worker & Peer {
  return {
    id: "codex",
    // A dedicated connection lets us interrupt exactly this turn and keep it out of the shared Broker.
    async answer(prompt, signal) {
      signal.throwIfAborted();
      const client = await CodexAppServerClient.connect(cwd, {
        disableBroker: true, env: { ...process.env, LIBRA_RESPONDER: "1" },
        capabilities: { experimentalApi: true },
      });
      let active: { threadId: string; turnId: string } | undefined;
      const stop = () => {
        if (active) void client.request("turn/interrupt", active).catch(() => {});
        void client.close();
      };
      try {
        signal.throwIfAborted();
        signal.addEventListener("abort", stop, { once: true });
        const { config } = await client.request("config/read", { includeLayers: false, cwd });
        const servers = Object.keys(config?.mcp_servers ?? {});
        signal.throwIfAborted();
        const { thread, instructionSources } = await client.request("thread/start", {
          cwd, model: model ?? null, ephemeral: true, sandbox: "read-only", approvalPolicy: "never",
          environments: [], allowProviderModelFallback: false,
          config: {
            "features.shell_tool": false, "features.apps": false, "features.view_image": false,
            "features.goals": false, "features.multi_agent": false, "features.memories": false,
            "features.plugins": false, "features.remote_plugin": false, "features.hooks": false,
            ...Object.fromEntries(servers.map(name => [`mcp_servers.${name}.enabled`, false])),
            web_search: "disabled", project_doc_max_bytes: 0, "skills.include_instructions": false,
          },
        });
        signal.throwIfAborted();
        // project_doc_max_bytes does not cover global AGENTS.md instructions.
        if (instructionSources?.length) {
          throw new Error("Codex 已加载额外指令。请为答疑端指定不含 AGENTS.md 的独立 CODEX_HOME。");
        }
        let text = "";
        let totalTokens: number | undefined;
        const finished = new Promise<void>((resolve, reject) => {
          client.setNotificationHandler(({ method, params }: AppServerNotification) => {
            if (params.threadId !== thread.id) return;
            if (method === "item/completed" && params.item.type === "agentMessage" &&
                params.item.phase !== "commentary") text = params.item.text;
            if (method === "thread/tokenUsage/updated") totalTokens = params.tokenUsage.total.totalTokens;
            if (method === "error" && !params.willRetry) reject(new Error(params.error.message));
            if (method === "turn/completed") {
              if (params.turn.status === "completed") resolve();
              else reject(new Error(params.turn.error?.message ?? `Codex turn ${params.turn.status}`));
            }
          });
        });
        const started = client.request("turn/start", {
          threadId: thread.id, input: [{ type: "text", text: prompt, text_elements: [] }],
        }).then(({ turn }) => {
          active = { threadId: thread.id, turnId: turn.id };
        }, error => {
          if (error.rpcCode !== undefined) throw error;
          throw new UnknownPeerState(error.message, { cause: error });
        });
        await Promise.race([
          Promise.all([started, finished]),
          client.exitPromise.then(() => {
            throw new UnknownPeerState("Codex connection closed before completion");
          }),
        ]);
        return { text, totalTokens };
      } finally {
        signal.removeEventListener("abort", stop);
        await client.close();
      }
    },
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
