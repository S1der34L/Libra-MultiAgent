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

export interface Peer {
  readonly id: string;
  answer(prompt: string, signal: AbortSignal): Promise<{ text: string; totalTokens?: number }>;
}

// The host binds the session and permissions. None of these are tool arguments.
export interface AskHost {
  projectId: string;
  sessionId: string;
  memberId: string;
  role: "owner" | "responder";
  maxDispatches?: number;
  timeoutMs?: number;
  maxBytes?: number;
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

export type AskResult = {
  peerId: string;
  elapsedMs: number;
  totalTokens: number | null;
} & (
  | { status: "answered"; text: string }
  | { status: "unknown" | "failed"; reason: string }
);

// A broken connection or an interrupted wait does not confirm that the turn stopped.
export class UnknownPeerState extends Error {}
