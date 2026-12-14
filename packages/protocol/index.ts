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
