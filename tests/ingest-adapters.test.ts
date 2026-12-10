import { test } from "node:test";
import { enabledSourceNames } from "../src/engine/ingest/index.ts";
import assert from "node:assert/strict";
import { ashby } from "../src/engine/ingest/ashby.ts";
import { greenhouse } from "../src/engine/ingest/greenhouse.ts";
import { lever } from "../src/engine/ingest/lever.ts";
import { remoteok } from "../src/engine/ingest/remoteok.ts";
import { workable } from "../src/engine/ingest/workable.ts";
import { hibob } from "../src/engine/ingest/hibob.ts";
import { workday } from "../src/engine/ingest/workday.ts";
import { smartrecruiters } from "../src/engine/ingest/smartrecruiters.ts";
import { jooble } from "../src/engine/ingest/jooble.ts";
import { envObject } from "../src/engine/util.ts";
import type { IngestCtx } from "../src/engine/ingest/types.ts";
import type { Market } from "../src/engine/config.ts";

/**
 * Recorded shapes, not live calls: these tests must run offline and must fail
 * when a provider changes a field the adapter depends on.
 */

const market: Market = {
  country: "IL",
  currency: "ILS",
  comp_period: "month",
  sources: {},
  clearance_patterns: [],
  exclude_title_patterns: [],
  city_aliases: { "תל אביב": "Tel Aviv" },
  currency_markers: { ILS: ["₪"] },
  remote_deny_regions: [],
};

const ctx = (source: string, slug = "acme"): IngestCtx => ({
  companies: [{ name: "Acme", source, slug }],
  market,
  warn: () => {},
});

function respond(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

/* ---------- Greenhouse ---------- */

const greenhouseFixture = {
  jobs: [
    {
      title: "Engineering Manager",
      location: { name: "Tel Aviv" },
      offices: [{ name: "R&D" }],
      absolute_url: "https://boards.greenhouse.io/acme/jobs/1",
      content: "<p>Lead the platform team.</p><ul><li>Node</li></ul>",
      updated_at: "2026-02-03T09:00:00Z",
    },
    { title: "", location: { name: "Nowhere" } },
  ],
};

test("greenhouse maps a live-shaped posting", async (t) => {
  t.mock.method(globalThis, "fetch", async () => respond(greenhouseFixture));
  const result = await greenhouse.fetch(ctx("greenhouse"));

  assert.equal(result.errors.length, 0);
  assert.equal(result.jobs.length, 1, "the untitled posting is skipped");
  const [job] = result.jobs;
  assert.equal(job.title, "Engineering Manager");
  assert.equal(job.company, "Acme");
  assert.equal(job.url, "https://boards.greenhouse.io/acme/jobs/1");
  assert.equal(job.country, "IL");
  assert.ok(job.locations.includes("Tel Aviv"), "the location object is unwrapped");
  assert.ok(job.description.includes("Lead the platform team"));
  assert.ok(!job.description.includes("<p>"), "html is stripped");
});

test("greenhouse reports an empty board instead of pretending it worked", async (t) => {
  t.mock.method(globalThis, "fetch", async () => respond({ jobs: [] }));
  const result = await greenhouse.fetch(ctx("greenhouse"));
  assert.equal(result.jobs.length, 0);
  assert.match(result.errors[0].message, /returned 0 jobs/);
});

test("greenhouse turns a failed request into an error entry", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("ECONNRESET");
  });
  const result = await greenhouse.fetch(ctx("greenhouse"));
  assert.equal(result.jobs.length, 0);
  assert.match(result.errors[0].message, /Acme: ECONNRESET/);
});

/* ---------- Lever ---------- */

const leverFixture = [
  {
    text: "Backend Team Lead",
    categories: { location: "Herzliya" },
    hostedUrl: "https://jobs.lever.co/acme/1",
    descriptionPlain: "Own the API.",
    additionalPlain: "Hybrid, three days.",
    createdAt: 1767225600000,
  },
];

