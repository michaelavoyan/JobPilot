import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeReport } from "../src/server/run-summary.ts";

test("a pipeline report becomes the funnel", () => {
  const summary = summarizeReport({
    detail: { collected: 10, inserted: 4, evaluated: 4, eligible: 2, scored: 2 },
    results: { matches: [{ score: 70 }, { score: 80 }] },
  });

  assert.deepEqual(summary, {
    collected: 10,
    inserted: 4,
    evaluated: 4,
    eligible: 2,
    scored: 2,
    matches: 2,
    found: null,
    stored: null,
    added: null,
    matchedRoles: null,
    errors: null,
    failure: null,
  });
});

test("a discovery report keeps a zero instead of losing it to a fallback", () => {
  const summary = summarizeReport({
    detail: {
      urls: 0,
      candidates: 0,
      verified: 0,
      inBands: 0,
      found: 0,
      stored: 0,
      added: 0,
      errors: 0,
    },
  });

  assert.equal(summary?.found, 0, "zero found is an answer, not a missing value");
  assert.equal(summary?.stored, 0);
  assert.equal(summary?.added, 0);
  assert.equal(summary?.errors, 0);
  assert.equal(summary?.failure, null);
  assert.equal(summary?.collected, null, "a field the report lacks is null, not zero");
  assert.equal(summary?.matches, null);
});

test("a discovery report with found boards carries the counts", () => {
  const summary = summarizeReport({
    detail: { found: 7, stored: 5, added: 2, errors: 1, failure: "rate-limit" },
  });

  assert.equal(summary?.found, 7);
  assert.equal(summary?.stored, 5);
  assert.equal(summary?.added, 2);
  assert.equal(summary?.matchedRoles, null, "a report without the count does not invent one");
  assert.equal(summary?.errors, 1, "search errors reach the page");
  assert.equal(summary?.failure, "rate-limit", "the class of failure reaches the page");
});

test("malformed fields are null rather than passed through", () => {
  const summary = summarizeReport({
    detail: { collected: "10", scored: null, found: Number.NaN, added: "2" },
    results: { matches: "not a list" },
  });

  assert.equal(summary?.collected, null);
  assert.equal(summary?.scored, null);
  assert.equal(summary?.found, null);
  assert.equal(summary?.added, null);
  assert.equal(summary?.matches, null);
});

test("an unknown failure class is not passed through", () => {
  const summary = summarizeReport({ detail: { failure: "cosmic-rays" } });
  assert.equal(summary?.failure, null);
});

test("a run without a report has no summary", () => {
  assert.equal(summarizeReport(null), null);
});

test("the roles in the field reach the page", () => {
  const summary = summarizeReport({ detail: { found: 2, stored: 2, added: 1, matchedRoles: 42 } });
  assert.equal(summary?.matchedRoles, 42);
});
