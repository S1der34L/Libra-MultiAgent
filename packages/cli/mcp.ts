import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio, StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import type { Duplex } from "node:stream";
import { toolsFor } from "../core/ask.ts";
import type { AskHost, AskResult, Delegation, Tool } from "../protocol/index.ts";
import { deliveryPaths, instructions, toolDescriptions, type Team } from "./team.ts";

export type Accepted = {
  status: "accepted"; text: string; peerId: string; taskId: string; dispatchId: string;
  elapsedMs: number; totalTokens: null; model: null;
};
export type Handler = (request: Delegation, signal?: AbortSignal) => Promise<AskResult | Accepted>;
const message = z.strictObject({ message: z.string() });
const delegation = (paths: string[]) => message.extend({
  deliverable: z.string().trim().min(1).optional(),
  dependencies: z.array(z.string().trim().min(1)).optional().describe("需要事先满足的条件，无依赖时省略"),
  acceptance: z.array(z.string().trim().min(1)).optional(),
  ...(paths.length ? {
    paths: z.array(z.enum(paths)).optional().describe("仅选需要交给同伴完成的文件，省略时只交回建议"),
  } : {}),
  reworkOf: z.uuidv4().or(z.literal("")).optional().describe("新任务留空。仅返工时填写原 taskId"),
});
export interface Binding {
  host: AskHost;
  team: Team;
  toolsOnly?: boolean;
  open: (session?: string) => Partial<Record<Tool, Handler>>;
  // Only the managed host can supply a tested return channel.
  delegate?: Handler;
}

export function serve(binding: Binding, socket?: Duplex) {
  const { host, team, open, delegate } = binding;
  const guidance = binding.toolsOnly ? undefined : instructions(host, team, !!delegate);
  const tools = toolsFor(host, !!delegate);
  // agy 1.5.31 omits initialize.instructions from its first model turn. Pin the same
  // policy to one eager declaration there, never to a peer's question or review.
  const eager = host.memberId === "antigravity" && guidance
    ? tools.includes("review") ? "review" : tools[0] : undefined;
  return serveStdio(() => {
    const server = new McpServer({ name: "libra", version: "0.3.0" }, { instructions: guidance });
    const sessions = new Map<string | undefined, ReturnType<typeof open>>();
    for (const tool of tools) {
      server.registerTool(tool, {
        description: toolDescriptions[tool] + (tool === eager ? "\n" + guidance : ""),
        inputSchema: tool === "delegate" ? delegation(deliveryPaths(host, team)) : message,
        annotations: { readOnlyHint: tool !== "delegate" },
      }, async (input, { mcpReq }) => {
        // Multiple chats can share a connection. No host metadata goes into a prompt.
        const meta = mcpReq._meta;
        const codex = host.memberId === "codex";
        const conversation = codex ? meta?.threadId : meta?.["antigravity.google/conversation_id"];
        const call = codex ? meta?.callId : meta?.progressToken;
        const thread = typeof conversation === "string" && conversation ? conversation : undefined;
        const requestId = JSON.stringify(typeof call === "string" || typeof call === "number" ? call : mcpReq.id);
        if (!sessions.has(thread)) sessions.set(thread, open(thread));
        const handle = tool === "delegate" ? delegate : sessions.get(thread)![tool];
        if (!handle) throw new Error(`Unavailable tool: ${tool}`);
        const result = await handle({ ...input, requestId }, mcpReq.signal);
        return {
          content: [{ type: "text", text: "text" in result ? result.text : result.reason }],
          isError: result.status !== "answered" && result.status !== "accepted",
          _meta: {
            peer: result.peerId, status: result.status, taskId: result.taskId, dispatchId: result.dispatchId,
            elapsedMs: result.elapsedMs, totalTokens: result.totalTokens, model: result.model,
          },
        };
      });
    }
    return server;
  }, socket ? { transport: new StdioServerTransport(socket, socket) } : undefined);
}