test("lever maps postings and converts its epoch timestamp", async (t) => {
  t.mock.method(globalThis, "fetch", async () => respond(leverFixture));
  const [job] = (await lever.fetch(ctx("lever"))).jobs;

  assert.equal(job.title, "Backend Team Lead");
  assert.equal(job.url, "https://jobs.lever.co/acme/1");
  assert.equal(job.postedAt, "2026-01-01T00:00:00.000Z");
  assert.ok(job.description.includes("Own the API"));
  assert.ok(job.description.includes("Hybrid"), "the additional block is kept");
  assert.equal(job.remote, false);
});

test("lever asks for json and the encoded slug", async (t) => {
  let seen = "";
  t.mock.method(globalThis, "fetch", async (url: string) => {
    seen = url;
    return respond(leverFixture);
  });
  await lever.fetch(ctx("lever", "acme co"));
  assert.match(seen, /api\.lever\.co\/v0\/postings\/acme%20co\?mode=json/);
});

/* ---------- Ashby ---------- */

const ashbyFixture = {
  jobs: [
    {
      title: "Director of Engineering",
      location: "Tel Aviv",
      secondaryLocations: [{ location: "Herzliya" }],
      isRemote: false,
      jobUrl: "https://jobs.ashbyhq.com/acme/1",
      descriptionPlain: "Lead two groups.",
      publishedAt: "2026-03-04T08:00:00Z",
      compensationTierSummary: "₪40K - ₪55K",
    },
  ],
};

test("ashby maps a posting with compensation", async (t) => {
  t.mock.method(globalThis, "fetch", async () => respond(ashbyFixture));
  const [job] = (await ashby.fetch(ctx("ashby"))).jobs;

  assert.equal(job.title, "Director of Engineering");
  assert.ok(job.locations.includes("Herzliya"), "secondary locations are kept");
  assert.equal(job.comp?.amount, 40000);
  assert.equal(job.comp?.currency, "ILS");
  assert.equal(job.comp?.period, "month");
});

test("ashby reads tiered compensation when the summary is not a string", async (t) => {
  const tiered = {
    jobs: [
      {
        title: "EM",
        location: "Tel Aviv",
        isRemote: true,
        compensation: {
          compensationTiers: [
            {
              components: [{ minValue: 30000, currencyCode: "ILS", interval: "MONTH" }],
            },
          ],
        },
      },
    ],
  };
  t.mock.method(globalThis, "fetch", async () => respond(tiered));
  const [job] = (await ashby.fetch(ctx("ashby"))).jobs;
  assert.equal(job.comp?.amount, 30000);
  assert.equal(job.remote, true);
});

/* ---------- RemoteOK ---------- */

const remoteokFixture = [
  { legal: "See https://remoteok.com/api for terms" },
  {
    position: "Staff Engineer",
    company: "Globex",
    url: "https://remoteok.com/jobs/1",
    location: "Worldwide",
    description: "Distributed systems.",
    date: "2026-04-05T00:00:00Z",
  },
  { position: "", company: "Broken" },
];

test("remoteok skips the legal notice and keeps real postings", async (t) => {
  t.mock.method(globalThis, "fetch", async () => respond(remoteokFixture));
  const result = await remoteok.fetch(ctx("remoteok"));

  assert.equal(result.jobs.length, 1);
  const [job] = result.jobs;
  assert.equal(job.company, "Globex");
  assert.equal(job.title, "Staff Engineer");
  assert.equal(job.remote, true);
});

test("remoteok reports a network failure without throwing", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("ETIMEDOUT");
  });
  const result = await remoteok.fetch(ctx("remoteok"));
  assert.equal(result.jobs.length, 0);
  assert.match(result.errors[0].message, /ETIMEDOUT/);
});

test("a non-200 answer becomes an error, not a crash", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("nope", { status: 503, statusText: "Unavailable" }));
  const result = await ashby.fetch(ctx("ashby"));
  assert.equal(result.jobs.length, 0);
  assert.match(result.errors[0].message, /HTTP 503/);
});

/* ---------- Workable global feed ---------- */

