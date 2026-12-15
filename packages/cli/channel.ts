import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { globSync, statSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { antigravity } from "../../adapters/antigravity/index.ts";
import { codex } from "../../adapters/codex/index.ts";
import { toolsFor } from "../core/ask.ts";
import { modelTrace, NotDispatched, selectModel, type Channel, type Member, type Peer } from "../protocol/index.ts";
import { serve, type Binding } from "./mcp.ts";
import { isolated } from "./peers.ts";

// The native CLI owns one end of a private local pipe. The other end is permanently
// bound to this session and role, never selected by arguments from the model.
export function managedPeer(
  state: string, id: Member, binding: Binding, events: Pick<Channel, "next" | "onStart" | "outputSchema">,
): Peer {
  return {
    id,
    async answer(prompt, signal, tool, selection) {
      return isolated(state, id, signal, async cwd => {
        // agy creates an empty mcp_config.json even for a new, unconfigured profile.
        const config = join(homedir(), ".gemini", "config");
        if (id === "antigravity" && globSync(
          ["mcp_config.json", "hooks.json", "plugins/*/plugin.json"], { cwd: config },
        ).some(file => statSync(join(config, file)).size > 0)) {
          throw new NotDispatched("受管 Antigravity 需独立用户目录，请勿加载全局 MCP、插件或钩子。");
        }
        const pipe = process.platform === "win32" ? `\\\\.\\pipe\\libra-${randomUUID()}` : join(cwd, "mcp.sock");
        const sockets = new Set<Socket>();
        const listener = createServer(socket => {
          sockets.add(socket);
          const connection = serve(binding, socket);
          socket.once("close", () => { sockets.delete(socket); void connection.close(); });
        });
        const channel: Channel = {
          command: process.execPath, args: [join(import.meta.dirname, "bridge.ts"), pipe],
          tools: toolsFor(binding.host, !!binding.delegate), ...events,
        };
        listener.listen(pipe);
        await once(listener, "listening");
        try {
          const agent = id === "codex" ? codex(cwd, undefined, channel) : antigravity(cwd, undefined, ["agy"], channel);
          return await agent.answer(prompt, signal, tool, selection ?? modelTrace(selectModel(binding.team[id], {})));
        } finally {
          for (const socket of sockets) socket.destroy();
          listener.close();
        }
      });
    },
  };
}
