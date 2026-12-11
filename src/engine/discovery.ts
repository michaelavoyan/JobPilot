import { env, numEnv, warn } from "./util.ts";
import { getJson } from "./ingest/types.ts";
import { parseWorkdaySlug, workdayPage } from "./ingest/workday.ts";
import type { Company, Market } from "./config.ts";

export interface Candidate {
  ats: string;
  /** Greenhouse / Lever / Ashby tenant. */
  slug?: string;
  /** Comeet company UID. */
  uid?: string;
}

export interface FoundBoard extends Candidate {
  name: string;
  /** Every open role the board reports. */
  openRoles: number;
  /** Roles whose titles match the selected field; equals openRoles without a filter. */
  matchedRoles?: number;
  token?: string;
}

export type Band = { min: number; max: number };

const ATS_HOSTS: { ats: string; host: string }[] = [
  { ats: "lever", host: "jobs.lever.co" },
  { ats: "greenhouse", host: "boards.greenhouse.io" },
  { ats: "ashby", host: "jobs.ashbyhq.com" },
  { ats: "comeet", host: "comeet.com" },
  { ats: "workable", host: "apply.workable.com" },
  { ats: "hibob", host: "careers.hibob.com" },
  { ats: "workday", host: "myworkdayjobs.com" },
  { ats: "smartrecruiters", host: "jobs.smartrecruiters.com" },
];

/**
 * Career URLs carry the tenant in the path, which is why discovery searches
 * for pages rather than for company names: the answer is in the URL.
 */
export function parseAtsUrl(raw: string): Candidate | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, "");
  const parts = url.pathname.split("/").filter(Boolean);

  if (host === "jobs.lever.co" && parts[0]) return { ats: "lever", slug: parts[0] };
  if ((host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io") && parts[0])
    return { ats: "greenhouse", slug: parts[0] };
  if (host === "jobs.ashbyhq.com" && parts[0]) return { ats: "ashby", slug: parts[0] };
  if (host === "apply.workable.com" && parts[0]) return { ats: "workable", slug: parts[0] };
  if (host.endsWith(".careers.hibob.com")) {
    const tenant = host.slice(0, -".careers.hibob.com".length);
    if (tenant) return { ats: "hibob", slug: tenant };
  }
  if (host.endsWith("comeet.com")) {
    const uid = url.pathname.match(/([A-Z0-9]{1,4}\.[A-Z0-9]{3})\b/i)?.[1];
    if (!uid) return null;
    return { ats: "comeet", uid };
  }
  if (host.endsWith(".myworkdayjobs.com")) {
    // A locale may sit in front of the site path: /en-US/<site>/job/...
    const site = parts[0] && /^[a-z]{2}-[a-z]{2}$/i.test(parts[0]) ? parts[1] : parts[0];
    if (!site) return null;
    return { ats: "workday", slug: `${host}/${site}` };
  }
  if ((host === "jobs.smartrecruiters.com" || host === "careers.smartrecruiters.com") && parts[0])
    return { ats: "smartrecruiters", slug: parts[0].toLowerCase() };
  return null;
}

export function parseBands(value: string): Band[] {
  const bands = value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const bad = () => new Error(`bad band "${part}". Use forms like 1-20, 21-100 or 500+`);

      // "500+" is an open-ended band and has no dash.
      if (part.endsWith("+")) {
        const min = Number(part.slice(0, -1).trim());
        if (!Number.isFinite(min)) throw bad();
        return { min, max: Number.POSITIVE_INFINITY };
      }

      const dash = part.indexOf("-");
      if (dash === -1) throw bad();
      const min = Number(part.slice(0, dash).trim());
      const maxRaw = part.slice(dash + 1).trim();
      const max = maxRaw === "" ? Number.POSITIVE_INFINITY : Number(maxRaw);
      if (!Number.isFinite(min) || Number.isNaN(max)) throw bad();
      return { min, max };
    });
  if (!bands.length) throw new Error("no bands given");
  return bands;
}

export function inBands(openRoles: number, bands: Band[]): boolean {
  return bands.some((b) => openRoles >= b.min && openRoles <= b.max);
}

