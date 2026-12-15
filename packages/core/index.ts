import { Ajv2020 } from "ajv/dist/2020.js";
import type { ReviewRequest } from "../protocol/index.ts";

export { createAsk, createSession, toolsFor } from "./ask.ts";

// Return neither submission until both are available and valid.
// This barrier controls message visibility, not OS filesystem permissions.
export async function collectInitial({ host, assignment, workers }: ReviewRequest) {
  if (workers.length !== 2 || workers[0].id === workers[1].id) {
    throw new Error("Two distinct worker IDs are required");
  }
  if (!host.trim() || !assignment.prompt.trim()) throw new Error("Missing host or task");
  const validate = new Ajv2020().compile(assignment.schema);
  if ("$async" in validate) throw new Error("Expected a synchronous output schema");

  const replies = await Promise.allSettled(workers.map(async worker => {
    const proposal = structuredClone(await worker.run(structuredClone(assignment)));
    if (!validate(proposal)) throw new Error("Invalid submission");
    return { worker: worker.id, proposal };
  }));
  const failures = replies.flatMap((reply, i) =>
    reply.status === "rejected" ? [workers[i].id] : []);
  if (failures.length) return { host, status: "incomplete" as const, failures };
  return {
    host,
    status: "collected" as const,
    submissions: replies.flatMap(r => r.status === "fulfilled" ? [r.value] : []),
  };
}
