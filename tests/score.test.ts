import { test } from "node:test";
import assert from "node:assert/strict";
import { extractJson, parseBatch } from "../src/engine/score/rerank.ts";
import { RUBRIC } from "../src/engine/score/prompt.ts";
import { scoreJobs } from "../src/engine/score/rerank.ts";
import type { ScoreRequest } from "../src/engine/score/rerank.ts";
import type { Job } from "../src/engine/types.ts";

function job(id: string): Job {
  return {
    id,
    source: "test",
    company: "Acme",
    title: "Engineering Manager",
    url: "https://example.com",
    locations: ["Tel Aviv"],
    remote: false,
    description: "x",
    lang: "en",
    country: "IL",
  };
}

const batch: ScoreRequest[] = [
  { job: job("a"), tracks: ["b_senior_em", "a_director"] },
  { job: job("b"), tracks: ["b_senior_em"] },
];

test("extractJson handles a fenced block", () => {
  const parsed = extractJson('```json\n{"results":[]}\n```') as { results: unknown[] };
  assert.deepEqual(parsed.results, []);
});

test("extractJson handles prose around the object", () => {
  const parsed = extractJson('Here you go:\n{"results":[{"i":0}]}\nHope that helps.') as {
    results: unknown[];
  };
  assert.equal(parsed.results.length, 1);
});

test("extractJson survives braces inside strings", () => {
  const parsed = extractJson('{"results":[{"i":0,"scores":{"t":{"score":50,"reasons":["a {b} c"]}}}]}') as {
    results: { scores: { t: { reasons: string[] } } }[];
  };
  assert.equal(parsed.results[0].scores.t.reasons[0], "a {b} c");
});

test("extractJson returns null on garbage", () => {
  assert.equal(extractJson("no json here"), null);
  assert.equal(extractJson('{"unclosed": '), null);
});

test("parseBatch clamps and validates scores", () => {
  const payload = {
    results: [
      {
        i: 0,
        scores: {
          b_senior_em: { score: 140, reasons: ["a", "b", "c", "d"], flags: [] },
          a_director: { score: "42", reasons: "not-an-array", flags: ["scope"] },
        },
      },
      { i: 1, scores: { b_senior_em: { score: 70, reasons: ["ok"], flags: [] } } },
    ],
  };
  const { scores, missing } = parseBatch(payload, batch);
  assert.equal(missing.length, 0);
  assert.equal(scores.length, 3);

  const clamped = scores.find((s) => s.jobId === "a" && s.track === "b_senior_em")!;
  assert.equal(clamped.score, 100, "score above 100 is clamped");
  assert.equal(clamped.reasons.length, 3, "reasons capped at 3");

  const coerced = scores.find((s) => s.jobId === "a" && s.track === "a_director")!;
  assert.equal(coerced.score, 42);
  assert.deepEqual(coerced.reasons, [], "non-array reasons become empty");
});

test("parseBatch reports missing indices instead of writing zeros", () => {
  const payload = { results: [{ i: 0, scores: { b_senior_em: { score: 80, reasons: [], flags: [] } } }] };
  const { scores, missing } = parseBatch(payload, batch);
  assert.equal(scores.length, 1);
  assert.deepEqual(missing, [0, 1], "job 0 is missing a track, job 1 is absent entirely");
});

test("parseBatch rejects a non-object payload", () => {
  const { scores, missing } = parseBatch(null, batch);
  assert.equal(scores.length, 0);
  assert.deepEqual(missing, [0, 1]);
});

test("parseBatch ignores unknown track keys", () => {
  const payload = {
    results: [
      {
        i: 1,
        scores: {
          b_senior_em: { score: 55, reasons: [], flags: [] },
          c_ai_lead: { score: 99, reasons: [], flags: [] },
        },
      },
    ],
  };
  const { scores } = parseBatch(payload, batch);
  assert.equal(scores.length, 1);
  assert.equal(scores[0].track, "b_senior_em");
});

test("the rubric does not cap a score for this tool's own excerpt", () => {
  assert.ok(!/If the description is truncated/.test(RUBRIC), "the posting is not truncated");
  assert.match(RUBRIC, /shortened by this tool, not by the posting/);
  assert.match(RUBRIC, /"insufficient_text"\), cap the score at 55/);
});

test("the candidate's decisions, not a fixed band, set the scale", () => {
  assert.match(RUBRIC, /The candidate's own decisions are the scale/);
  assert.match(RUBRIC, /applied ones as the bar/);
  assert.ok(!/belongs at 65-74/.test(RUBRIC), "a band the arithmetic cannot honour is gone");
  assert.match(RUBRIC, /It is not a disqualification/);
});

test("silence about team size is not evidence of a small team", () => {
  assert.match(RUBRIC, /when the posting is silent on the team, do not assume a small one/);
  assert.match(RUBRIC, /Silence is not evidence against a role/);
  assert.ok(!/A management title with no direct reports scores at most 50/.test(RUBRIC));
});

test("an aborted signal stops scoring before the model is called", async () => {
  let calls = 0;
  const outcome = await scoreJobs(
    [{ job: job("a"), tracks: ["b_senior_em"] }],
    [
      {
        key: "b_senior_em",
        label: "Senior EM",
        enabled: true,
        weight: 1,
        order: 1,
        brief: "Engineering management",
        title_include: ["manager"],
        title_exclude: [],
      },
    ],
    {
      name: "Jane",
      field: "it",
      domains: [],
      stack: [],
      ai_practice: [],
      people_management: [],
      interests: [],
      prior_roles: [],
      locations: { allowed: [], remote_ok: true },
      experience: { total_years: 10, management_years: 3 },
    } as never,
    {
      batchSize: 6,
      concurrency: 1,
      signal: AbortSignal.abort(),
      chatFn: (async () => {
        calls++;
        return { text: "{}", model: "m", tokensIn: 1, tokensOut: 1 };
      }) as never,
    },
  );
  assert.equal(calls, 0);
  assert.equal(outcome.scores.length, 0);
});