test("Workable pages through the country feed", async () => {
  const real = globalThis.fetch;
  const seen: string[] = [];
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    seen.push(url);
    return respond(
      seen.length === 1
        ? {
            jobs: [
              {
                id: "job-1",
                title: "Engineering Manager",
                url: "https://jobs.workable.com/view/1",
                description: "<p>Lead.</p>",
                locations: ["Tel Aviv, Israel"],
                location: { city: "Tel Aviv", countryName: "Israel" },
                workplace: "on_site",
                company: { title: "Example Name" },
                created: "2026-12-01T00:00:00Z",
              },
            ],
            nextPageToken: "next",
          }
        : { jobs: [] },
    );
  }) as typeof fetch;

  try {
    const full = { ...ctx("workable"), market: { ...market, country_names: ["Israel"] } };
    const result = await workable.fetch(full);
    assert.equal(result.jobs.length, 1);
    assert.equal(result.jobs[0].company, "Example Name");
    assert.deepEqual(result.jobs[0].locations, ["Tel Aviv, Israel"]);
    assert.match(seen[0], /location=Israel/);
    assert.match(seen[1], /pageToken=next/);
    assert.equal(result.errors.length, 0);
  } finally {
    globalThis.fetch = real;
  }
});

/* ---------- HiBob ---------- */

test("HiBob reads a tenant with the company header", async () => {
  const real = globalThis.fetch;
  let header = "";
  globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
    header = new Headers(init?.headers).get("companyidentifier") ?? "";
    return respond({
      jobAdDetails: [
        {
          id: "job-1",
          title: "Engineering Manager",
          description: "<p>Lead.</p>",
          country: "Israel",
          site: "Tel Aviv",
          workspaceType: "on_site",
          publishedAt: "2026-12-01",
          postingLocations: [{ city: "Tel Aviv", country: "Israel" }],
        },
      ],
    });
  }) as typeof fetch;

  try {
    const result = await hibob.fetch(ctx("hibob", "example-name"));
    assert.equal(header, "example-name");
    assert.equal(result.jobs.length, 1);
    assert.equal(result.jobs[0].url, "https://example-name.careers.hibob.com/jobs/job-1");
    assert.deepEqual(result.jobs[0].locations, ["Tel Aviv, Israel"]);
  } finally {
    globalThis.fetch = real;
  }
});

/* ---------- Workday ---------- */

test("Workday reads a board through its POST list and GET detail", async () => {
  const real = globalThis.fetch;
  const calls: { url: string; method: string; body: string }[] = [];
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: String(init?.body ?? "") });
    if (method === "POST") {
      return respond({
        total: 2,
        jobPostings: [
          { title: "Engineering Manager", externalPath: "/job/Tel-Aviv/Manager_1", locationsText: "Tel Aviv, Israel" },
          { title: "Sales Lead", externalPath: "/job/Tel-Aviv/Sales_2", locationsText: "Tel Aviv, Israel" },
        ],
      });
    }
    return respond({
      jobPostingInfo: {
        title: "Engineering Manager",
        jobDescription: "<p>Lead the platform team.</p>",
        location: "Tel Aviv, Israel",
        startDate: "2026-12-01",
        externalUrl: "https://example.wd5.myworkdayjobs.com/ExampleCareers/job/Manager_1",
      },
    });
  }) as typeof fetch;

  try {
    const result = await workday.fetch(ctx("workday", "example.wd5.myworkdayjobs.com/ExampleCareers"));
    assert.equal(result.errors.length, 0);
    assert.equal(result.jobs.length, 2);
    assert.equal(result.jobs[0].title, "Engineering Manager");
    assert.equal(
      result.jobs[0].url,
      "https://example.wd5.myworkdayjobs.com/ExampleCareers/job/Manager_1",
    );
    assert.deepEqual(result.jobs[0].locations, ["Tel Aviv, Israel"]);
    assert.equal(result.jobs[0].postedAt, "2026-12-01");
    assert.ok(calls[0].method === "POST");
    assert.match(calls[0].url, /\/wday\/cxs\/example\/ExampleCareers\/jobs$/);
    assert.deepEqual(JSON.parse(calls[0].body), {
      appliedFacets: {},
      limit: 20,
      offset: 0,
      searchText: "",
    });
  } finally {
    globalThis.fetch = real;
  }
});

test("Workday rejects a board that is not a host and site pair", async () => {
  const result = await workday.fetch(ctx("workday", "example-careers"));
  assert.equal(result.jobs.length, 0);
  assert.match(result.errors[0].message, /bad board/);
});

