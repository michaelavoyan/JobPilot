/**
 * A public company list, used as discovery input.
 *
 * The directory at https://www.israelhightech.com/directory/ is a public,
 * crawlable index of Israeli tech companies. Its page is a single-page app, so
 * the names come from the same public endpoint its own frontend calls. Nothing
 * is scraped from a job board and no employer data is stored in the repository:
 * names are fetched at runtime and only board hits reach the database.
 *
 * The Supabase anon key is read from the site's own JavaScript at the start of
 * every run. No third-party key lives in this repository, and a rotation at the
 * site cannot leave a stale copy here; if the key cannot be found, the list is
 * skipped and the run continues without it.
 */
export const ISRAEL_HIGH_TECH_DIRECTORY = "https://www.israelhightech.com/directory/";

const AGENT = "JobPilot/0.1 (+https://github.com/michaelavoyan/JobPilot)";
const JWT = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;

export interface ListedCompany {
  name: string;
  domain?: string;
}

function decodePayload(jwt: string): { ref?: string; role?: string } {
  const part = jwt.split(".")[1] ?? "";
  const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "===".slice((base64.length + 3) % 4);
  try {
    return JSON.parse(atob(padded)) as { ref?: string; role?: string };
  } catch {
    return {};
  }
}

async function text(fetchFn: typeof fetch, url: string): Promise<string> {
  const res = await fetchFn(url, {
    headers: { "user-agent": AGENT, accept: "*/*" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

/**
 * The key the site ships to every browser: read the page, find its bundle, and
 * take the Supabase anon token whose payload names this project. Anything else
 * in the bundle (analytics ids, unrelated JWTs) is ignored.
 */
async function anonKey(fetchFn: typeof fetch): Promise<{ key: string; ref: string }> {
  const html = await text(fetchFn, ISRAEL_HIGH_TECH_DIRECTORY);
  const src = html.match(/<script[^>]+src="([^"]+\.js)"/i)?.[1];
  if (!src) throw new Error("no script bundle on the directory page");
  const bundleUrl = new URL(src, ISRAEL_HIGH_TECH_DIRECTORY).toString();
  const bundle = await text(fetchFn, bundleUrl);

  for (const candidate of bundle.match(JWT) ?? []) {
    const payload = decodePayload(candidate);
    if (payload.role === "anon" && payload.ref) {
      return { key: candidate, ref: payload.ref };
    }
  }
  throw new Error("no Supabase anon key in the site bundle");
}

/** Every active company in the directory, in pages of 1000. */
export async function israelHighTechCompanies(
  fetchFn: typeof fetch = fetch,
): Promise<ListedCompany[]> {
  const { key, ref } = await anonKey(fetchFn);
  const base = `https://${ref}.supabase.co/rest/v1/companies?select=name,domain&status=eq.active&order=name.asc`;
  const rows: { name?: unknown; domain?: unknown }[] = [];

  for (let page = 0; page < 10; page++) {
    const res = await fetchFn(`${base}&limit=1000&offset=${page * 1000}`, {
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`company directory HTTP ${res.status}`);
    const chunk = await res.json();
    if (!Array.isArray(chunk)) throw new Error("company directory returned no list");
    rows.push(...(chunk as { name?: unknown; domain?: unknown }[]));
    if (chunk.length < 1000) break;
  }

  const seen = new Set<string>();
  const companies: ListedCompany[] = [];
  for (const row of rows) {
    const name = typeof row.name === "string" ? row.name.trim() : "";
    const key = name.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    companies.push({
      name,
      domain: typeof row.domain === "string" && row.domain ? row.domain : undefined,
    });
  }
  return companies;
}