export function displayName(slug: string): string {
  return slug
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export function searchConfigured(): boolean {
  if (env("SEARCH_PROXY")) return true;
  return Boolean(
    env("SERPER_API_KEY") ||
      env("BRAVE_API_KEY") ||
      (env("GOOGLE_API_KEY") && env("GOOGLE_CSE_ID")),
  );
}

/** Search is pluggable because every free search API is metered. */
export async function search(query: string): Promise<string[]> {
  if (env("SEARCH_PROXY")) {
    const res = await fetch("/api/search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query }),
    });
    if (!res.ok) {
      throw new Error(`search proxy HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const data = (await res.json()) as { urls?: string[] };
    return data.urls ?? [];
  }

  const brave = env("BRAVE_API_KEY");
  if (brave) {
    const data = await getJson(
      `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=20`,
      { "x-subscription-token": brave },
    );
    return (data as { web?: { results?: { url?: string }[] } }).web?.results
      ?.map((r) => r.url ?? "")
      .filter(Boolean) ?? [];
  }

  // Serper: Google results, 2,500 free queries, no card. The practical
  // free option since Brave introduced card-only plans and Google closed the
  // Custom Search JSON API to new customers.
  const serper = env("SERPER_API_KEY");
  if (serper) {
    const res = await fetch("https://google.serper.dev/search", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": serper },
      body: JSON.stringify({ q: query, num: 20 }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`serper HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = (await res.json()) as { organic?: { link?: string }[] };
    return (data.organic ?? []).map((r) => r.link ?? "").filter(Boolean);
  }

  const key = env("GOOGLE_API_KEY");
  const cx = env("GOOGLE_CSE_ID");
  if (key && cx) {
    const data = await getJson(
      `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(key)}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(query)}`,
    );
    return ((data as { items?: { link?: string }[] }).items ?? [])
      .map((i) => i.link ?? "")
      .filter(Boolean);
  }

  throw new Error(
    "no search provider configured. Set SERPER_API_KEY (free, no card), " +
      "BRAVE_API_KEY, or GOOGLE_API_KEY and GOOGLE_CSE_ID.",
  );
}

/** The cities a market actually names, used by both discovery paths. */
export function marketCities(market: Market): string[] {
  return [
    ...new Set(
      Object.values(market.city_aliases ?? {}).filter(
        (v) => v !== "Remote" && v !== "Hybrid" && v.length > 2,
      ),
    ),
  ];
}

export function buildQueries(market: Market, cities: string[]): string[] {
  const places = cities.length ? cities : [market.country];
  const queries: string[] = [];
  for (const place of places) {
    for (const { host } of ATS_HOSTS) {
      // No `site:` and no quoting: Serper's free tier rejects queries that
      // combine a domain with a quoted phrase. The host as a term is weaker
      // but allowed, and the parser keeps only ATS links anyway.
      queries.push(`${host} ${place}`);
    }
  }
  // One query per platform for the country itself. City queries miss boards
  // that rank for the country rather than a city; this is cheap and finds them.
  const country = market.country_names?.[0] ?? market.country;
  for (const { host } of ATS_HOSTS) queries.push(`${host} ${country}`);
  return queries;
}

function atsUrl(c: Candidate): string {
  switch (c.ats) {
    case "lever":
      return `https://api.lever.co/v0/postings/${encodeURIComponent(c.slug!)}?mode=json`;
    case "greenhouse":
      return `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(c.slug!)}/jobs`;
    case "ashby":
      return `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(c.slug!)}`;
    case "smartrecruiters":
      return `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(c.slug!)}/postings?limit=100`;
    default:
      return "";
  }
}

/** The titles a board publishes, in the shape its platform uses. */
function boardTitles(ats: string, data: unknown): string[] {
  if (ats === "lever") {
    return Array.isArray(data)
      ? data.map((job) => String((job as { text?: string })?.text ?? ""))
      : [];
  }
  if (ats === "comeet") {
    return Array.isArray(data)
      ? data.map((position) => String((position as { name?: string })?.name ?? ""))
      : [];
  }
  if (ats === "smartrecruiters") {
    const content = (data as { content?: { name?: string }[] })?.content;
    return Array.isArray(content) ? content.map((job) => String(job?.name ?? "")) : [];
  }
  if (ats === "workday") {
    const postings = (data as { jobPostings?: { title?: string }[] })?.jobPostings;
    return Array.isArray(postings) ? postings.map((job) => String(job?.title ?? "")) : [];
  }
  const jobs = (data as { jobs?: { title?: string }[] })?.jobs;
  return Array.isArray(jobs) ? jobs.map((job) => String(job?.title ?? "")) : [];
}

/**
 * Counts the roles on a board, and how many of them belong to the field. With
 * no matcher every role counts, which is the old behaviour for a directory
 * without a profile to read.
 */
export function countRoles(
  ats: string,
  data: unknown,
  titles?: (title: string) => boolean,
): { total: number; matched: number } {
  const list = boardTitles(ats, data);
  const total = list.length;
  return {
    total,
    matched: titles ? list.filter((title) => title && titles(title)).length : total,
  };
}

async function comeetToken(slug: string, uid: string): Promise<string | undefined> {
  try {
    const res = await fetch(`https://www.comeet.com/jobs/${slug}/${uid}`, {
      headers: { "user-agent": "jobpilot/0.1" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return undefined;
    const html = await res.text();
    return html.match(/["']token["']\s*:\s*["']([A-Za-z0-9_-]{6,})["']/)?.[1];
  } catch {
    return undefined;
  }
}

export type SearchFailureKind = "key" | "rate-limit" | "network" | "other";

/**
 * Classifies the first provider error by what the user can do about it.
 * Status codes are the reliable signal; the message patterns cover a fetch
 * that never got a response.
 */
export function searchFailureKind(errors: string[]): SearchFailureKind | null {
  if (!errors.length) return null;
  const text = errors.join(" ").toLowerCase();
  const status = Number(text.match(/http (\d{3})/)?.[1] ?? 0);
  if (status === 401 || status === 403) return "key";
  if (status === 429) return "rate-limit";
  if (status >= 500) return "network";
  if (/fetch failed|timed? ?out|econn|enotfound|aborted/.test(text)) return "network";
  return "other";
}

export interface DiscoverOptions {
  market: Market;
  cities: string[];
  bands: Band[];
  maxQueries?: number;
  maxBoards?: number;
  /** Injected by tests; production uses the configured provider. */
  searchFn?: (query: string) => Promise<string[]>;
  /** Restricts acceptance to boards with at least one role in this field. */
  titles?: (title: string) => boolean;
  /** The run plan's own queries; when present they replace the city loop. */
  queries?: string[];
  /** Queries in flight at once; provider rate limits decide the ceiling. */
  concurrency?: number;
}

export interface DiscoverResult {
  boards: FoundBoard[];
  stats: {
    queries: number;
    urls: number;
    candidates: number;
    verified: number;
    inBands: number;
  };
  errors: string[];
}

/**
 * Search -> collect ATS URLs -> probe each -> keep the ones with open roles in
 * the requested bands. Nothing is written here; the caller decides what to add.
 */
export async function discoverCompanies(opts: DiscoverOptions): Promise<DiscoverResult> {
  const errors: string[] = [];
  const generated = opts.queries?.length
    ? opts.queries
    : buildQueries(opts.market, opts.cities);
  const queries = generated.slice(0, opts.maxQueries ?? 40);

  const find = opts.searchFn ?? search;
  // Queries are independent, so they run in a small pool instead of one after
  // another. Results are stored by query position, so the URL order — and with
  // it the candidate order — is exactly what a sequential loop produced. One
  // provider failure stops new queries from starting, but the ones in flight
  // finish; the first failure in query order is the one reported.
  const concurrency = Math.max(
    1,
    Math.min(8, opts.concurrency ?? numEnv("SEARCH_CONCURRENCY", 4)),
  );
  const perQuery: string[][] = queries.map(() => []);
  const failures: (string | null)[] = queries.map(() => null);
  let next = 0;
  let stopped = false;
  const searchWorker = async () => {
    while (!stopped) {
      const index = next++;
      if (index >= queries.length) return;
      try {
        perQuery[index] = await find(queries[index]);
      } catch (err) {
        failures[index] = `${queries[index]}: ${(err as Error).message}`;
        stopped = true;
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, queries.length || 1) }, searchWorker),
  );
  const failure = failures.find((value) => value !== null);
  if (failure) errors.push(failure);
  const urls = perQuery.flat();

  const seen = new Set<string>();
  const candidates: Candidate[] = [];
  for (const raw of urls) {
    const parsed = parseAtsUrl(raw);
    if (!parsed) continue;
    const key = `${parsed.ats}:${parsed.slug ?? parsed.uid}`;
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push(parsed);
  }

  const verified: FoundBoard[] = [];
  let index = 0;
  async function worker() {
    while (index < candidates.length) {
      const candidate = candidates[index++];
      try {
        if (candidate.ats === "comeet") {
          const slug = "company";
          const token = await comeetToken(slug, candidate.uid!);
          if (!token) continue;
          const data = await getJson(
            `https://www.comeet.co/careers-api/2.0/company/${encodeURIComponent(candidate.uid!)}/positions?token=${encodeURIComponent(token)}`,
          );
          const count = countRoles(candidate.ats, data, opts.titles);
          // A company is kept for having open roles, not for matching today's
          // titles: the filter runs per posting, and a company that hires for
          // this field next month is still the same company.
          if (count.total > 0) {
            verified.push({
              ...candidate,
              name: displayName(candidate.uid!),
              openRoles: count.total,
              matchedRoles: count.matched,
              token,
            });
          }
          continue;
        }
        if (candidate.ats === "workday") {
          const board = parseWorkdaySlug(candidate.slug!);
          if (!board) continue;
          const matcher = opts.titles;
          // One page answers both questions: `total` is the board's role
          // count. A title sample from a larger board is not a count, so the
          // board is kept on its open roles (decision 47).
          const page = await workdayPage(board, 0);
          const total = page.total;
          const titles = page.postings.map((posting) => posting.title ?? "");
          if (total > 0) {
            const found: FoundBoard = {
              ...candidate,
              name: displayName(board.tenant),
              openRoles: total,
            };
            if (matcher && titles.length >= total) {
              found.matchedRoles = titles.filter((title) => title && matcher(title)).length;
            }
            verified.push(found);
          }
          continue;
        }
        const data = await getJson(atsUrl(candidate));
        const count = countRoles(candidate.ats, data, opts.titles);
        if (count.total > 0) {
          verified.push({
            ...candidate,
            name: displayName(candidate.slug!),
            openRoles: count.total,
            matchedRoles: count.matched,
          });
        }
      } catch {
        /* a dead board is not an error worth reporting */
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(8, candidates.length || 1) }, worker));

  const roleCount = (board: FoundBoard) => board.matchedRoles ?? board.openRoles;
  const inBand = verified.filter((board) => inBands(roleCount(board), opts.bands));
  inBand.sort((a, b) => roleCount(b) - roleCount(a));

  const boards = (opts.maxBoards ? inBand.slice(0, opts.maxBoards) : inBand).map((b) => ({
    ...b,
    name: b.name.replace(/\b\w/g, (c) => c.toUpperCase()),
  }));

  if (!verified.length && errors.length === 0 && candidates.length === 0) {
    warn("discovery found no ATS URLs — check the search provider and the queries");
  }

  return {
    boards,
    stats: {
      queries: queries.length,
      urls: urls.length,
      candidates: candidates.length,
      verified: verified.length,
      inBands: inBand.length,
    },
    errors,
  };
}

/** What the run report and the page need from a discovery result. */
export function discoveryDetail(
  result: Pick<DiscoverResult, "boards" | "errors">,
  stored: number,
  added: number,
): {
  found: number;
  stored: number;
  added: number;
  /** Open roles in the chosen field across the accepted boards. */
  matchedRoles: number;
  errors: number;
  failure: SearchFailureKind | null;
} {
  return {
    found: result.boards.length,
    stored,
    added,
    matchedRoles: result.boards.reduce(
      (total, board) => total + (board.matchedRoles ?? board.openRoles),
      0,
    ),
    errors: result.errors.length,
    failure: searchFailureKind(result.errors),
  };
}

/**
 * A provider outage is a failure, even when some boards were found first: the
 * search did not finish, so the page must not report success.
 */
export function discoveryFailure(errors: string[]): string | null {
  if (!errors.length) return null;
  return `discovery stopped after ${errors.length} search error(s): ${errors[0]}`;
}

/** A remembered board, from the database, as a collectable company. */
export function boardToCompany(board: {
  ats: string;
  ident: string;
  token?: string;
  name: string;
}): Company {
  if (board.ats === "comeet") {
    return { name: board.name, source: "comeet", uid: board.ident, token: board.token };
  }
  return { name: board.name, source: board.ats, slug: board.ident };
}