/* ---------- SmartRecruiters ---------- */

test("SmartRecruiters maps a posting and reads its detail", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    if (url.includes("/postings/")) {
      return respond({
        jobAd: {
          sections: {
            companyDescription: { text: "Example Name builds things." },
            jobDescription: { text: "<p>Lead the platform team.</p>" },
            qualifications: { text: "<ul><li>Ten years</li></ul>" },
          },
        },
      });
    }
    return respond({
      totalFound: 1,
      content: [
        {
          id: "7440001",
          name: "Engineering Manager",
          releasedDate: "2026-12-01T00:00:00Z",
          location: { city: "Tel Aviv", country: "il", remote: false, fullLocation: "Tel Aviv, Israel" },
        },
      ],
    });
  }) as typeof fetch;

  try {
    const result = await smartrecruiters.fetch(ctx("smartrecruiters", "example-name"));
    assert.equal(result.errors.length, 0);
    assert.equal(result.jobs.length, 1);
    assert.equal(result.jobs[0].company, "Acme");
    assert.equal(result.jobs[0].url, "https://jobs.smartrecruiters.com/example-name/7440001");
    assert.match(result.jobs[0].description, /Lead the platform team/);
    assert.match(result.jobs[0].description, /Example Name builds things/);
    assert.deepEqual(result.jobs[0].locations, ["Tel Aviv, Israel"]);
  } finally {
    globalThis.fetch = real;
  }
});

/* ---------- Jooble ---------- */

test("Jooble reads the plan's keywords for the market's country", async () => {
  const real = globalThis.fetch;
  const env = envObject();
  env.JOOBLE_KEY = "test-key";
  let body: Record<string, unknown> = {};
  globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
    body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    return respond({
      totalCount: 1,
      jobs: [
        {
          title: "Engineering Manager",
          company: "Example Name",
          location: "Tel Aviv",
          snippet: "<b>Lead</b> the platform team.",
          salary: "",
          link: "https://jooble.example/job/1",
          updated: "2026-12-01T00:00:00Z",
        },
      ],
    });
  }) as typeof fetch;

  try {
    const result = await jooble.fetch({
      ...ctx("jooble"),
      market: { ...market, country_names: ["Israel"] },
      keywords: ["engineering management"],
    });
    assert.equal(result.errors.length, 0);
    assert.equal(result.jobs.length, 1);
    assert.equal(body.keywords, "engineering management");
    assert.equal(body.location, "Israel");
    assert.equal(result.jobs[0].company, "Example Name");
    assert.equal(result.jobs[0].source, "jooble");
  } finally {
    delete env.JOOBLE_KEY;
    globalThis.fetch = real;
  }
});

test("Jooble adds nothing without its key or without plan keywords", async () => {
  const env = envObject();
  delete env.JOOBLE_KEY;
  const withoutKey = await jooble.fetch(ctx("jooble"));
  assert.equal(withoutKey.jobs.length, 0);
  assert.match(withoutKey.errors[0].message, /JOOBLE_KEY/);

  env.JOOBLE_KEY = "test-key";
  try {
    const withoutKeywords = await jooble.fetch(ctx("jooble"));
    assert.equal(withoutKeywords.jobs.length, 0);
    assert.match(withoutKeywords.errors[0].message, /no plan keywords/);
  } finally {
    delete env.JOOBLE_KEY;
  }
});

test("a market can turn a keyless adapter off explicitly", () => {
  const market = {
    country: "IL",
    sources: { smartrecruiters: { enabled: false }, workday: { enabled: false } },
  } as never;
  assert.deepEqual(enabledSourceNames(market), []);
});

test("every platform the market enables is read", () => {
  const market = {
    country: "IL",
    sources: {
      greenhouse: { enabled: true },
      lever: { enabled: true },
      remoteok: { enabled: true },
      ashby: { enabled: false },
    },
  } as never;

  // No allow-list argument exists: a run cannot be narrowed to one platform.
  // The adapters that need no key run unless the market turns them off.
  assert.deepEqual(enabledSourceNames(market), [
    "greenhouse",
    "lever",
    "remoteok",
    "smartrecruiters",
    "workday",
  ]);
});
