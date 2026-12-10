import type { Job } from "../types.ts";
import type { Source, SourceResult, IngestCtx } from "./types.ts";
import { asArray, pick } from "./types.ts";
import { atsJson } from "./ats-fetch.ts";
import { buildJob } from "../enrich/index.ts";

const PAGE = "https://jobs.workable.com/api/v1/jobs";
const MAX_PAGES = 25;

/**
 * One global feed filtered by country. Workable's per-company widget is the
 * other half; this one reaches employers the directory has never seen.
 */
export const workable: Source = {
  name: "workable",
  feed: true,

  async fetch(ctx: IngestCtx): Promise<SourceResult> {
    const jobs: Job[] = [];
    const errors: SourceResult["errors"] = [];
    const country = ctx.market.country_names?.[0] ?? ctx.market.country;

    let token: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const url = new URL(PAGE);
      url.searchParams.set("location", country);
      if (token) url.searchParams.set("pageToken", token);

      try {
        const data = (await atsJson(url.toString())) as {
          jobs?: unknown[];
          nextPageToken?: string;
        };
        for (const raw of asArray<unknown>(data.jobs)) {
          const title = pick<string>(raw, ["title"]) ?? "";
          const company = pick<string>(pick(raw, ["company"]), ["title"]) ?? "";
          const id = pick<string>(raw, ["id"]) ?? "";
          if (!title || !company || !id) continue;

          const location = pick<Record<string, string>>(raw, ["location"]);
          const locations = asArray<string>(pick(raw, ["locations"]));
          const city = pick<string>(location, ["city"]) ?? "";
          const countryName = pick<string>(location, ["countryName"]) ?? "";
          const place = [city, countryName].filter(Boolean).join(", ");

          jobs.push(
            buildJob(
              {
                source: "workable",
                company,
                title,
                url: pick<string>(raw, ["url"]) ?? "",
                locations: locations.length ? locations : place ? [place] : [],
                remote: pick<string>(raw, ["workplace"]) === "remote",
                description: pick<string>(raw, ["description"]) ?? "",
                postedAt: pick<string>(raw, ["created", "updated"]) ?? undefined,
              },
              ctx.market,
            ),
          );
        }
        token = data.nextPageToken;
        if (!token || !data.jobs?.length) break;
      } catch (err) {
        errors.push({ source: "workable", message: (err as Error).message });
        break;
      }
    }

    return { jobs, errors };
  },
};
