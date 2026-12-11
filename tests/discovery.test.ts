import { test } from "node:test";
import assert from "node:assert/strict";
import {
  boardToCompany,
  buildQueries,
  countRoles,
  discoverCompanies,
  discoveryDetail,
  discoveryFailure,
  displayName,
  inBands,
  parseAtsUrl,
  parseBands,
  searchFailureKind,
} from "../src/engine/discovery.ts";
import type { Market } from "../src/engine/config.ts";

const market: Market = {
  country: "IL",
  currency: "ILS",
  comp_period: "month",
  sources: {},
  clearance_patterns: [],
  exclude_title_patterns: [],
  city_aliases: { "תל אביב": "Tel Aviv", מרחוק: "Remote" },
  currency_markers: { ILS: ["₪"] },
  remote_deny_regions: [],
};

test("career URLs give up the ATS tenant", () => {
  assert.deepEqual(parseAtsUrl("https://jobs.lever.co/acme/1234"), { ats: "lever", slug: "acme" });
  assert.deepEqual(parseAtsUrl("https://boards.greenhouse.io/acme/jobs/1"), {
    ats: "greenhouse",
    slug: "acme",
  });
  assert.deepEqual(parseAtsUrl("https://job-boards.greenhouse.io/acme"), {
    ats: "greenhouse",
    slug: "acme",
  });
  assert.deepEqual(parseAtsUrl("https://jobs.ashbyhq.com/acme/abc"), { ats: "ashby", slug: "acme" });
});

test("Workable and HiBob career URLs yield their tenant", () => {
  assert.deepEqual(parseAtsUrl("https://apply.workable.com/example-name/"), {
    ats: "workable",
    slug: "example-name",
  });
  assert.deepEqual(parseAtsUrl("https://example-name.careers.hibob.com/jobs/1"), {
    ats: "hibob",
    slug: "example-name",
  });
});

test("a comeet URL yields the company UID, not the slug", () => {
  assert.deepEqual(parseAtsUrl("https://www.comeet.com/jobs/drivenets/72.006"), {
    ats: "comeet",
    uid: "72.006",
  });
  assert.deepEqual(parseAtsUrl("https://www.comeet.com/jobs/team8/5A.00A/x"), {
    ats: "comeet",
    uid: "5A.00A",
  });
  assert.deepEqual(parseAtsUrl("https://example.wd5.myworkdayjobs.com/ExampleCareers/job/1"), {
    ats: "workday",
    slug: "example.wd5.myworkdayjobs.com/ExampleCareers",
  });
  assert.deepEqual(
    parseAtsUrl("https://example.wd5.myworkdayjobs.com/en-US/ExampleCareers/job/Tel-Aviv/Role_1"),
    { ats: "workday", slug: "example.wd5.myworkdayjobs.com/ExampleCareers" },
  );
  assert.deepEqual(parseAtsUrl("https://jobs.smartrecruiters.com/ExampleName/123"), {
    ats: "smartrecruiters",
    slug: "examplename",
  });
  assert.equal(parseAtsUrl("https://example.wd5.myworkdayjobs.com/"), null);
});

test("non-ATS URLs are ignored", () => {
  assert.equal(parseAtsUrl("https://www.linkedin.com/jobs/view/123"), null);
  assert.equal(parseAtsUrl("https://example.com/careers"), null);
  assert.equal(parseAtsUrl("not a url"), null);
  assert.equal(parseAtsUrl("https://www.comeet.com/about"), null);
});

test("bands parse from the formats people type", () => {
  assert.deepEqual(parseBands("1-20,21-100"), [
    { min: 1, max: 20 },
    { min: 21, max: 100 },
  ]);
  assert.deepEqual(parseBands("500+"), [{ min: 500, max: Number.POSITIVE_INFINITY }]);
  assert.throws(() => parseBands("big"), /bad band/);
  assert.throws(() => parseBands(""), /no bands/);
});

test("a board is kept only when its open roles fall in a selected band", () => {
  const bands = parseBands("1-20,101-500");
  assert.equal(inBands(5, bands), true);
  assert.equal(inBands(20, bands), true);
  assert.equal(inBands(21, bands), false);
  assert.equal(inBands(200, bands), true);
  assert.equal(inBands(900, bands), false);
});

test("slug becomes a readable company name", () => {
  assert.equal(displayName("moon-active"), "Moon Active");
  assert.equal(displayName("snyk"), "Snyk");
  assert.equal(displayName("aidoc_medical"), "Aidoc Medical");
});

