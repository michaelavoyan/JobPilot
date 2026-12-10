/**
 * The only server in the local-first design: a key proxy for owner mode.
 *
 * With IS_SETTINGS_ON=false the page drops the key fields and sends model/search
 * requests here. The owner keys live in Worker secrets, never in dist/web.
 * The endpoint is public; put Cloudflare Access or a rate limit in front of it
 * if the site is not private.
 */
interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  ASSETS: Fetcher;
  OWNER_LLM_PROVIDER?: string;
  OWNER_LLM_MODEL?: string;
  OWNER_LLM_KEY?: string;
  OWNER_SEARCH_PROVIDER?: string;
  OWNER_SEARCH_KEY?: string;
  OWNER_SEARCH_CX?: string;
  /** "true" exposes the funnel, reject reasons and the plan's internals. */
  DEBUG_UI?: string;
  /** Comma-separated addresses allowed to see them. Without it, nobody does. */
  DEBUG_IPS?: string;
}

/** An address as a number, or null when it is not one. */
function ipBits(value: string): { family: 4 | 6; bits: bigint } | null {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(value);
  if (v4) {
    const octets = v4.slice(1).map(Number);
    if (octets.some((octet) => octet > 255)) return null;
    return { family: 4, bits: octets.reduce((n, octet) => (n << 8n) | BigInt(octet), 0n) };
  }

  const halves = value.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if (halves.length === 2 && missing < 0) return null;
  const groups = halves.length === 2 ? [...left, ...Array(missing).fill("0"), ...right] : left;
  if (groups.length !== 8) return null;

  let bits = 0n;
  for (const group of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null;
    bits = (bits << 16n) | BigInt(parseInt(group, 16));
  }
  return { family: 6, bits };
}

/**
 * An entry is an address or a prefix. IPv6 privacy addresses rotate within the
 * household prefix, so the owner lists the /64 rather than today's host.
 */
export function ipAllowed(ip: string, entry: string): boolean {
  const [base, prefix] = entry.split("/");
  const caller = ipBits(ip);
  const range = ipBits(base);
  if (!caller || !range || caller.family !== range.family) return false;

  const width = caller.family === 4 ? 32 : 128;
  const size = prefix === undefined ? width : Number(prefix);
  if (!Number.isInteger(size) || size < 0 || size > width) return false;

  const shift = BigInt(width - size);
  return caller.bits >> shift === range.bits >> shift;
}

/** The owner's addresses; Cloudflare sets CF-Connecting-IP, a client cannot. */
function isDebugClient(request: Request, env: Env): boolean {
  if (env.DEBUG_UI !== "true") return false;
  const ip = request.headers.get("CF-Connecting-IP")?.trim();
  if (!ip) return false;
  return (env.DEBUG_IPS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .some((entry) => ipAllowed(ip, entry));
}

interface ChatBody {
  system?: unknown;
  user?: unknown;
  maxTokens?: unknown;
}

interface SearchBody {
  query?: unknown;
}

/** A routing hint OpenCode expects; only safe values are forwarded. */
const SESSION = /^[A-Za-z0-9._:-]{8,128}$/;

const OPENAI_BASES: Record<string, string> = {
  openai: "https://api.openai.com/v1",
  deepseek: "https://api.deepseek.com",
  opencode: "https://opencode.ai/inference/go/v1",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function missing(name: string): Response {
  return json({ error: `owner mode is not configured: ${name} is missing` }, 503);
}

async function llm(request: Request, env: Env): Promise<Response> {
  const provider = env.OWNER_LLM_PROVIDER;
  const model = env.OWNER_LLM_MODEL;
  const key = env.OWNER_LLM_KEY;
  if (!provider) return missing("OWNER_LLM_PROVIDER");
  if (!model) return missing("OWNER_LLM_MODEL");
  if (!key) return missing("OWNER_LLM_KEY");

  let body: ChatBody;
  try {
    body = (await request.json()) as ChatBody;
  } catch {
    return json({ error: "body must be JSON" }, 400);
  }
  const system = String(body.system ?? "");
  const user = String(body.user ?? "");
  const maxTokens = Math.min(32_000, Math.max(1, Number(body.maxTokens) || 4096));
  if (!user) return json({ error: "user is required" }, 400);

  try {
    if (provider === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          temperature: 0,
          system,
          messages: [{ role: "user", content: user }],
        }),
        signal: AbortSignal.timeout(120_000),
      });
      if (!res.ok) {
        return json({ error: `anthropic HTTP ${res.status}: ${(await res.text()).slice(0, 300)}` }, 502);
      }
      const data = (await res.json()) as {
        content?: { type: string; text?: string }[];
        stop_reason?: string;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      return json({
        text: (data.content ?? [])
          .filter((part) => part.type === "text")
          .map((part) => part.text ?? "")
          .join(""),
        model,
        tokensIn: data.usage?.input_tokens ?? 0,
        tokensOut: data.usage?.output_tokens ?? 0,
        finishReason: data.stop_reason,
      });
    }

    const base = OPENAI_BASES[provider];
    if (!base) return json({ error: `unknown owner provider "${provider}"` }, 503);
    const headers: Record<string, string> = {
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
    };
    if (provider === "opencode") {
      headers["user-agent"] = "jobpilot/0.1";
      // OpenCode Go routes on this header and rejects a request without it.
      // The page sends one per load; a request from anywhere else gets its own.
      const session = request.headers.get("x-opencode-session") ?? "";
      headers["x-opencode-session"] = SESSION.test(session) ? session : crypto.randomUUID();
    }

    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) {
      return json({ error: `${provider} HTTP ${res.status}: ${(await res.text()).slice(0, 300)}` }, 502);
    }
    const data = (await res.json()) as {
      model?: string;
      choices?: { message?: { content?: string }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    return json({
      text: data.choices?.[0]?.message?.content ?? "",
      model: data.model ?? model,
      tokensIn: data.usage?.prompt_tokens ?? 0,
      tokensOut: data.usage?.completion_tokens ?? 0,
      finishReason: data.choices?.[0]?.finish_reason,
    });
  } catch (error) {
    return json({ error: (error as Error).message }, 502);
  }
}

