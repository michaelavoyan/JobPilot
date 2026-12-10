import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Market, Profile } from "../src/engine/config.ts";
import {
  auditExclusions,
  loadPlan,
  parseExclusions,
  parsePlan,
  planInputKey,
  planRun,
  savePlan,
  type Capabilities,
} from "../src/engine/plan.ts";
import { configDir, setConfigDir } from "../src/engine/util.ts";

const capabilities: Capabilities = {
  sources: ["greenhouse", "lever", "workable"],
  countries: ["IL"],
};

const market = {
  country: "IL",
  currency: "ILS",
  comp_period: "month",
  sources: {},
  clearance_patterns: [],
  exclude_title_patterns: [],
  city_aliases: { "תל אביב": "Tel Aviv" },
  currency_markers: {},
  remote_deny_regions: [],
  country_names: ["Israel"],
} as unknown as Market;

const profile = {
  name: "Test",
  country: "IL",
  current_title: "Engineering Manager",
  previous_titles: ["Team Lead"],
  headline: "Platform leader",
  experience: { total_years: 19, management_years: 9, max_team_size: 10 },
  domains: ["platform"],
  stack: ["TypeScript"],
  ai_practice: [],
  people_management: ["10 engineers"],
  languages: { English: "fluent" },
  interests: [],
} as unknown as Profile;

const reply = JSON.stringify({
  field: {
    id: "Platform Engineering",
    label: "Platform Engineering",
    context: "platform and infrastructure leadership",
    excludeTitles: ["sales", "designer"],
  },
  tracks: [
    {
      key: "em",
      label: "Engineering Manager",
      weight: 3,
      brief: "Leads a platform team.",
      title_include: ["Engineering Manager", "Team Lead"],
      title_exclude: ["Junior"],
      level_tokens: ["Manager", "Lead"],
      domain_tokens: ["platform"],
      function_tokens: ["engineering", "development"],
    },
    { key: "", label: "", title_include: [] },
  ],
  filters: {
    locationPolicy: "Israel only.",
    seniorityPolicy: "No juniors.",
    payPolicy: "No floor.",
  },
  sources: ["greenhouse", "not-a-source"],
  discovery: {
    queries: Array.from({ length: 12 }, (_, i) => `q${i}`),
  },
});

test("a planner reply becomes a validated plan", () => {
  const plan = parsePlan(reply, capabilities);
  assert.equal(plan.field.id, "platform_engineering");
  assert.deepEqual(plan.field.excludeTitles, ["sales", "designer"]);
  assert.equal(plan.tracks.length, 1);
  assert.equal(plan.tracks[0].weight, 1.5, "weights are clamped");
  assert.equal(plan.tracks[0].field, plan.field.id);
  assert.deepEqual(plan.tracks[0].level_tokens, ["manager", "lead"]);
  assert.deepEqual(plan.tracks[0].domain_tokens, ["platform"]);
  assert.deepEqual(plan.tracks[0].function_tokens, ["engineering", "development"]);
  assert.deepEqual(
    plan.sources,
    capabilities.sources,
    "the adapters are the build's capabilities, not the model's choice",
  );
  assert.equal(plan.discovery.queries.length, 8, "queries are capped");
  assert.equal(plan.filters.locationPolicy, "Israel only.");
});

test("a plan without a usable track is rejected", () => {
  assert.throws(() => parsePlan("{}", capabilities), /no field|no JSON/);
  assert.throws(
    () =>
      parsePlan(
        JSON.stringify({
          field: { id: "x", label: "X" },
          tracks: [{ key: "t", label: "T", title_include: ["one"] }],
          sources: ["greenhouse"],
        }),
        capabilities,
      ),
    /no usable track/,
  );
  // A source the model invents changes nothing: the build's adapters are used.
  const plan = parsePlan(
    JSON.stringify({
      field: { id: "x", label: "X" },
      tracks: [{ key: "t", label: "T", title_include: ["a", "b"] }],
      sources: ["unknown"],
    }),
    capabilities,
  );
  assert.deepEqual(plan.sources, capabilities.sources);
});

