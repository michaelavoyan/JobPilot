import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverBeforeRun } from "../src/engine/auto-discover.ts";
import { loadMarket } from "../src/engine/config.ts";
import { buildQueries, marketCities } from "../src/engine/discovery.ts";
import { listBoards, open, upsertBoards } from "../src/storage/db.ts";
import { configDir, setConfigDir, templatesDir } from "../src/engine/util.ts";
import { savePlan } from "../src/engine/plan.ts";

/** A config directory with a profile and a legacy track the matcher can read. */
function configDirWithProfile(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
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
  return dir;
}

async function withSearch<T>(
  dir: string,
  handler: (url: string) => unknown,
  fn: () => Promise<T>,
): Promise<T> {
  const before = configDir();
  const key = process.env.SERPER_API_KEY;
  const realFetch = globalThis.fetch;
  process.env.SERPER_API_KEY = "test-key";
  setConfigDir(dir);
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    const body = url.includes("google.serper.dev")
      ? handler(url)
      : { jobs: [{ title: "Engineering Manager" }, { title: "Sales Rep" }] };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = realFetch;
    setConfigDir(before);
    rmSync(dir, { recursive: true, force: true });
    if (key === undefined) delete process.env.SERPER_API_KEY;
    else process.env.SERPER_API_KEY = key;
  }
}

test("without a search key there is no discovery", async () => {
  const dir = configDirWithProfile("jobpilot-auto-none-");
  const before = configDir();
  setConfigDir(dir);
  try {
    const db = open(":memory:");
    assert.equal(await discoverBeforeRun(db, loadMarket()), null);
  } finally {
    setConfigDir(before);
    rmSync(dir, { recursive: true, force: true });
  }
});

test("every run searches, whatever the directory holds", async () => {
  const dir = configDirWithProfile("jobpilot-auto-big-");
  await withSearch(dir, () => ({ organic: [{ link: "https://boards.greenhouse.io/newco" }] }), async () => {
    const db = open(":memory:");
    // A directory of twelve boards used to silence discovery for a week.
    upsertBoards(
      db,
      Array.from({ length: 12 }, (_, i) => ({
        ats: "greenhouse",
        ident: `old${i}`,
        name: `Old ${i}`,
      })),
    );

    let searches = 0;
    const real = globalThis.fetch;
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      if (String(input).includes("google.serper.dev")) searches++;
      return real(input as RequestInfo, init);
    }) as typeof fetch;
    try {
      const result = await discoverBeforeRun(db, loadMarket());
      assert.deepEqual(result, { added: 1, matchedRoles: 1 });
      assert.equal(listBoards(db, false).length, 13);
      assert.equal(
        searches,
        buildQueries(loadMarket(), marketCities(loadMarket())).length,
        "the full market is searched",
      );
    } finally {
      globalThis.fetch = real;
    }
  });
});

test("a plan adds queries, it does not replace the market sweep", async () => {
  const dir = configDirWithProfile("jobpilot-auto-plan-");
  await withSearch(dir, () => ({ organic: [] }), async () => {
    savePlan({
      version: 1,
      createdAt: "2026-12-11T00:00:00.000Z",
      field: { id: "it", label: "Hi-Tech", context: "", excludeTitles: [] },
      tracks: [],
      filters: { locationPolicy: "", seniorityPolicy: "", payPolicy: "" },
      sources: ["greenhouse"],
      discovery: { queries: ["acme careers"] },
    });
    const db = open(":memory:");

    let searches = 0;
    const real = globalThis.fetch;
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      if (String(input).includes("google.serper.dev")) searches++;
      return real(input as RequestInfo, init);
    }) as typeof fetch;
    try {
      await discoverBeforeRun(db, loadMarket());
      assert.equal(
        searches,
        buildQueries(loadMarket(), marketCities(loadMarket())).length + 1,
        "the sweep and the plan's own query are both spent",
      );
    } finally {
      globalThis.fetch = real;
    }
  });
});

test("the same company is not added twice, and the search still runs", async () => {
  const dir = configDirWithProfile("jobpilot-auto-repeat-");
  await withSearch(dir, () => ({ organic: [{ link: "https://boards.greenhouse.io/acme" }] }), async () => {
    const db = open(":memory:");
    const market = loadMarket();

    const first = await discoverBeforeRun(db, market);
    assert.deepEqual(first, { added: 1, matchedRoles: 1 });

    const second = await discoverBeforeRun(db, market);
    assert.deepEqual(second, { added: 0, matchedRoles: 1 }, "it searched again and added nothing new");
    assert.equal(listBoards(db, false).length, 1);
  });
});