test("a remembered board becomes a collectable company", () => {
  assert.deepEqual(
    boardToCompany({ ats: "greenhouse", ident: "acme", name: "Acme" }),
    { name: "Acme", source: "greenhouse", slug: "acme" },
  );
  assert.deepEqual(boardToCompany({ ats: "lever", ident: "acme", name: "Acme" }), {
    name: "Acme",
    source: "lever",
    slug: "acme",
  });
  assert.deepEqual(boardToCompany({ ats: "ashby", ident: "acme", name: "Acme" }), {
    name: "Acme",
    source: "ashby",
    slug: "acme",
  });
});

test("a Comeet board keeps its token, which the API requires", () => {
  assert.deepEqual(
    boardToCompany({ ats: "comeet", ident: "72.006", token: "abc123", name: "Acme" }),
    { name: "Acme", source: "comeet", uid: "72.006", token: "abc123" },
  );
});

test("queries cover every ATS for every city, plus the country", () => {
  const queries = buildQueries(market, ["Tel Aviv", "Herzliya"]);
  assert.equal(queries.length, 24);
  assert.ok(queries.some((q) => q === "jobs.lever.co Tel Aviv"));
  assert.ok(queries.some((q) => q === "comeet.com Herzliya"));
  assert.ok(queries.some((q) => q === "boards.greenhouse.io IL"));
  assert.ok(queries.some((q) => q === "apply.workable.com Tel Aviv"));
  assert.ok(queries.some((q) => q === "careers.hibob.com Tel Aviv"));
  assert.ok(queries.some((q) => q === "myworkdayjobs.com Tel Aviv"));
  assert.ok(queries.some((q) => q === "jobs.smartrecruiters.com IL"));
});

test("queries run in a pool instead of one after another", async () => {
  let inFlight = 0;
  let peak = 0;
  const searchFn = async (query: string) => {
    inFlight++;
    peak = Math.max(peak, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    inFlight--;
    return [`https://example.com/${query}`];
  };

  const result = await discoverCompanies({
    market,
    cities: [],
    bands: parseBands("1-20"),
    queries: ["a", "b", "c", "d"],
    concurrency: 3,
    searchFn,
  });

  assert.equal(result.stats.queries, 4);
  assert.equal(result.stats.urls, 4);
  assert.ok(peak > 1, "more than one query was in flight");
  assert.ok(peak <= 3, "the pool never exceeded its limit");
  assert.equal(result.errors.length, 0);
});

test("a search failure is reported and stops the run", async () => {
  const result = await discoverCompanies({
    market,
    cities: ["Tel Aviv"],
    bands: parseBands("1-20"),
    maxQueries: 2,
    searchFn: async () => {
      throw new Error("HTTP 429");
    },
  });

  assert.equal(result.boards.length, 0);
  assert.equal(result.stats.urls, 0);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /HTTP 429/);
});

test("search results with no ATS board are an empty discovery, not an error", async () => {
  const result = await discoverCompanies({
    market,
    cities: ["Tel Aviv"],
    bands: parseBands("1-20"),
    maxQueries: 1,
    searchFn: async () => [
      "https://example.com/careers",
      "https://www.linkedin.com/jobs/view/123",
    ],
  });

  assert.equal(result.boards.length, 0);
  assert.equal(result.stats.urls, 2);
  assert.equal(result.stats.candidates, 0);
  assert.equal(result.errors.length, 0);
});

test("a discovery report separates found, stored and added", () => {
  const detail = discoveryDetail({ boards: [], errors: ["HTTP 401"] }, 0, 0);
  assert.deepEqual(detail, {
    found: 0,
    stored: 0,
    added: 0,
    matchedRoles: 0,
    errors: 1,
    failure: "key",
  });
});

test("provider errors become a failure message, an empty list does not", () => {
  assert.equal(discoveryFailure([]), null);
  assert.match(discoveryFailure(["HTTP 401"]), /1 search error/);
  assert.match(discoveryFailure(["HTTP 401"]), /HTTP 401/);
  assert.match(discoveryFailure(["a", "b"]), /2 search error/);
});

test("search failures are classified by what the user can do", () => {
  assert.equal(searchFailureKind([]), null);
  assert.equal(searchFailureKind(["q: serper HTTP 401: bad key"]), "key");
  assert.equal(searchFailureKind(["q: HTTP 403 Forbidden"]), "key");
  assert.equal(searchFailureKind(["q: serper HTTP 429: slow down"]), "rate-limit");
  assert.equal(searchFailureKind(["q: HTTP 502 Bad Gateway"]), "network");
  assert.equal(searchFailureKind(["q: fetch failed"]), "network");
  assert.equal(searchFailureKind(["q: The operation was aborted due to timeout"]), "network");
  assert.equal(searchFailureKind(["q: something unexpected"]), "other");
});

