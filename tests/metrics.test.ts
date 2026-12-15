import assert from "node:assert/strict";
import test from "node:test";
import { summarize, type Trial } from "../packages/core/metrics.ts";

test("metrics use labelled tasks, distinct original calls, verified suggestions and real acceptance", () => {
  const trial = (id: string, review: boolean, delegate: boolean): Trial => ({
    id, sessionId: id, lead: "codex", group: "guided", review, delegate, ownerTokens: 10, elapsedMs: 111,
    finishedAt: "2026-12-15T00:00:05.000Z",
  });
  const cases = [trial("plan", true, false), trial("paper", true, true), trial("module", false, true),
    trial("copy", false, false), trial("quiet", false, false), trial("missing", true, false)];
  const call = {
    dispatchId: "first", sessionId: "plan", source: "proactive", tool: "review", status: "answered",
    completedAt: "2026-12-15T00:00:01.000Z", verifiedSuggestions: 3, effectiveSuggestions: 2,
    waitMs: 33, executionMs: 32, totalTokens: 55,
  };
  const summary = summarize(cases, [
    call, call, { ...call, dispatchId: "late", sessionId: "missing", completedAt: "2026-12-15T00:00:07.000Z" },
    { ...call, dispatchId: "unknown", sessionId: "paper", verifiedSuggestions: null, totalTokens: null },
    { ...call, dispatchId: "test", source: "test", sessionId: "paper", tool: "delegate", acceptedAt: "t" },
    { ...call, dispatchId: "manual", source: "explicit", sessionId: "missing" },
    { ...call, dispatchId: "rejected", sessionId: "paper", tool: "delegate", status: "rejected" },
    { ...call, dispatchId: "job", sessionId: "module", tool: "delegate", status: "completed", acceptedAt: "t", acceptance: "accepted" },
    { ...call, dispatchId: "reverse", sessionId: "module", tool: "ask", peerId: "codex", totalTokens: 4 },
    { ...call, dispatchId: "follow", source: "followup", sessionId: "paper", tool: "delegate", previousId: "x" },
    { ...call, dispatchId: "extra", sessionId: "copy", tool: "ask" },
  ]);
  assert.equal(summary.proactiveReview.rate, 2 / 3);
  assert.equal(summary.proactiveDelegation.rate, 1 / 2);
  assert.equal(summary.effectiveSuggestions.rate, 2 / 3);
  assert.equal(summary.unreportedReviews, 1);
  assert.equal(summary.overCollaboration.rate, 1 / 2);
  assert.equal(summary.results[0].tokens.total, 65);
  assert.equal(summary.results[0].waitMs.total, 33);
  assert.equal(summary.results[1].tokens.total, null);
  assert.equal(summary.results[1].rejected, 1);
  assert.equal(summary.results[1].rework, 1);
  assert.equal(summary.results[2].acceptedByLead, 1);
  assert.equal(summary.results[2].tokens.total, 65);
  assert.equal(summary.results[4].dispatches, 0);
  assert.equal(summary.cost.elapsedMs, 6 * 111);
  assert.equal(summary.cost.tokens.total, null);
  assert.equal(summary.cost.tokens.missing, 1);
  assert.equal(summary.collaboration.acceptedDispatches, 1);
  assert.equal(summary.collaboration.completedDelegations, 1);
  assert.equal(summary.collaboration.acceptedByLead, 1);
  assert.equal(summary.collaboration.rejected, 1);
  assert.equal(summary.collaboration.rework, 1);
  assert.equal(summary.collaboration.reviews, 2);
  assert.equal(summarize([], []).overCollaboration.rate, null);
});
