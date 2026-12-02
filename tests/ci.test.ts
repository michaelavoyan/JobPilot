import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";

const root = resolve(import.meta.dirname, "..");
const read = (path: string) => parse(readFileSync(resolve(root, path), "utf8")) as Record<string, any>;

test("the required check runs the declared floor and cannot write", () => {
  const wf = read(".github/workflows/test.yml");
  assert.deepEqual(wf.permissions, { contents: "read" });
  assert.ok(wf.jobs.test, "the required check exists");
  assert.equal(wf.jobs.test.steps[1].with["node-version"], 24);
  assert.ok(wf.jobs["test-next"], "the newer line is watched");
  assert.ok(wf.jobs.audit, "dependency advisories are visible");
  assert.ok(wf.jobs.size, "PR size is reported on the summary");
  const runs = (wf.jobs.test.steps as { run?: string }[]).map((s) => s.run ?? "").join("\n");
  assert.match(runs, /build:ui/, "the required job builds the page");
  assert.match(runs, /test:ui/, "and runs its tests");
  assert.match(runs, /build:web/, "the required job builds the local-first site");
  assert.match(JSON.stringify(wf.jobs.test.steps), /IS_SETTINGS_ON/, "the flag is required");
});

test("deployment is a version tag, not every merge", () => {
  const wf = read(".github/workflows/deploy.yml");
  assert.deepEqual(Object.keys(wf.on).sort(), ["push", "workflow_dispatch"]);
  assert.deepEqual(wf.on.push.tags, ["v*"], "a tag is the deploy trigger");
  assert.equal(wf.on.push.branches, undefined, "a merge alone deploys nothing");
  assert.deepEqual(wf.permissions, { contents: "read" });
  assert.equal(wf.concurrency.group, "deploy-production");
  assert.equal(wf.concurrency["cancel-in-progress"], false, "deploys never overlap");

  const steps = wf.jobs.deploy.steps as { run?: string; env?: Record<string, string> }[];
  const runs = steps.map((s) => s.run ?? "").join("\n");
  assert.match(runs, /merge-base --is-ancestor/, "the tag must be on main");
  assert.match(runs, /npm test/, "the suite runs before a deploy");
  assert.match(runs, /test:ui/);
  assert.match(runs, /build:web/, "the site is built");
  assert.match(runs, /wrangler@4\.\d+\.\d+ deploy/, "a pinned Wrangler deploys");

  const env = JSON.stringify(steps);
  assert.match(env, /secrets\.CLOUDFLARE_API_TOKEN/);
  assert.match(env, /secrets\.CLOUDFLARE_ACCOUNT_ID/);
  assert.match(env, /secrets\.OPENCODE_API_KEY/, "owner model key is synced from GitHub");
  assert.match(env, /secrets\.SERPER_API_KEY/, "owner search key is synced from GitHub");
  assert.match(runs, /secret put/, "the Worker secrets are updated by the deploy");
  assert.doesNotMatch(JSON.stringify(wf), /pull_request/, "a fork must never reach the token");
});

test("a large pull request is reported, never blocked", () => {
  const wf = read(".github/workflows/test.yml");
  const runs = (wf.jobs.size.steps as { run?: string }[]).map((s) => s.run ?? "").join("\n");
  assert.match(runs, /400/, "the guidance is named");
  assert.match(runs, /::warning/, "it warns");
  assert.doesNotMatch(runs, /exit 1/, "and does not fail the build");
});

test("tests can be started by hand", () => {
  const wf = read(".github/workflows/test.yml");
  assert.ok("workflow_dispatch" in wf.on, "a manual run is possible");
});

test("a release refuses a tag that is not a complete release", () => {
  const wf = read(".github/workflows/release.yml");
  assert.deepEqual(wf.permissions, { contents: "write" });
  assert.deepEqual(wf.on.push.tags, ["v*"]);
  assert.equal(wf.on.workflow_dispatch.inputs.tag.required, true, "a failed release can be retried");

  const steps = wf.jobs.release.steps as { name?: string; run?: string }[];
  const runs = steps.map((s) => s.run ?? "").join("\n");
  assert.match(runs, /\^v\[0-9\]\+/, "the tag must be vX.Y.Z");
  assert.match(runs, /package\.json/, "the tag must match the package version");
  assert.match(runs, /merge-base --is-ancestor/, "the tag must be on main");
  assert.match(runs, /is not on main/, "and say so when it is not");
  assert.match(runs, /origin\/main:docs\/releases/, "notes are read from main, so a retry can fix them");
  assert.match(runs, /docs\/releases/, "notes come from a committed file");
  assert.match(runs, /missing or empty/, "and their absence fails the release");
});

test("integration is manual, guarded, and the only secret reader", () => {
  const wf = read(".github/workflows/integration.yml");
  assert.deepEqual(Object.keys(wf.on), ["workflow_dispatch"], "never triggered by a PR");
  assert.deepEqual(wf.permissions, { contents: "read" });
  assert.equal(wf.jobs.live.if, "github.repository == 'michaelavoyan/JobPilot'");
  assert.equal("env" in wf.jobs.live, false, "secrets are per step, not job-wide");

  const steps = JSON.stringify(wf.jobs.live.steps);
  assert.match(steps, /secrets\.SERPER_API_KEY/);
  assert.match(steps, /secrets\.OPENCODE_API_KEY/);
  assert.match(steps, /vars\.LLM_MODEL/, "the model name is a variable, not a secret");
  assert.doesNotMatch(JSON.stringify(wf), /pull_request/, "a fork must never reach it");
});
