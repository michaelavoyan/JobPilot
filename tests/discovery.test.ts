import { test } from "node:test";
import assert from "node:assert/strict";
import {
  boardToCompany,
  buildQueries,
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

test("a comeet URL yields the company UID, not the slug", () => {
  assert.deepEqual(parseAtsUrl("https://www.comeet.com/jobs/drivenets/72.006"), {
    ats: "comeet",
    uid: "72.006",
  });
  assert.deepEqual(parseAtsUrl("https://www.comeet.com/jobs/team8/5A.00A/x"), {
    ats: "comeet",
    uid: "5A.00A",
  });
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

test("queries cover every ATS for every city", () => {
  const queries = buildQueries(market, ["Tel Aviv", "Herzliya"]);
  assert.equal(queries.length, 8);
  assert.ok(queries.some((q) => q === "jobs.lever.co Tel Aviv"));
  assert.ok(queries.some((q) => q === "comeet.com Herzliya"));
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