async function search(request: Request, env: Env): Promise<Response> {
  const provider = env.OWNER_SEARCH_PROVIDER;
  const key = env.OWNER_SEARCH_KEY;
  if (!provider) return missing("OWNER_SEARCH_PROVIDER");
  if (!key) return missing("OWNER_SEARCH_KEY");

  let body: SearchBody;
  try {
    body = (await request.json()) as SearchBody;
  } catch {
    return json({ error: "body must be JSON" }, 400);
  }
  const query = String(body.query ?? "").trim();
  if (!query) return json({ error: "query is required" }, 400);

  try {
    if (provider === "serper") {
      const res = await fetch("https://google.serper.dev/search", {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": key },
        body: JSON.stringify({ q: query, num: 20 }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) {
        return json({ error: `serper HTTP ${res.status}: ${(await res.text()).slice(0, 300)}` }, 502);
      }
      const data = (await res.json()) as { organic?: { link?: string }[] };
      return json({ urls: (data.organic ?? []).map((item) => item.link ?? "").filter(Boolean) });
    }

    if (provider === "google") {
      if (!env.OWNER_SEARCH_CX) return missing("OWNER_SEARCH_CX");
      const url = new URL("https://www.googleapis.com/customsearch/v1");
      url.searchParams.set("key", key);
      url.searchParams.set("cx", env.OWNER_SEARCH_CX);
      url.searchParams.set("q", query);
      const res = await fetch(url.toString(), { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) {
        return json({ error: `google HTTP ${res.status}: ${(await res.text()).slice(0, 300)}` }, 502);
      }
      const data = (await res.json()) as { items?: { link?: string }[] };
      return json({ urls: (data.items ?? []).map((item) => item.link ?? "").filter(Boolean) });
    }

    return json({ error: `unknown owner search provider "${provider}"` }, 503);
  } catch (error) {
    return json({ error: (error as Error).message }, 502);
  }
}

const ATS_HOSTS = new Set([
  "jobs.workable.com",
  "apply.workable.com",
  "boards-api.greenhouse.io",
  "api.lever.co",
  "api.ashbyhq.com",
  "api.smartrecruiters.com",
]);

function atsAllowed(hostname: string): boolean {
  return (
    ATS_HOSTS.has(hostname) ||
    hostname.endsWith(".careers.hibob.com") ||
    hostname.endsWith(".myworkdayjobs.com")
  );
}

/** A narrow proxy for ATS hosts that send no CORS headers or need a header. */
async function ats(request: Request): Promise<Response> {
  const target = new URL(request.url).searchParams.get("url") ?? "";
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return json({ error: "url is required" }, 400);
  }
  if (url.protocol !== "https:" || !atsAllowed(url.hostname)) {
    return json({ error: "host is not allowed" }, 400);
  }

  const post = request.method === "POST";
  const headers: Record<string, string> = {
    accept: "application/json",
    "user-agent": "jobpilot/0.1",
  };
  if (post) headers["content-type"] = "application/json";
  if (url.hostname.endsWith(".careers.hibob.com")) {
    headers.companyidentifier = url.hostname.split(".")[0];
  }

  try {
    const res = await fetch(url.toString(), {
      method: post ? "POST" : "GET",
      headers,
      body: post ? await request.text() : undefined,
      signal: AbortSignal.timeout(30_000),
    });
    return new Response(await res.text(), {
      status: res.status,
      headers: {
        "content-type": res.headers.get("content-type") ?? "application/json",
      },
    });
  } catch (error) {
    return json({ error: (error as Error).message }, 502);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/llm" || url.pathname === "/api/search") {
      if (request.method !== "POST") return json({ error: "method not allowed" }, 405);
      return url.pathname === "/api/llm" ? llm(request, env) : search(request, env);
    }
    if (url.pathname === "/debug") {
      return json({ debug: isDebugClient(request, env) });
    }
    if (url.pathname === "/api/ats") {
      if (request.method !== "GET" && request.method !== "POST") {
        return json({ error: "method not allowed" }, 405);
      }
      return ats(request);
    }
    return env.ASSETS.fetch(request);
  },
};
