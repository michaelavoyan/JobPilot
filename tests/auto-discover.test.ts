import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverIfDue, dueForDiscovery } from "../src/engine/auto-discover.ts";
import { loadMarket } from "../src/engine/config.ts";
import { buildQueries, marketCities } from "../src/engine/discovery.ts";
import { getMeta, listBoards, open, setMeta, upsertBoards } from "../src/storage/db.ts";
import { configDir, setConfigDir, templatesDir } from "../src/engine/util.ts";

test("discovery is due when configured and the week has passed", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  const full = 40;
  assert.equal(dueForDiscovery(undefined, now, true, full), true, "first run, whatever the directory holds");
  assert.equal(dueForDiscovery(undefined, now, false, full), false, "no key, no queries");
  assert.equal(
    dueForDiscovery(new Date(now.getTime() - 6 * 86_400_000).toISOString(), now, true, full),
    false,
  );
  assert.equal(
    dueForDiscovery(new Date(now.getTime() - 8 * 86_400_000).toISOString(), now, true, full),
    true,
  );
  assert.equal(dueForDiscovery("not a date", now, true, full), true);
});

test("a thin directory is due hourly, not weekly", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  const hour = new Date(now.getTime() - 90 * 60_000).toISOString();
  const recent = new Date(now.getTime() - 5 * 60_000).toISOString();
  assert.equal(dueForDiscovery(hour, now, true, 3), true, "a thin directory retries after an hour");
  assert.equal(dueForDiscovery(recent, now, true, 3), false, "but not on every run");
  assert.equal(dueForDiscovery(hour, now, true, 40), false, "a full directory still waits a week");
});

test("a directory above ten boards still refreshes, because the timer was never written", async () => {
  // Regression: the old gate required fewer than ten boards *and* a stale
  // timer. An install that had a directory from the removed UI therefore never
  // searched and never recorded a timer, so it could never start.
  const dir = mkdtempSync(join(tmpdir(), "jobpilot-auto-big-"));
  writeFileSync(join(dir, "market.yaml"), readFileSync(join(templatesDir(), "market.il.yaml"), "utf8"));
  writeFileSync(
    join(dir, "profile.yaml"),
    "name: Test\nfield: it\nexperience: { total_years: 19, management_years: 9 }\n",
  );
  writeFileSync(
    join(dir, "tracks.yaml"),
    "tracks:\n  b:\n    field: it\n    title_include: [engineering manager]\n",
  );

  const before = configDir();
  const key = process.env.SERPER_API_KEY;
  const realFetch = globalThis.fetch;
  process.env.SERPER_API_KEY = "test-key";
  setConfigDir(dir);

  let searches = 0;
  globalThis.fetch = (async (input: unknown) => {
    const isSearch = String(input).includes("google.serper.dev");
    if (isSearch) searches++;
    const body = isSearch
      ? { organic: [{ link: "https://boards.greenhouse.io/newco" }] }
      : { jobs: [{ title: "Engineering Manager" }] };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;

  try {
    const db = open(":memory:");
    upsertBoards(
      db,
      Array.from({ length: 12 }, (_, i) => ({
        ats: "greenhouse",
        ident: `old${i}`,
        name: `Old ${i}`,
      })),
    );
    const result = await discoverIfDue(db, loadMarket());
    assert.deepEqual(result, { added: 1, matchedRoles: 1 });
    assert.equal(listBoards(db, false).length, 13);
    assert.equal(
      searches,
      buildQueries(loadMarket(), marketCities(loadMarket())).length,
      "every city and the country, across four ATS domains",
    );
  } finally {
    globalThis.fetch = realFetch;
    setConfigDir(before);
    rmSync(dir, { recursive: true, force: true });
    if (key === undefined) delete process.env.SERPER_API_KEY;
    else process.env.SERPER_API_KEY = key;
  }
});

test("a small directory is filled before collection, then left alone for a week", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jobpilot-auto-"));
  writeFileSync(join(dir, "market.yaml"), readFileSync(join(templatesDir(), "market.il.yaml"), "utf8"));
  writeFileSync(
    join(dir, "profile.yaml"),
    [
      "name: Test Candidate",
      "field: it",
      "experience: { total_years: 19, management_years: 9 }",
      "domains: [mobile]",
      "stack: [Kotlin]",
    ].join("\n"),
  );
  writeFileSync(
    join(dir, "tracks.yaml"),
    [
      "tracks:",
      "  b:",
      "    field: it",
      "    label: Senior EM",
      "    title_include: [engineering manager]",
    ].join("\n"),
  );

  const before = configDir();
  const key = process.env.SERPER_API_KEY;
  const realFetch = globalThis.fetch;
  process.env.SERPER_API_KEY = "test-key";
  setConfigDir(dir);

  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    const body = url.includes("google.serper.dev")
      ? { organic: [{ link: "https://boards.greenhouse.io/acme" }] }
      : { jobs: [{ title: "Engineering Manager" }, { title: "Sales Rep" }] };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;

  try {
    const db = open(":memory:");
    const market = loadMarket();
    const first = await discoverIfDue(db, market);
    assert.deepEqual(first, { added: 1, matchedRoles: 1 });
    assert.equal(listBoards(db, false).length, 1);
    assert.ok(getMeta(db, "auto-discovery.at"), "the timer is recorded");

    const second = await discoverIfDue(db, market);
    assert.equal(second, null, "the same week does not search again");
  } finally {
    globalThis.fetch = realFetch;
    setConfigDir(before);
    rmSync(dir, { recursive: true, force: true });
    if (key === undefined) delete process.env.SERPER_API_KEY;
    else process.env.SERPER_API_KEY = key;
  }
});

test("a discovery rule change runs once even inside the week", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jobpilot-auto-rules-"));
  writeFileSync(join(dir, "market.yaml"), readFileSync(join(templatesDir(), "market.il.yaml"), "utf8"));
  writeFileSync(join(dir, "profile.yaml"), "name: Test\nfield: it\nexperience: { total_years: 19, management_years: 9 }\n");
  writeFileSync(join(dir, "tracks.yaml"), "tracks:\n  b:\n    field: it\n    title_include: [engineering manager]\n");

  const before = configDir();
  const key = process.env.SERPER_API_KEY;
  const realFetch = globalThis.fetch;
  process.env.SERPER_API_KEY = "test-key";
  setConfigDir(dir);
  globalThis.fetch = (async (input: unknown) => {
    const body = String(input).includes("google.serper.dev")
      ? { organic: [{ link: "https://boards.greenhouse.io/newco" }] }
      : { jobs: [{ title: "Engineering Manager" }] };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;

  try {
    const db = open(":memory:");
    setMeta(db, "auto-discovery.at", new Date().toISOString());
    const result = await discoverIfDue(db, loadMarket());
    assert.deepEqual(result, { added: 1, matchedRoles: 1 });
    assert.equal(getMeta(db, "auto-discovery.rules"), "2");
    assert.equal(await discoverIfDue(db, loadMarket()), null);
  } finally {
    globalThis.fetch = realFetch;
    setConfigDir(before);
    rmSync(dir, { recursive: true, force: true });
    if (key === undefined) delete process.env.SERPER_API_KEY;
    else process.env.SERPER_API_KEY = key;
  }
});
