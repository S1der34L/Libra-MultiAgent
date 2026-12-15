import { runAppServerTurn, parseStructuredOutput } from "../../vendor/codex-plugin-antigravity/scripts/lib/codex.mjs";
import { CodexAppServerClient } from "../../vendor/codex-plugin-antigravity/scripts/lib/app-server.mjs";
import { readModels } from "../../vendor/codex-plugin-antigravity/scripts/lib/models.mjs";
import type { AppServerNotification } from "../../vendor/codex-plugin-antigravity/scripts/lib/app-server-protocol.d.ts";
import { NotDispatched, turnUsage, UnknownPeerState, type Channel, type ModelChoice, type Peer, type Reply, type Worker } from "../../packages/protocol/index.ts";

export async function codexModels(cwd: string, signal: AbortSignal) {
  const client = await CodexAppServerClient.connect(cwd, { disableBroker: true, capabilities: { experimentalApi: true } });
  const stop = () => { void client.close(); };
  try {
    signal.throwIfAborted();
    signal.addEventListener("abort", stop, { once: true });
    const { config } = await client.request("config/read", { includeLayers: false, cwd });
    return { configured: { model: config?.model, effort: config?.model_reasoning_effort }, models: await readModels(client) };
  } finally {
    signal.removeEventListener("abort", stop);
    await client.close();
  }
}

export function resolveCodex(
  { model, effort }: ModelChoice, configured: string | undefined,
  models: { model: string; efforts: string[]; defaultEffort?: string | null; isDefault?: boolean }[],
): ModelChoice {
  const target = model ?? configured ?? models.find(m => m.isDefault)?.model;
  const entry = models.find(m => m.model === target);
  if (!entry) throw new NotDispatched(`Codex 无法确认 ${target ?? "默认模型"}。可选模型 ${models.map(m => m.model).join(", ")}`);
  if (effort && !entry.efforts.includes(effort)) {
    throw new NotDispatched(`${target} 不支持 ${effort}。可选强度 ${entry.efforts.join(", ") || "无"}`);
  }
  // config/read can contain an effort for a different model. A model override
  // must not inherit that value, even if the new model happens to support it.
  const level = effort ?? (entry.efforts.length ? entry.defaultEffort : undefined);
  return { ...(model && { model }), ...(level && { effort: level }) };
}

export function codex(cwd: string, model?: string, channel?: Channel): Worker & Peer {
  return {
    id: "codex",
    // A dedicated connection lets us interrupt exactly this turn and keep it out of the shared Broker.
    async answer(prompt, signal, _tool, selection) {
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
        const requested = selection?.requested ?? { model };
        const launch = requested.model || requested.effort
          ? resolveCodex(requested, config?.model, await readModels(client)) : {};
        signal.throwIfAborted();
        if (selection) selection.launched = launch;
        const { thread, instructionSources, model: actualModel, reasoningEffort } = await client.request("thread/start", {
          cwd, model: launch.model ?? null, ephemeral: true, sandbox: "read-only", approvalPolicy: "never",
          environments: [], allowProviderModelFallback: false,
          config: {
            ...(launch.effort && { model_reasoning_effort: launch.effort }),
            "features.shell_tool": false, "features.apps": false, "features.view_image": false,
            "features.goals": false, "features.multi_agent": false, "features.memories": false,
            "features.plugins": false, "features.remote_plugin": false, "features.hooks": false,
            ...Object.fromEntries(servers.map(name => [`mcp_servers.${name}.enabled`, false])),
            ...(channel?.tools.length ? {
              "mcp_servers.libra_team.command": channel.command,
              "mcp_servers.libra_team.args": channel.args,
              "mcp_servers.libra_team.enabled": true,
              "mcp_servers.libra_team.enabled_tools": channel.tools,
              ...(channel.tools.includes("delegate") ? {
                "mcp_servers.libra_team.tools.delegate.approval_mode": "approve",
              } : {}),
              "mcp_servers.libra_team.tool_timeout_sec": 600,
            } : {}),
            web_search: "disabled", project_doc_max_bytes: 0, "skills.include_instructions": false,
          },
        });
        signal.throwIfAborted();
        if (selection) selection.confirmed = { model: actualModel ?? null, effort: reasoningEffort ?? null };
        if ((launch.model && actualModel && launch.model !== actualModel) ||
            (launch.effort && reasoningEffort && launch.effort !== reasoningEffort)) {
          throw new NotDispatched(`Codex 确认的模型或强度不符 (${actualModel}, ${reasoningEffort})`);
        }
        // project_doc_max_bytes does not cover global AGENTS.md instructions.
        if (instructionSources?.length) {
          throw new NotDispatched("Codex 已加载额外指令。请为答疑端指定不含 AGENTS.md 的独立 CODEX_HOME。");
        }
        let reply: Reply;
        let previousTokens: number | undefined = 0;
        let next: string | undefined = prompt;
        do {
          const input = next;
          signal.throwIfAborted();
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
            threadId: thread.id, input: [{ type: "text", text: input, text_elements: [] }],
            ...(launch.effort && { effort: launch.effort }),
            outputSchema: channel?.outputSchema,
          }).then(({ turn }) => {
            active = { threadId: thread.id, turnId: turn.id };
            if (!signal.aborted) channel?.onStart?.();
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
          active = undefined;
          reply = { text, totalTokens, model: actualModel };
          next = await channel?.next?.({ ...reply, totalTokens: turnUsage(totalTokens, previousTokens) });
          previousTokens = totalTokens;
        } while (next !== undefined);
        return reply;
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
