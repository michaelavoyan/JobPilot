import type { Job } from "../types.ts";
import type { Source, SourceResult, IngestCtx } from "./types.ts";
import { asArray, getJson, pick } from "./types.ts";
import { buildJob } from "../enrich/index.ts";

const BASE = "https://api.smartrecruiters.com/v1/companies";
/** Postings per company whose detail is fetched; the list is cheap, details are not. */
const DETAILS = 60;

/**
 * SmartRecruiters publishes every company's postings at a public API. The list
 * carries the title and location; the description needs one request per
 * posting, so only the first sixty are read in full.
 */
export const smartrecruiters: Source = {
  name: "smartrecruiters",
  defaultOn: true,

  async fetch(ctx: IngestCtx): Promise<SourceResult> {
    const jobs: Job[] = [];
    const errors: SourceResult["errors"] = [];
    const targets = ctx.companies.filter((c) => c.source === "smartrecruiters");

    for (const co of targets) {
      const slug = co.slug ?? co.uid;
      if (!slug) continue;
      try {
        const list = (await getJson(`${BASE}/${encodeURIComponent(slug)}/postings?limit=100`)) as {
          content?: unknown[];
        };
        const postings = asArray<Record<string, unknown>>(list.content);
        if (!postings.length) {
          errors.push({ source: "smartrecruiters", message: `${co.name}: returned 0 postings` });
          continue;
        }

        let detailsRead = 0;
        for (const posting of postings) {
          const title = pick<string>(posting, ["name", "title"]) ?? "";
          const id = pick<string>(posting, ["id", "uuid"]) ?? "";
          if (!title || !id) continue;

          const location = pick<Record<string, unknown>>(posting, ["location"]);
          const where =
            pick<string>(location, ["fullLocation"]) ??
            [pick<string>(location, ["city"]), pick<string>(location, ["region"]), pick<string>(location, ["country"])]
              .filter(Boolean)
              .join(", ");
          const remote = pick<boolean>(location, ["remote"]) === true || /\bremote\b/i.test(where);

          let description = "";
          if (detailsRead < DETAILS) {
            detailsRead++;
            try {
              const detail = (await getJson(
                `${BASE}/${encodeURIComponent(slug)}/postings/${encodeURIComponent(id)}`,
              )) as Record<string, unknown>;
              const ad = pick<Record<string, unknown>>(detail, ["jobAd"]);
              const sections = pick<Record<string, unknown>>(ad, ["sections"]);
              description = ["companyDescription", "jobDescription", "qualifications", "additionalInformation"]
                .map((key) => pick<string>(pick(sections, [key]), ["text"]) ?? "")
                .filter(Boolean)
                .join("\n\n");
            } catch {
              /* the posting is still worth listing without its text */
            }
          }

          jobs.push(
            buildJob(
              {
                source: "smartrecruiters",
                company: co.name,
                title,
                url: `https://jobs.smartrecruiters.com/${encodeURIComponent(slug)}/${encodeURIComponent(id)}`,
                locations: where ? [where] : [],
                remote,
                description,
                postedAt: pick<string>(posting, ["releasedDate"]) ?? undefined,
              },
              ctx.market,
            ),
          );
        }
      } catch (err) {
        errors.push({ source: "smartrecruiters", message: `${co.name}: ${(err as Error).message}` });
      }
    }

    return { jobs, errors };
  },
};
