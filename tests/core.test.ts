import test from "node:test";
import assert from "node:assert/strict";
import { collectInitial } from "../packages/core/index.ts";
import type { Assignment, Worker } from "../packages/protocol/index.ts";

const assignment: Assignment = { prompt: "public", schema: { type: "object", required: ["value"],
  properties: { value: { type: "string" } }, additionalProperties: false } };

test("changing host cannot change workers' inputs or expose the first answer", async () => {
  const workers: [Worker, Worker] = [
    { id: "codex", async run(input) {
      input.prompt = "private";
      return { value: "sealed" };
    } },
    { id: "antigravity", async run(input) {
      assert.deepEqual(input, assignment);
      assert.equal(input.prompt, "public");
      return { value: "different" };
    } },
  ];
  for (const host of ["codex", "antigravity"]) {
    const result = await collectInitial({ host, assignment, workers });
    assert.equal(result.status, "collected");
    assert.deepEqual(result.submissions.map(x => x.proposal), [{ value: "sealed" }, { value: "different" }]);
    assert.equal(result.host, host);
  }
});

test("a rejected or malformed reply releases neither proposal", async () => {
  for (const run of [async () => ({ value: 42 }), async () => { throw new Error("sensitive"); }]) {
    const result = await collectInitial({
      host: "cli", assignment,
      workers: [{ id: "A", run: async () => ({ value: "private" }) }, { id: "B", run }]
    });
    assert.deepEqual(result, { host: "cli", status: "incomplete", failures: ["B"] });
  }
});

test("duplicate seats never start a job", async () => {
  let calls = 0;
  const worker = { id: "A", run: async () => { calls++; } };
  await assert.rejects(collectInitial({ host: "cli", assignment, workers: [worker, worker] }), /distinct/);
  assert.equal(calls, 0);
});
