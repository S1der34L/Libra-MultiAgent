export interface Trial {
  id: string;
  sessionId: string;
  lead: string;
  group: "tools" | "guided";
  review: boolean;
  delegate: boolean;
  finishedAt: string | null;
  elapsedMs: number;
  ownerTokens: number | null;
}

type Observation = Record<string, unknown> & { dispatchId: string; sessionId: string };

function rate(numerator: number, denominator: number) {
  return { numerator, denominator, rate: denominator ? numerator / denominator : null };
}

function total(values: unknown[]) {
  let known = 0, missing = 0;
  for (const value of values) {
    if (typeof value === "number") known += value;
    else missing++;
  }
  return { total: missing ? null : known, known, missing };
}

// Denominators come from pre-labelled user tasks, including tasks with zero tool calls.
export function summarize(trials: Trial[], rows: Observation[]) {
  const unique = Array.from(new Map(rows.map(r => [r.dispatchId, r])).values());
  let effective = 0, verified = 0, unreportedReviews = 0;
  const results = trials.map(trial => {
    const events = unique.filter(row => row.sessionId === trial.sessionId);
    const sent = events.filter(row => row.status !== "rejected");
    const automatic = sent.filter(row => row.source === "proactive");
    const reviews = automatic.filter(row => row.tool === "review" && row.status === "answered" &&
      typeof row.completedAt === "string" && trial.finishedAt && row.completedAt <= trial.finishedAt);
    const accepted = automatic.filter(row => row.tool === "delegate" && row.acceptedAt);
    for (const row of reviews) {
      if (typeof row.verifiedSuggestions === "number" && typeof row.effectiveSuggestions === "number") {
        verified += row.verifiedSuggestions;
        effective += row.effectiveSuggestions;
      } else unreportedReviews++;
    }
    return {
      ...trial, reviewed: !!reviews.length, delegated: !!accepted.length,
      reviews: reviews.length, acceptedDispatches: accepted.length,
      completedDelegations: accepted.filter(row => row.status === "completed").length,
      acceptedByLead: accepted.filter(row => row.acceptance === "accepted").length,
      unknownSource: sent.filter(row => row.source === "unknown").length,
      rejected: events.length - sent.length, dispatches: sent.length,
      unnecessary: !trial.review && !trial.delegate && sent.some(row => row.source !== "test" && row.source !== "explicit"),
      rework: sent.filter(row => row.previousId).length,
      waitMs: total(sent.map(row => row.waitMs)),
      executionMs: total(sent.map(row => row.executionMs)),
      // An owner's native usage already includes the turns spent answering workers.
      tokens: total([trial.ownerTokens, ...sent.filter(row => row.peerId !== trial.lead).map(row => row.totalTokens)]),
    };
  });
  const expectedReview = results.filter(r => r.review);
  const expectedDelegation = results.filter(r => r.delegate);
  const independent = results.filter(r => !r.review && !r.delegate);
  const sum = (get: (entry: typeof results[number]) => number) =>
    results.reduce((n, result) => n + get(result), 0);
  const cost = (key: "waitMs" | "executionMs" | "tokens") => {
    const known = sum(r => r[key].known);
    const missing = sum(r => r[key].missing);
    return { total: missing ? null : known, known, missing };
  };
  return {
    finished: rate(results.filter(r => r.finishedAt).length, results.length),
    proactiveReview: rate(expectedReview.filter(r => r.reviewed).length, expectedReview.length),
    proactiveDelegation: rate(expectedDelegation.filter(r => r.delegated).length, expectedDelegation.length),
    effectiveSuggestions: rate(effective, verified), unreportedReviews,
    overCollaboration: rate(independent.filter(r => r.unnecessary).length, independent.length),
    collaboration: {
      reviews: sum(r => r.reviews), acceptedDispatches: sum(r => r.acceptedDispatches),
      completedDelegations: sum(r => r.completedDelegations), acceptedByLead: sum(r => r.acceptedByLead),
      dispatches: sum(r => r.dispatches), rejected: sum(r => r.rejected), rework: sum(r => r.rework),
    },
    cost: {
      elapsedMs: sum(r => r.elapsedMs), waitMs: cost("waitMs"), executionMs: cost("executionMs"), tokens: cost("tokens"),
    },
    results,
  };
}
