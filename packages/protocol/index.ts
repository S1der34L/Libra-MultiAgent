import type { SchemaObject } from "ajv";

// Only the common input crosses the worker boundary. Hosts retain private context.
export interface Assignment {
  prompt: string;
  schema: SchemaObject;
}

export interface Worker {
  readonly id: string;
  run(input: Assignment): Promise<unknown>;
}

export interface ReviewRequest {
  host: string;
  assignment: Assignment;
  workers: readonly [Worker, Worker];
}

export type Member = "codex" | "antigravity";
export type Tool = "ask" | "review" | "delegate";
export type Origin = "explicit" | "proactive" | "followup" | "test" | "unknown";
export type Mode = "auto" | "solo" | "review-only" | "advice-only";

export type Reply = { text: string; totalTokens?: number; model?: string };

// The two native clients report cumulative usage for a conversation. Reverse questions
// need the cost of just their own turn, without charging the owner's earlier work again.
export function turnUsage(total: number | undefined, previous: number | undefined) {
  return total != null && previous != null && total >= previous ? total - previous : undefined;
}

// Only a managed original session has a continuation and a private route back to it.
export interface Channel {
  command: string;
  args: string[];
  tools: Tool[];
  onStart?: () => void;
  outputSchema?: SchemaObject;
  next?: (reply: Reply) => Promise<string | undefined>;
}

export interface Peer {
  readonly id: string;
  answer(prompt: string, signal: AbortSignal, tool?: Tool): Promise<Reply>;
}

// Host identity and capabilities never come from model-supplied tool arguments.
export interface AskHost {
  projectId: string;
  sessionId: string;
  memberId: string;
  role: "owner" | "responder" | "worker";
  lead?: string;
  taskId?: string;
  source?: Origin;
  mode?: Mode;
  maxDispatches?: number;
  timeoutMs?: number;
  maxBytes?: number;
  shareSources?: readonly string[];
  peerModel?: string;
}

export interface AskRequest {
  requestId: string;
  message: string;
  constraints?: readonly string[];
  excerpts?: readonly {
    source: string;
    version: string;
    text: string;
    shareWith: string;
  }[];
}

export interface Delegation extends AskRequest {
  deliverable?: string;
  dependencies?: string[];
  acceptance?: string[];
  paths?: string[];
  reworkOf?: string;
}

export interface Dispatch {
  dispatchId: string;
  taskId: string;
  tool: Tool;
  peerId: string;
  sender: string;
  requestId: string;
  version: string;
  source: Origin;
  requestedModel?: string;
}

export type Outcome = {
  elapsedMs: number;
  totalTokens: number | null;
  model: string | null;
} & (
  | { status: "answered"; text: string }
  | { status: "unknown" | "failed" | "rejected"; reason: string }
);

export type AskResult = Outcome & Pick<Dispatch, "taskId" | "dispatchId" | "peerId">;

export interface Journal {
  reserve(call: Dispatch, limit: number, body: string): "new" | "exhausted" | Pick<Dispatch, "dispatchId" | "taskId">;
  reject(call: Dispatch, reason: string): void;
  finish(call: Dispatch, outcome: Outcome): void;
}

// A broken connection or an interrupted wait does not confirm that the turn stopped.
export class UnknownPeerState extends Error {}

// The adapter positively established that the question never reached a model.
export class NotDispatched extends Error {}
