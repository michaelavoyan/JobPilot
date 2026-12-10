/**
 * Renders the local-first site with demo data and writes the README images.
 *
 * No personal data and no provider calls: a temporary SQLite database and
 * profile are zipped, imported through the page's own Import data control, and
 * captured. Needs `npm run build:web` and Playwright's Chromium.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { strToU8, zipSync } from "fflate";
import { initConfig } from "../src/engine/setup.ts";
import { setConfigDir } from "../src/engine/util.ts";
import { open, recordDecision, saveScores, upsertJobs } from "../src/storage/db.ts";
import { renderProfileYaml, writeProfile } from "../src/engine/profile/write.ts";
import type { Job } from "../src/engine/types.ts";

const PORT = 7791;
// The screenshot is the product a visitor gets, not the owner's diagnostics.
process.env.SHOT_DEBUG ??= "0";

const BASE = `http://127.0.0.1:${PORT}`;
const TRACK = "b_senior_em";

if (!existsSync("dist/web/index.html")) {
  throw new Error("dist/web is missing. Run: npm run build:web");
}

const dir = mkdtempSync(join(tmpdir(), "jobpilot-demo-"));
const config = join(dir, "config");
initConfig(config, "il");
setConfigDir(config);

writeProfile(
  renderProfileYaml(
    {
      name: "Alex Demo",
      headline: "Engineering leader",
      current_title: "Engineering Manager",
      previous_titles: ["Team Lead"],
      experience: { total_years: 15, management_years: 7, max_team_size: 12, employment_status: "open_to_work" },
      domains: ["platform", "developer tools"],
      stack: ["TypeScript", "Node.js", "React", "AWS"],
      ai_practice: ["LLM tooling"],
      people_management: ["hiring", "coaching"],
      languages: { English: "fluent" },
      citizenship: [],
    },
    "demo-cv.md",
    "2026-12-02",
  ),
  { force: true },
);

const jobs: Job[] = [];
const scores: { jobId: string; track: string; score: number; reasons: string[]; flags: string[] }[] = [];
const add = (id: string, title: string, company: string, score: number, reasons: string[], flags: string[] = []) => {
  jobs.push({
    id,
    source: "demo",
    company,
    title,
    url: `https://example.com/${id}`,
    locations: ["Tel Aviv"],
    remote: id.endsWith("r"),
    description: `${title} at ${company}. Platform and developer-tooling leadership.`,
    postedAt: "2026-11-30",
    lang: "en",
    country: "IL",
  });
  scores.push({ jobId: id, track: TRACK, score, reasons, flags });
};

add("m1", "Engineering Manager, Platform", "Northwind", 88, ["platform scope matches", "team size 8"]);
add("m2", "Group Lead, Developer Experience", "Lumen", 83, ["developer tooling", "hands-on leadership"]);
add("m3", "Engineering Manager, Core", "Atlas", 79, ["backend platform", "7 reports"]);
add("a1", "Engineering Manager, Mobile", "Juniper", 86, ["mobile platform", "direct match"]);
add("a2", "Senior Engineering Manager", "Cobalt", 82, ["group scope", "hiring experience"]);
add("a3", "Head of Platform", "Meridian", 78, ["platform ownership"]);
add("a4", "Engineering Manager, Data", "Onyx", 72, ["data platform"]);
add("a5", "Development Manager", "Pine", 68, ["delivery leadership"]);
add("a6", "R&D Manager", "Quartz", 66, ["R&D scope"]);

const skipped: [string, string, string, number, string][] = [
  ["s1", "Engineering Manager, AdTech", "Adhouse", 64, "adtech"],
  ["s2", "Engineering Manager, Payments", "Ledgerly", 60, "fintech"],
  ["s3", "Director of Engineering", "Vista", 55, "too senior"],
  ["s4", "Engineering Manager, Sales", "Pipeline", 50, "sales org"],
  ["s5", "Team Lead, Support", "Helpdesk", 48, "support"],
  ["s6", "Engineering Manager, Gaming", "Pixel", 45, "gaming"],
  ["s7", "Engineering Manager, Hardware", "Circuit", 42, "hardware"],
  ["s8", "Engineering Manager, QA", "Checker", 40, "QA"],
  ["s9", "Engineering Manager, Mobile", "Faraway", 38, "commute"],
  ["s10", "Engineering Manager, Backend", "Legacy", 35, "legacy stack"],
];
for (const [id, title, company, score, note] of skipped) {
  add(id, title, company, score, [note], ["domain_gap"]);
}

const db = open();
upsertJobs(db, jobs);
saveScores(db, scores, "demo", "demo-hash");
for (const id of ["a1", "a2", "a3", "a4", "a5", "a6"]) recordDecision(db, id, "applied");
for (const [id] of skipped) recordDecision(db, id, "skipped");

const insert = db.prepare(
  `INSERT INTO learning_constraints (id, kind, value, note, job_id, status, at)
   VALUES (?, ?, ?, ?, NULL, ?, ?)`,
);
insert.run("domain_penalty:fintech", "domain_penalty", "fintech", "no more fintech", "proposed", "2026-12-01");
insert.run("location_far", "location_penalty", null, "remote only", "confirmed", "2026-12-01");

const snapshot = join(dir, "jobs.db");
db.exec(`VACUUM INTO '${snapshot.replace(/'/g, "''")}'`);
db.close();

// The target is a run plan, not a shipped track catalog.
const plan = {
  version: 1,
  createdAt: "2026-12-04T00:00:00.000Z",
  field: {
    id: "it",
    label: "Hi-Tech & Software",
    context: "software and technology leadership",
    excludeTitles: ["sales", "recruiter"],
  },
  tracks: [
    {
      key: "em",
      label: "Engineering Manager",
      enabled: true,
      weight: 1,
      order: 1,
      brief: "Leads a product engineering team with 3-8 reports.",
      title_include: ["engineering manager", "team lead", "engineering lead"],
      title_exclude: ["junior"],
      field: "it",
    },
  ],
  filters: { locationPolicy: "Israel", seniorityPolicy: "No juniors", payPolicy: "None" },
  sources: ["greenhouse", "lever", "ashby", "comeet", "remoteok", "workable"],
  discovery: { queries: [] },
};
writeFileSync(join(config, "run-plan.json"), JSON.stringify(plan, null, 2));

const bundle = zipSync({
  "jobs.db": new Uint8Array(readFileSync(snapshot)),
  "profile.yaml": strToU8(readFileSync(join(config, "profile.yaml"), "utf8")),
  "market.yaml": strToU8(readFileSync(join(config, "market.yaml"), "utf8")),
  "run-plan.json": strToU8(readFileSync(join(config, "run-plan.json"), "utf8")),
});
const zipPath = join(dir, "demo.zip");
writeFileSync(zipPath, bundle);

let serverOutput = "";
const server = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "preview",
    "--config",
    "vite.web.config.ts",
    "--host",
    "127.0.0.1",
    "--port",
    String(PORT),
    "--strictPort",
  ],
  { stdio: ["ignore", "pipe", "pipe"] },
);
server.stdout?.on("data", (chunk: Buffer) => (serverOutput += chunk.toString()));
server.stderr?.on("data", (chunk: Buffer) => (serverOutput += chunk.toString()));

async function waitForServer(): Promise<void> {
  for (let attempt = 0; attempt < 150; attempt++) {
    try {
      const response = await fetch(BASE);
      if (response.ok) return;
    } catch {
      /* not listening yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`the preview server did not start: ${serverOutput.slice(0, 500)}`);
}

const browser = await chromium.launch();
const width = Number(process.env.SHOT_WIDTH ?? 1440);
const page = await browser.newPage({
  viewport: { width, height: width < 700 ? 900 : 1200 },
  deviceScaleFactor: 1,
  // The brand image is the dark theme unless asked for the light one.
  colorScheme: process.env.SHOT_THEME === "light" ? "light" : "dark",
});
page.on("dialog", (dialog) => dialog.accept());

try {
  await waitForServer();

  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[role="dialog"]');
  await page.getByRole("button", { name: "Skip" }).click();

  // Seed through the real import route: owner builds hide the Settings control
  // that would otherwise carry the demo data.
  const base64 = readFileSync(zipPath).toString("base64");
  const status = await page.evaluate(async (payload) => {
    const binary = atob(payload);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const file = new File([bytes], "demo.zip", { type: "application/zip" });
    const response = await fetch("/api/import", { method: "POST", body: file });
    return response.status;
  }, base64);
  if (status !== 200) throw new Error(`demo import failed: HTTP ${status}`);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector(".job", { timeout: 30_000 });
  await page.waitForSelector("#learning", { timeout: 30_000 });
  await page.waitForTimeout(800);

  // Per-user builds have Settings and need a demo key so the capture does not
  // advertise a broken setup; owner builds hide the section entirely. The
  // deployed site is owner mode, and the README image should look like it.
  if (await page.getByRole("button", { name: "Settings" }).count()) {
    await page.getByRole("button", { name: "Settings" }).click();
    if (await page.locator("#provider").count()) {
      await page.selectOption("#provider", "deepseek");
      await page.fill('input[aria-label="Model"]', "deepseek-chat");
      await page.press('input[aria-label="Model"]', "Tab");
      await page.fill('input[aria-label="AI key"]', "demo-key");
      await page.press('input[aria-label="AI key"]', "Tab");
      await page.waitForTimeout(700);
    }
    await page.getByRole("button", { name: "Close" }).click();
  }

  const shot = process.env.SHOT_OUT ?? "docs/screenshot.png";
  await page.screenshot({ path: resolve(shot), fullPage: width < 700 });
  await page.locator("#learning").screenshot({ path: resolve("docs/learning.png") });
  console.log(`wrote ${shot}`);
} finally {
  await browser.close();
  server.kill("SIGTERM");
  rmSync(dir, { recursive: true, force: true });
}
