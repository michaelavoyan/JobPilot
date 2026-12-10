import type { Job } from "../types.ts";
import type { Source, SourceResult, IngestCtx } from "./types.ts";
import { asArray, pick } from "./types.ts";
import { atsJson, atsPost } from "./ats-fetch.ts";
import { buildJob } from "../enrich/index.ts";
import { numEnv } from "../util.ts";

/** Workday caps a page at 20 postings; a larger limit is rejected. */
const PAGE = 20;

export interface WorkdayBoard {
  host: string;
  tenant: string;
  site: string;
}

/**
 * A Workday board is two values, the host (which carries the tenant and the
 * pod) and the career-site path. The directory stores them together as
 * `host/site`, the only shape the boards table has room for.
 */
export function parseWorkdaySlug(slug: string): WorkdayBoard | null {
  const cut = slug.indexOf("/");
  if (cut < 1) return null;
  const host = slug.slice(0, cut).toLowerCase();
  const site = slug.slice(cut + 1).replace(/^\/+|\/+$/g, "");
  if (!host.endsWith(".myworkdayjobs.com") || !site) return null;
  const tenant = host.split(".")[0];
  return tenant ? { host, tenant, site } : null;
}

function cxs(board: WorkdayBoard): string {
  return `https://${board.host}/wday/cxs/${encodeURIComponent(board.tenant)}/${encodeURIComponent(board.site)}`;
}

export function workdayListUrl(board: WorkdayBoard): string {
  return `${cxs(board)}/jobs`;
}

export function workdayDetailUrl(board: WorkdayBoard, externalPath: string): string {
  return `${cxs(board)}${externalPath}`;
}

export function workdayJobUrl(board: WorkdayBoard, externalPath: string): string {
  return `https://${board.host}/${board.site}${externalPath}`;
}

interface WorkdayPosting {
  title?: string;
  externalPath?: string;
  locationsText?: string;
  postedOn?: string;
}

/** One page of the public posting list. The endpoint is POST-only. */
export async function workdayPage(
  board: WorkdayBoard,
  offset: number,
): Promise<{ total: number; postings: WorkdayPosting[] }> {
  const data = (await atsPost(workdayListUrl(board), {
    appliedFacets: {},
    limit: PAGE,
    offset,
    searchText: "",
  })) as { total?: number; jobPostings?: unknown[] };
  return {
    total: Number(data.total ?? 0),
    postings: asArray<WorkdayPosting>(data.jobPostings),
  };
}

interface WorkdayDetail {
  jobDescription?: string;
  location?: string;
  startDate?: string;
  externalUrl?: string;
}

export const workday: Source = {
  name: "workday",
  defaultOn: true,

  async fetch(ctx: IngestCtx): Promise<SourceResult> {
    const jobs: Job[] = [];
    const errors: SourceResult["errors"] = [];
    const targets = ctx.companies.filter((c) => c.source === "workday" && c.slug);
    const pages = Math.max(1, numEnv("WORKDAY_PAGES", 1));
    const details = Math.max(0, numEnv("WORKDAY_DETAILS", 20));

    for (const company of targets) {
      const board = parseWorkdaySlug(company.slug!);
      if (!board) {
        errors.push({ source: "workday", message: `${company.name}: bad board "${company.slug}"` });
        continue;
      }

      let seen = 0;
      let detailsRead = 0;
      try {
        for (let page = 0; page < pages; page++) {
          const { total, postings } = await workdayPage(board, page * PAGE);
          if (!postings.length) break;
          seen += postings.length;

          for (const posting of postings) {
            const title = pick<string>(posting, ["title"]) ?? "";
            const path = pick<string>(posting, ["externalPath"]) ?? "";
            if (!title || !path) continue;

            let detail: WorkdayDetail = {};
            if (detailsRead < details) {
              detailsRead++;
              try {
                const data = (await atsJson(workdayDetailUrl(board, path))) as {
                  jobPostingInfo?: WorkdayDetail;
                };
                detail = data.jobPostingInfo ?? {};
              } catch {
                /* the posting is still worth listing without its text */
              }
            }

            const where = pick<string>(detail, ["location"]) ?? pick<string>(posting, ["locationsText"]) ?? "";
            jobs.push(
              buildJob(
                {
                  source: "workday",
                  company: company.name,
                  title,
                  url: pick<string>(detail, ["externalUrl"]) ?? workdayJobUrl(board, path),
                  locations: where ? [where] : [],
                  remote: /\bremote\b/i.test(where),
                  description: pick<string>(detail, ["jobDescription"]) ?? "",
                  postedAt: pick<string>(detail, ["startDate"]) ?? undefined,
                },
                ctx.market,
              ),
            );
          }

          if (seen >= total) break;
        }
        if (!seen) {
          errors.push({ source: "workday", message: `${company.name}: returned 0 postings` });
        }
      } catch (err) {
        errors.push({ source: "workday", message: `${company.name}: ${(err as Error).message}` });
      }
    }

    return { jobs, errors };
  },
};
