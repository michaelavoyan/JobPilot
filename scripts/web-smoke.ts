/**
 * End-to-end check of the local-first site: real browser, real worker, real
 * OPFS database, with only the external providers stubbed.
 *
 * Needs `npm run build:web` and Playwright's Chromium. Run: npm run test:web
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { chromium } from "playwright";

const PORT = 5180;
const BASE = `http://127.0.0.1:${PORT}`;

if (!existsSync("dist/web/index.html")) {
  throw new Error("dist/web is missing. Run: npm run build:web");
}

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

const PROFILE = {
  name: "Jane Doe",
  headline: "Engineering leader",
  experience: { total_years: 19, management_years: 9 },
  domains: ["platform"],
  stack: ["TypeScript"],
  previous_titles: [],
  ai_practice: [],
  people_management: [],
  languages: { English: "fluent" },
  citizenship: [],
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const pageErrors: string[] = [];
page.on("pageerror", (error) => pageErrors.push(String(error)));

try {
  await waitForServer();

  const PLAN = {
    field: {
      id: "it",
      label: "Hi-Tech & Software",
      context: "software and platform leadership",
      excludeTitles: ["sales", "recruiter"],
    },
    tracks: [
      {
        key: "b_senior_em",
        label: "Engineering Manager",
        weight: 1,
        brief: "Leads a product engineering team.",
        title_include: ["engineering manager", "team lead"],
        title_exclude: ["junior"],
      },
    ],
    filters: { locationPolicy: "Israel", seniorityPolicy: "none", payPolicy: "none" },
    sources: ["greenhouse", "lever", "ashby", "comeet", "remoteok", "workable"],
    discovery: { queries: [] },
  };

  const contentFor = (body: string) =>
    body.includes("You plan one job-search run")
      ? JSON.stringify(PLAN)
      : body.includes("Extract the profile")
      ? JSON.stringify(PROFILE)
      : JSON.stringify({
          results: [
            { i: 0, scores: { b_senior_em: { score: 84, reasons: ["platform fit"], flags: [] } } },
          ],
        });

  await page.route("https://api.deepseek.com/**", async (route) => {
    const content = contentFor(route.request().postData() ?? "");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        choices: [{ message: { content } }],
        usage: { prompt_tokens: 100, completion_tokens: 50 },
        model: "deepseek-chat",
      }),
    });
  });

  // Owner mode calls the Worker proxy; Vite preview has none, so answer it.
  await page.route("**/api/llm", async (route) => {
    const content = contentFor(route.request().postData() ?? "");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        text: content,
        model: "owner-model",
        tokensIn: 100,
        tokensOut: 50,
      }),
    });
  });
  await page.route("**/api/search", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ urls: [] }),
    });
  });

  // The public company-directory probe is a production enhancement; this
  // browser check has no budget for thousands of outside requests.
  await page.route("https://www.israelhightech.com/**", (route) => route.abort());

  await page.route("https://remoteok.com/api", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        { legal: "notice" },
        {
          position: "Engineering Manager",
          company: "Acme",
          location: "Remote",
          url: "https://example.com/1",
          description: "Platform engineering leadership role. TypeScript.",
          date: "2026-11-30",
        },
      ]),
    });
  });

  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[role="dialog"]');
  await page.getByRole("button", { name: "Skip" }).click();
  // Per-user mode has Settings; owner mode hides it and calls the proxy.
  await page.getByRole("button", { name: "Settings" }).click();
  if (await page.locator("#provider").count()) {
    await page.selectOption("#provider", "deepseek");
    await page.fill('input[aria-label="Model"]', "deepseek-chat");
    await page.press('input[aria-label="Model"]', "Tab");
    await page.fill('input[aria-label="AI key"]', "test-key");
    await page.press('input[aria-label="AI key"]', "Tab");
    await page.waitForSelector(".settings-status");
  }
  await page.getByRole("button", { name: "Close" }).click();

  await page.setInputFiles("#cv", {
    name: "jane.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Jane Doe\n\nEngineering leader with 19 years in platform teams. ".repeat(5)),
  });
  await page.waitForFunction(
    () => document.querySelector("#subtitle")?.textContent?.includes("jane.md"),
    { timeout: 30_000 },
  );

  await page.click("#search");
  await page.waitForFunction(
    () =>
      /1 collected · 1 checked · 1 scored/.test(
        document.querySelector("#searchStatus")?.textContent ?? "",
      ),
    null,
    { timeout: 90_000 },
  );

  await page.waitForSelector(".job", { timeout: 20_000 });
  const cards = await page.locator(".job").count();
  if (cards !== 1) throw new Error(`expected one match, saw ${cards}`);
  const score = (await page.locator(".job .score").first().textContent())?.trim();
  if (score !== "84%") throw new Error(`expected score 84%, saw ${score}`);

  await page.locator(".job button.skipped").first().click();
  await page.waitForSelector("[role=status]");
  await page.waitForFunction(
    () => document.querySelector("#hiddenSummary")?.textContent === "1 hidden",
    { timeout: 10_000 },
  );

  await page.waitForTimeout(800);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#hiddenSummary");
  const hidden = (await page.locator("#hiddenSummary").textContent())?.trim();
  if (hidden !== "1 hidden") throw new Error(`the decision did not survive a reload: ${hidden}`);

  // Stop: a slow model call must be cancelled, not waited out. The route holds
  // every scoring request for eight seconds; a stop that works finishes first.
  let slowScoring = true;
  const holdScoring = async (route: import("playwright").Route) => {
    const body = route.request().postData() ?? "";
    if (slowScoring && body.includes("# JOBS")) {
      await new Promise((resolve) => setTimeout(resolve, 8_000));
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        text: contentFor(body),
        model: "owner-model",
        tokensIn: 100,
        tokensOut: 50,
      }),
    });
  };
  // Both key modes: per-user calls the provider, owner mode the proxy.
  await page.route("**/api/llm", holdScoring);
  await page.route("https://api.deepseek.com/**", holdScoring);

  await page.click("#search");
  // The filter line is logged immediately before the scoring call, which the
  // route holds open; a previous run's line must not be mistaken for this one.
  await page.waitForFunction(
    () => /evaluated/.test(document.querySelector("#searchStatus")?.textContent ?? ""),
    null,
    { timeout: 60_000 },
  );
  await page.waitForTimeout(300);
  const stopBegan = Date.now();
  await page.getByRole("button", { name: "Stop" }).click();
  await page.waitForFunction(
    () => /Stopped/.test(document.querySelector("#searchStatus")?.textContent ?? ""),
    null,
    { timeout: 5_000 },
  );
  const stopTook = Date.now() - stopBegan;
  if (stopTook > 5_000) throw new Error(`stopping took ${stopTook}ms`);
  slowScoring = false;

  // The engine really exited: a new run goes through and finishes.
  await page.click("#search");
  await page.waitForFunction(
    () => /scored/.test(document.querySelector("#searchStatus")?.textContent ?? ""),
    null,
    { timeout: 90_000 },
  );

  // The reset wipes this browser: the CV is gone and the welcome returns.
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Clear data" }).click();
  await page.getByRole("button", { name: "Clear everything" }).click();
  await page.waitForSelector('[role="dialog"]', { timeout: 90_000 });
  await page.waitForFunction(
    () => /add your CV to begin/.test(document.querySelector("#subtitle")?.textContent ?? ""),
    null,
    { timeout: 60_000 },
  );

  if (pageErrors.length) throw new Error(`page errors: ${pageErrors.join(" | ")}`);
  console.log("web: settings, CV, field, run, stop, decision, reload and reset are green");
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
