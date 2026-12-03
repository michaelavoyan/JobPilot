import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverIfDue, dueForDiscovery } from "../src/engine/auto-discover.ts";
import { loadMarket } from "../src/engine/config.ts";
import { getMeta, listBoards, open } from "../src/storage/db.ts";
import { configDir, setConfigDir, templatesDir } from "../src/engine/util.ts";

test("discovery is due only when the directory is small, configured and stale", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  assert.equal(dueForDiscovery(0, undefined, now, true), true);
  assert.equal(dueForDiscovery(0, undefined, now, false), false, "no key, no queries");
  assert.equal(dueForDiscovery(10, undefined, now, true), false, "target reached");
  assert.equal(dueForDiscovery(2, new Date(now.getTime() - 6 * 86_400_000).toISOString(), now, true), false);
  assert.equal(dueForDiscovery(2, new Date(now.getTime() - 8 * 86_400_000).toISOString(), now, true), true);
  assert.equal(dueForDiscovery(2, "not a date", now, true), true);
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