test("a board is counted by the roles in the field, not its headcount", () => {
  const product = (title: string) => /product designer/i.test(title);

  assert.deepEqual(
    countRoles(
      "greenhouse",
      { jobs: [{ title: "Sales Rep" }, { title: "Product Designer" }, { title: "Product Designer" }] },
      product,
    ),
    { total: 3, matched: 2 },
  );
  assert.deepEqual(
    countRoles("lever", [{ text: "Product Designer" }, { text: "Backend Engineer" }], product),
    { total: 2, matched: 1 },
  );
  assert.deepEqual(
    countRoles("ashby", { jobs: [{ title: "Product Designer" }] }, product),
    { total: 1, matched: 1 },
  );
  assert.deepEqual(
    countRoles("comeet", [{ name: "Product Designer" }, { name: "Sales" }], product),
    { total: 2, matched: 1 },
  );
});

test("without a title filter every role counts, as before", () => {
  assert.deepEqual(
    countRoles("greenhouse", { jobs: [{ title: "Sales Rep" }, { title: "Product Designer" }] }),
    { total: 2, matched: 2 },
  );
  assert.deepEqual(countRoles("lever", [{}, {}]), { total: 2, matched: 2 });
});

test("discovery accepts a board for its roles in the field, not its headcount", async () => {
  const original = globalThis.fetch;
  const boards: Record<string, unknown> = {
    "https://boards-api.greenhouse.io/v1/boards/acme/jobs": {
      jobs: [{ title: "Sales Rep" }, { title: "Support Specialist" }],
    },
    "https://boards-api.greenhouse.io/v1/boards/designco/jobs": {
      jobs: [{ title: "Senior Product Designer" }, { title: "Sales Rep" }],
    },
  };
  globalThis.fetch = (async (input: unknown) => {
    const body = boards[String(input)] ?? { jobs: [] };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;

  try {
    const searchFn = async () => [
      "https://boards.greenhouse.io/acme",
      "https://boards.greenhouse.io/designco",
    ];

    const product = await discoverCompanies({
      market,
      cities: ["Tel Aviv"],
      bands: parseBands("1-20"),
      maxQueries: 1,
      searchFn,
      titles: (title) => /designer/i.test(title),
    });
    assert.deepEqual(product.boards.map((b) => b.name), ["Designco"]);
    assert.equal(product.boards[0].matchedRoles, 1);
    assert.equal(product.boards[0].openRoles, 2);

    const unfiltered = await discoverCompanies({
      market,
      cities: ["Tel Aviv"],
      bands: parseBands("1-20"),
      maxQueries: 1,
      searchFn,
    });
    assert.equal(unfiltered.boards.length, 2, "no profile means every role counts");
  } finally {
    globalThis.fetch = original;
  }
});

test("discovery verifies a Workday board through its POST list", async () => {
  const original = globalThis.fetch;
  let method = "";
  globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
    method = init?.method ?? "GET";
    return new Response(
      JSON.stringify({
        total: 2,
        jobPostings: [{ title: "Engineering Manager" }, { title: "Sales Rep" }],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;

  try {
    const result = await discoverCompanies({
      market,
      cities: ["Tel Aviv"],
      bands: parseBands("1-20"),
      maxQueries: 1,
      searchFn: async () => ["https://example.wd1.myworkdayjobs.com/Careers/job/1"],
    });
    assert.equal(method, "POST");
    assert.equal(result.boards.length, 1);
    assert.equal(result.boards[0].ats, "workday");
    assert.equal(result.boards[0].slug, "example.wd1.myworkdayjobs.com/Careers");
    assert.equal(result.boards[0].name, "Example");
    assert.equal(result.boards[0].openRoles, 2);
  } finally {
    globalThis.fetch = original;
  }
});

test("the report counts the roles that matched the field", () => {
  const detail = discoveryDetail(
    {
      boards: [
        { ats: "greenhouse", ident: "a", name: "A", openRoles: 10, matchedRoles: 3 },
        { ats: "lever", ident: "b", name: "B", openRoles: 4, matchedRoles: 2 },
      ],
      errors: [],
    },
    2,
    1,
  );
  assert.equal(detail.matchedRoles, 5);
});

test("a plan's queries replace the generated city loop", async () => {
  const original = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (input: unknown) => {
    asked.push(String(input));
    return new Response(JSON.stringify({ jobs: [] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  try {
    const result = await discoverCompanies({
      market,
      cities: ["Tel Aviv"],
      bands: parseBands("1-20"),
      maxQueries: 2,
      queries: ["plan query one", "plan query two"],
      searchFn: async (query) => {
        asked.push(query);
        return [];
      },
    });
    assert.deepEqual(asked, ["plan query one", "plan query two"]);
    assert.equal(result.stats.queries, 2);
  } finally {
    globalThis.fetch = original;
  }
});
