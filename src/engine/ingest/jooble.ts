import type { Job } from "../types.ts";
import type { Market } from "../config.ts";
import type { Source, SourceResult, IngestCtx } from "./types.ts";
import { asArray, pick, postJson } from "./types.ts";
import { buildJob } from "../enrich/index.ts";
import { env, numEnv } from "../util.ts";

const BASE = "https://jooble.org/api";
/** The API has no per-country index; a keyword and a place are its query. */
const MAX_KEYWORDS = 4;

/**
 * Jooble is an aggregator with a partner API, so it reaches boards this build
 * has never discovered without scraping anybody. The keywords are the model's
 * own field and tracks; the location is the market's country. The key belongs
 * to the deployment, so the source stays off until JOOBLE_KEY is set.
 */
export function mapResults(data: unknown, market: Market): Job[] {
  const jobs: Job[] = [];
  for (const item of asArray<Record<string, unknown>>(pick(data, ["jobs"]))) {
    const title = pick<string>(item, ["title"]) ?? "";
    const link = pick<string>(item, ["link"]) ?? "";
    if (!title || !link) continue;

    const company = pick<string>(item, ["company"]) ?? "Unknown";
    const where = pick<string>(item, ["location"]) ?? "";
    const salary = pick<string>(item, ["salary"]) ?? "";
    const snippet = pick<string>(item, ["snippet"]) ?? "";

    jobs.push(
      buildJob(
        {
          source: "jooble",
          company,
          title,
          url: link,
          locations: where ? [where] : [],
          remote: /\bremote\b|work from home/i.test(where),
          description: [salary ? `Salary: ${salary}` : "", snippet].filter(Boolean).join("\n\n"),
          postedAt: pick<string>(item, ["updated"]) ?? undefined,
        },
        market,
      ),
    );
  }
  return jobs;
}

export const jooble: Source = {
  name: "jooble",
  feed: true,

  async fetch(ctx: IngestCtx): Promise<SourceResult> {
    const errors: SourceResult["errors"] = [];
    const jobs: Job[] = [];

    const key = env("JOOBLE_KEY");
    if (!key) {
      return { jobs, errors: [{ source: "jooble", message: "JOOBLE_KEY not set" }] };
    }

    // A run always has a plan, so the keywords are the model's, not a list in
    // this file. Without one the feed would be an unfiltered dump.
    const keywords = (ctx.keywords ?? []).map((word) => word.trim()).filter(Boolean).slice(0, MAX_KEYWORDS);
    if (!keywords.length) {
      return { jobs, errors: [{ source: "jooble", message: "no plan keywords" }] };
    }

    const location = ctx.market.country_names?.[0] ?? ctx.market.country;
    const pages = Math.max(1, numEnv("JOOBLE_PAGES", 2));
    const seen = new Set<string>();

    for (const keyword of keywords) {
      for (let page = 1; page <= pages; page++) {
        try {
          const data = await postJson(`${BASE}/${encodeURIComponent(key)}`, {
            keywords: keyword,
            location,
            page,
          });
          const mapped = mapResults(data, ctx.market);
          for (const job of mapped) {
            if (seen.has(job.id)) continue;
            seen.add(job.id);
            jobs.push(job);
          }
          if (mapped.length < 20) break;
        } catch (err) {
          errors.push({ source: "jooble", message: `${keyword} page ${page}: ${(err as Error).message}` });
          break;
        }
      }
    }

    return { jobs, errors };
  },
};
