import assert from "node:assert/strict";
import test from "node:test";
import { createAsk } from "../packages/core/index.ts";
import { UnknownPeerState, type AskHost, type Peer } from "../packages/protocol/index.ts";

const host: AskHost = { projectId: "photos", sessionId: "chat", memberId: "A", role: "owner" };
const request = { requestId: "one", message: "为什么扫描慢？" };
const excerpt = { source: "timing.log:7", version: "r1", text: "读取 42ms", shareWith: "B" };
const unused: Peer = { id: "A", async answer() { assert.fail("caller must not be dispatched"); } };

test("either owner asks exactly one peer and receives its unchanged text, with no implicit follow-up", async () => {
  for (const [memberId, target] of [["A", "B"], ["B", "A"]]) {
    const prompts: string[] = [];
    const peer: Peer = { id: target, async answer(prompt) {
      prompts.push(prompt);
      return { text: "  缺少分阶段耗时日志。\n", totalTokens: 23 };
    } };
    const ask = createAsk({ ...host, memberId }, [{ ...unused, id: memberId }, peer]);
    assert.equal(prompts.length, 0);
    const result = await ask(request);
    assert.equal(result.status, "answered");
    assert.equal(result.text, "  缺少分阶段耗时日志。\n");
    assert.equal(result.totalTokens, 23);
    assert.equal(result.peerId, target);
    assert.equal(prompts.length, 1);
    const log = { ...excerpt, shareWith: target, private: "private-log-marker" };
    const next = { ...request, requestId: "two", constraints: ["只找完全相同的文件"], excerpts: [log],
      history: "private-history-marker" };
    await ask(next);
    assert.equal(prompts.length, 2);
    assert.match(prompts[1], /只找完全相同的文件/);
    assert.match(prompts[1], /timing.log:7.*r1.*读取 42ms/);
    assert.doesNotMatch(prompts[1], /private-|缺少分阶段耗时日志|photos|chat|shareWith/);
    await ask({ ...request, requestId: "three" });
    assert.equal(prompts[0], prompts[2]);
  }
});

test("same delivery joins one in-flight call, replays after completion and cannot change input", async () => {
  let calls = 0;
  const ask = createAsk({ ...host, maxDispatches: 1 }, [unused, {
    id: "B", async answer() { calls++; return { text: "OK" }; },
  }]);
  const [a, b] = await Promise.all([ask(request), ask(request)]);
  assert.equal(a.status, "answered");
  assert.equal(a.totalTokens, null);
  assert.deepEqual(b, a);
  assert.deepEqual(await ask(request), a);
  await assert.rejects(ask({ ...request, message: "changed" }), /different input/);
  await assert.rejects(ask({ ...request, requestId: "two" }), /budget exhausted/);
  assert.equal(calls, 1);
});

test("rejected input, permissions, recursion and pre-cancellation never reach a peer", async () => {
  let calls = 0;
  const peer = { id: "B", async answer() { calls++; return { text: "ok" }; } };
  const make = (opts: Partial<AskHost>) => createAsk({ ...host, ...opts }, [unused, peer]);
  assert.throws(() => createAsk(host, [unused, unused]), /distinct/);
  assert.throws(() => make({ memberId: "C" }), /caller/);
  assert.throws(() => make({ timeoutMs: 0 }), /budget/);
  await assert.rejects(make({ role: "responder" })(request), /forward/);
  await assert.rejects(make({ maxDispatches: 0 })(request), /budget/);
  await assert.rejects(make({ maxBytes: 21 })(request), /UTF-8/);
  const ask = make({ maxDispatches: 1 });
  await assert.rejects(ask({ ...request, message: " \n " }), /message/);
  await assert.rejects(ask({ ...request, excerpts: [{ ...excerpt, shareWith: "A" }] }), /not shared/);
  await assert.rejects(ask(request, AbortSignal.abort()), { name: "AbortError" });
  assert.equal(calls, 0);
  assert.equal((await ask(request)).status, "answered");
});

test("timeout, cancellation or a lost connection do not imply completion or allow redelivery", async () => {
  for (const cause of ["timeout", "cancel", "disconnect"]) {
    let calls = 0;
    let interrupted = false;
    let finish!: () => void;
    const controller = new AbortController();
    const ask = createAsk({ ...host, timeoutMs: cause === "timeout" ? 15 : 2000 }, [unused, {
      id: "B", async answer(_, signal) {
        calls++;
        if (cause === "disconnect") throw new UnknownPeerState("connection lost");
        signal.addEventListener("abort", () => { interrupted = true; });
        if (cause === "cancel") controller.abort();
        return new Promise(resolve => { finish = () => resolve({ text: "late" }); });
      },
    }]);
    const result = await ask(request, controller.signal);
    assert.equal(result.status, "unknown");
    assert.match(result.reason, /状态未知/);
    assert.equal(interrupted, cause !== "disconnect");
    finish?.();
    assert.deepEqual(await ask(request), result);
    assert.equal(calls, 1);
  }
});

test("explicit failures and empty replies cannot be reported as answers", async () => {
  for (const answer of [async () => { throw new Error("model unavailable"); }, async () => ({ text: " " })]) {
    const ask = createAsk(host, [unused, { id: "B", answer }]);
    const failure = await ask(request);
    assert.equal(failure.status, "failed");
    assert.match(failure.reason, /model unavailable|Missing peer answer/);
  }
});
