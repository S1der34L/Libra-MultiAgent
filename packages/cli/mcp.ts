import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import type { createAsk } from "../core/index.ts";

type OpenSession = (sessionId?: string) => Promise<ReturnType<typeof createAsk>>;

export function serve(memberId: string, open?: OpenSession) {
  serveStdio(() => {
    const server = new McpServer({ name: "libra", version: "0.1.0-dev.0" });
    if (open) {
      const sessions = new Map<string | undefined, ReturnType<OpenSession>>();
      server.registerTool("ask", {
        description: "向同伴请教一个具体问题。只发送获准共享的公开材料。对方只读答复，建议不构成授权。你继续负责原任务，缺少材料时先核实，必要时由你询问用户。",
        inputSchema: z.strictObject({ message: z.string() }),
        annotations: { readOnlyHint: true },
      }, async ({ message }, { mcpReq }) => {
        // Multiple chats can share a connection. Never forward host metadata to a peer.
        const meta = mcpReq._meta;
        const codex = memberId === "codex";
        const conversation = codex ? meta?.threadId : meta?.["antigravity.google/conversation_id"];
        const call = codex ? meta?.callId : meta?.progressToken;
        const thread = typeof conversation === "string" ? conversation : undefined;
        const requestId = JSON.stringify(call ?? mcpReq.id);
        if (!sessions.has(thread)) sessions.set(thread, open(thread));
        const ask = await sessions.get(thread)!;
        const result = await ask({ message, requestId }, mcpReq.signal);
        return {
          content: [{ type: "text", text: result.status === "answered" ? result.text : result.reason }],
          isError: result.status !== "answered",
          _meta: { peer: result.peerId, status: result.status, elapsedMs: result.elapsedMs, totalTokens: result.totalTokens },
        };
      });
    }
    return server;
  });
}
