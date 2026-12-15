import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio, StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import type { Duplex } from "node:stream";
import { toolsFor } from "../core/ask.ts";
import type { AskHost, AskResult, Delegation, Tool } from "../protocol/index.ts";
import { choice, deliveryPaths, instructions, memberId, other, toolDescriptions, type Team } from "./team.ts";
import type { models } from "./peers.ts";

export type Accepted = {
  status: "accepted"; text: string; peerId: string; taskId: string; dispatchId: string;
  elapsedMs: number; totalTokens: null; model: null;
};
export type Handler = (request: Delegation, signal?: AbortSignal) => Promise<AskResult | Accepted>;
const message = z.strictObject({ message: z.string() });
const assignment = message.extend({
  deliverable: z.string().trim().min(1).optional(),
  dependencies: z.array(z.string().trim().min(1)).optional().describe("需要事先满足的条件，无依赖时省略"),
  acceptance: z.array(z.string().trim().min(1)).optional(),
});
const delegation = (paths: string[]) => assignment.extend({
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
  native?: boolean;
  listModels?: typeof models;
  delegate?: Handler;
}

export function serve(binding: Binding, socket?: Duplex) {
  const { host, team, open, delegate, native, listModels } = binding;
  const delegationMode = native ? "native" : delegate ? "managed" : undefined;
  const guidance = binding.toolsOnly ? undefined : instructions(host, team, delegationMode);
  const tools = toolsFor(host, !!delegationMode);
  // agy 1.5.31 omits initialize.instructions from its first model turn. Pin the same
  // policy to one eager declaration there, never to a peer's question or review.
  const eager = host.memberId === "antigravity" && guidance
    ? tools.includes("review") ? "review" : tools[0] : undefined;
  return serveStdio(() => {
    const server = new McpServer({ name: "libra", version: "0.4.0-dev.1" }, { instructions: guidance });
    const sessions = new Map<string | undefined, ReturnType<typeof open>>();
    for (const tool of tools) {
      const description = tool === "delegate" && native
        ? "同步委派。由 Antigravity 在获准工程实际改码、补测试并运行。明确边界与验收条件，返回后复核差异。"
        : toolDescriptions[tool];
      const inputSchema = tool === "delegate"
        ? native ? assignment.extend({
          constraints: z.array(z.string().trim().min(1)).optional(), ...choice.shape,
        }) : delegation(deliveryPaths(host, team))
        : listModels ? message.extend(choice.shape) : message;
      server.registerTool(tool, {
        description: description + (tool === eager ? "\n" + guidance : ""),
        inputSchema,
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
        const handle = tool === "delegate" && delegate ? delegate : sessions.get(thread)![tool];
        if (!handle) throw new Error(`Unavailable tool: ${tool}`);
        const result = await handle({ ...input, requestId }, mcpReq.signal);
        const selection = "selection" in result ? result.selection : undefined;
        const development = "development" in result ? result.development : undefined;
        const answer = "text" in result ? result.text : result.reason;
        const content = [{ type: "text" as const, text: answer }];
        if (tool === "delegate" && native) {
          content[0].text = `同步委派。核实差异和测试后再验收。existingChanges 中的文件原有改动，null 表示未确认。\n${JSON.stringify(result)}`;
        } else if (selection && listModels) {
          content.push({ type: "text", text: `模型选择（null 表示未确认） ${JSON.stringify(selection)}` });
        }
        return {
          content,
          isError: result.status !== "answered" && result.status !== "accepted",
          _meta: {
            peer: result.peerId, status: result.status, taskId: result.taskId, dispatchId: result.dispatchId,
            elapsedMs: result.elapsedMs, totalTokens: result.totalTokens, model: result.model,
            selection, verification: development?.verification, diff: development?.diff,
          },
        };
      });
    }
    if (listModels && tools.length && host.role === "owner") {
      server.registerTool("models", {
        description: "查看指定成员本机 CLI 的可用模型和思考强度，默认查看同伴。临时 model / effort 只用于单次调用。",
        inputSchema: z.strictObject({ member: memberId.optional() }),
        annotations: { readOnlyHint: true },
      }, async ({ member }, { mcpReq }) => {
        const timeout = AbortSignal.timeout(host.timeoutMs ?? team.timeoutMs);
        const signal = mcpReq.signal ? AbortSignal.any([timeout, mcpReq.signal]) : timeout;
        const result = await listModels(member ?? other(memberId.parse(host.memberId)), team, signal);
        return { content: [{ type: "text", text: JSON.stringify(result) }] };
      });
    }
    return server;
  }, socket ? { transport: new StdioServerTransport(socket, socket) } : undefined);
}