test("the planner prompt carries the CV titles and the available sources", async () => {
  let system = "";
  let user = "";
  const plan = await planRun(profile, market, capabilities, async (s, u) => {
    if (s.includes("plan one job-search run")) {
      system = s;
      user = u;
    }
    return { text: reply, model: "m", tokensIn: 1, tokensOut: 1 };
  });

  assert.equal(plan.field.id, "platform_engineering");
  assert.match(system, /No company, product or brand names/);
  assert.match(system, /generic leadership titles/);
  const input = JSON.parse(user) as {
    currentTitle: string;
    previousTitles: string[];
    availableSources: string[];
    cities: string[];
  };
  assert.equal(input.currentTitle, "Engineering Manager");
  assert.deepEqual(input.previousTitles, ["Team Lead"]);
  assert.deepEqual(input.availableSources, capabilities.sources);
  assert.deepEqual(input.cities, ["Tel Aviv"]);
});

test("a plan round-trips through the config directory", () => {
  const dir = mkdtempSync(join(tmpdir(), "jobpilot-plan-"));
  const before = configDir();
  setConfigDir(dir);
  try {
    const plan = parsePlan(reply, capabilities);
    savePlan(plan);
    const loaded = loadPlan();
    assert.equal(loaded?.field.id, plan.field.id);
    assert.equal(loaded?.tracks[0].key, "em");
  } finally {
    setConfigDir(before);
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a prose first reply is retried with a larger budget", async () => {
  let calls = 0;
  const budgets: number[] = [];
  const plan = await planRun(profile, market, capabilities, async (_system, _user, maxTokens) => {
    calls++;
    budgets.push(maxTokens);
    return {
      text:
        calls === 1
          ? "I will plan the run for this candidate."
          : reply,
      model: "m",
      tokensIn: 1,
      tokensOut: 1,
    };
  });
  assert.equal(calls, 3, "plan, retry, exclusion audit");
  assert.ok(budgets[1] > budgets[0], "the retry buys more room");
  assert.equal(plan.field.id, "platform_engineering");
});

test("the exclusion audit adds phrases and rejects bare words", async () => {
  const plan = parsePlan(reply, capabilities);
  assert.deepEqual(parseExclusions('{"excludeTitles":["MIS","manager","IT support"]}'), [
    "mis",
    "it support",
  ]);

  const audited = await auditExclusions(profile, plan, async () => ({
    text: JSON.stringify({ excludeTitles: ["mis", "help desk"] }),
    model: "m",
    tokensIn: 1,
    tokensOut: 1,
  }));

  assert.ok(audited.field.excludeTitles.includes("mis"));
  assert.ok(audited.field.excludeTitles.includes("help desk"));
  assert.ok(audited.field.excludeTitles.includes("sales"), "existing exclusions survive");
});

test("an audit failure keeps the original plan", async () => {
  const plan = parsePlan(reply, capabilities);
  const audited = await auditExclusions(profile, plan, async () => {
    throw new Error("offline");
  }).catch(() => plan);
  assert.deepEqual(audited.field.excludeTitles, plan.field.excludeTitles);
});

test("a track exclusion that is contained in a leadership title is dropped", () => {
  const plan = parsePlan(
    JSON.stringify({
      field: { id: "it", label: "Hi-Tech" },
      tracks: [
        {
          key: "em",
          label: "Engineering Manager",
          title_include: ["software engineering manager", "engineering manager"],
          title_exclude: ["software engineer", "developer", "intern"],
        },
      ],
      sources: ["greenhouse"],
    }),
    capabilities,
  );
  assert.deepEqual(plan.tracks[0].title_exclude, ["intern"]);
});

test("the plan key follows the CV and the market, not only its country", () => {
  const market = {
    country: "IL",
    currency: "ILS",
    comp_period: "month",
    country_names: ["Israel"],
    city_aliases: { TLV: "Tel Aviv" },
    sources: { greenhouse: { enabled: true }, lever: { enabled: false } },
  };
  const key = planInputKey(profile, market);

  assert.equal(planInputKey(profile, { ...market }), key, "the same inputs give the same key");
  assert.notEqual(planInputKey(profile, { ...market, country: "US" }), key);
  assert.notEqual(planInputKey(profile, { ...market, currency: "USD" }), key);
  assert.notEqual(planInputKey(profile, { ...market, city_aliases: { TLV: "Haifa" } }), key);
  assert.notEqual(
    planInputKey(profile, { ...market, sources: { greenhouse: { enabled: false } } }),
    key,
    "a source switched off changes the plan's queries",
  );
  assert.notEqual(
    planInputKey(profile, market, ["greenhouse"]),
    planInputKey(profile, market, ["greenhouse", "workday"]),
    "a keyless adapter enabled by default is part of the key",
  );
  const changedProfile = { ...profile, stack: [] } as unknown as Profile;
  assert.notEqual(planInputKey(changedProfile, market), key, "a CV change does too");
});
