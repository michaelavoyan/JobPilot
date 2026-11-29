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

/**
 * Runs the real CLI against a temporary config, with fetch replaced before the
 * command starts. No network, no key, but the same code path the button uses.
 */
function runDiscovery(fetchSource: string) {
  const dir = mkdtempSync(join(tmpdir(), "jp-discover-"));
  initConfig(dir, "il");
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
    dir,
    report,
    detail: () =>
      (
        JSON.parse(readFileSync(report, "utf8")) as {
          detail: Record<string, number>;
        }
      ).detail,
    cleanup: () => {
      rmSync(dir, { recursive: true, force: true });
      rmSync(report, { force: true });
    },
  };
}

test("a provider failure exits non-zero and writes the error to the report", () => {
  const run = runDiscovery("globalThis.fetch = async () => { throw new Error('offline'); };");
  try {
    assert.equal(run.result.status, 1, "a stopped search is a failed run");
    assert.match(String(run.result.stderr), /discovery stopped after 1 search error/);
    assert.match(String(run.result.stderr), /offline/);

    const detail = run.detail();
    assert.equal(detail.errors, 1);
    assert.equal(detail.found, 0);
    assert.equal(detail.stored, 0);
  } finally {
    run.cleanup();
  }
});

test("a search with no ATS board exits zero with found=0, not an error", () => {
  const run = runDiscovery(`
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ organic: [{ link: "https://example.com/careers" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
  `);
  try {
    assert.equal(run.result.status, 0, "nothing found is a finished search, not a failure");
    assert.match(String(run.result.stdout), /0 boards remembered/);

    const detail = run.detail();
    assert.equal(detail.found, 0);
    assert.equal(detail.stored, 0);
    assert.equal(detail.errors, 0);
  } finally {
    run.cleanup();
  }
});
