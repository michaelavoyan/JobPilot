import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { initConfig } from "../src/engine/setup.ts";

const ROOT = resolve(import.meta.dirname, "..");

function stub(source: string): string {
  return `data:text/javascript,${encodeURIComponent(source)}`;
}

function tempConfig(): string {
  const dir = mkdtempSync(join(tmpdir(), "jp-discover-"));
  initConfig(dir, "il");
  return dir;
}

/**
 * Runs the real CLI against a config, with fetch replaced before the command
 * starts. No network, no key, but the same code path the button uses.
 */
function invoke(dir: string, fetchSource: string) {
  const session = `test-${randomUUID()}`;
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      stub(fetchSource),
      "src/cli.ts",
      "discover-web",
      "--bands",
      "1-20",
      "--config",
      dir,
    ],
    {
      cwd: ROOT,
      encoding: "utf8",
      timeout: 30_000,
      env: {
        ...process.env,
        JOBPILOT_SESSION: session,
        SERPER_API_KEY: "test",
        BRAVE_API_KEY: "",
        GOOGLE_API_KEY: "",
        GOOGLE_CSE_ID: "",
      },
    },
  );

  const report = join(ROOT, "runs", `${session}-discover-web.json`);
  return {
    result,
    report,
    detail: () =>
      (
        JSON.parse(readFileSync(report, "utf8")) as {
          detail: Record<string, number>;
        }
      ).detail,
  };
}

test("a provider failure exits non-zero and writes the error to the report", () => {
  const dir = tempConfig();
  const run = invoke(dir, "globalThis.fetch = async () => { throw new Error('fetch failed'); };");
  try {
    assert.equal(run.result.status, 1, "a stopped search is a failed run");
    assert.match(String(run.result.stderr), /discovery stopped after 1 search error/);
    assert.match(String(run.result.stderr), /fetch failed/);

    const detail = run.detail();
    assert.equal(detail.errors, 1);
    assert.equal(detail.found, 0);
    assert.equal(detail.stored, 0);
    assert.equal(detail.added, 0);
    assert.equal(detail.failure, "network", "a dead connection is not blamed on the key");
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(run.report, { force: true });
  }
});

test("a search with no ATS board exits zero with found=0, not an error", () => {
  const dir = tempConfig();
  const run = invoke(
    dir,
    `
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ organic: [{ link: "https://example.com/careers" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    `,
  );
  try {
    assert.equal(run.result.status, 0, "nothing found is a finished search, not a failure");
    assert.match(String(run.result.stdout), /0 boards remembered/);

    const detail = run.detail();
    assert.equal(detail.found, 0);
    assert.equal(detail.stored, 0);
    assert.equal(detail.added, 0);
    assert.equal(detail.errors, 0);
    assert.equal(detail.failure, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(run.report, { force: true });
  }
});

test("re-finding a known board reports found but no directory growth", () => {
  const dir = tempConfig();
  const source = `
    const ok = (body) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    globalThis.fetch = async (url) => {
      const target = String(url);
      if (target.includes("google.serper.dev")) {
        return ok({ organic: [{ link: "https://boards.greenhouse.io/acme" }] });
      }
      if (target.includes("boards-api.greenhouse.io")) {
        return ok({ jobs: [{}, {}, {}] });
      }
      throw new Error("unexpected fetch: " + target);
    };
  `;

  const first = invoke(dir, source);
  try {
    assert.equal(first.result.status, 0);
    const one = first.detail();
    assert.equal(one.found, 1, "one board was verified in the band");
    assert.equal(one.stored, 1);
    assert.equal(one.added, 1, "the first run grows the directory");
    assert.equal(one.failure, null);

    const second = invoke(dir, source);
    try {
      assert.equal(second.result.status, 0);
      const two = second.detail();
      assert.equal(two.found, 1, "the board is found again");
      assert.equal(two.stored, 1, "it is upserted again");
      assert.equal(two.added, 0, "but the directory did not grow");
    } finally {
      rmSync(second.report, { force: true });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(first.report, { force: true });
  }
});
