import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { ipAllowed, type Env } from "../src/worker/index.ts";

function env(overrides: Partial<Env> = {}): Env {
  return {
    ASSETS: { fetch: async () => new Response("asset") },
    ...overrides,
  };
}

const realFetch = globalThis.fetch;
function stubFetch(handler: (url: string, init?: RequestInit) => Response): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
    handler(String(input), init)) as typeof fetch;
}

test("the LLM proxy forwards to the owner provider and returns the text", async () => {
  let called = "";
  let authorization = "";
  stubFetch((url, init) => {
    called = url;
    authorization = new Headers(init?.headers).get("authorization") ?? "";
    return new Response(
      JSON.stringify({
        model: "owner-model",
        choices: [{ message: { content: "hello" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 2, completion_tokens: 3 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });

  try {
    const response = await worker.fetch(
      new Request("https://jobpilot.example/api/llm", {
        method: "POST",
        body: JSON.stringify({ system: "s", user: "u", maxTokens: 100 }),
      }),
      env({
        OWNER_LLM_PROVIDER: "deepseek",
        OWNER_LLM_MODEL: "owner-model",
        OWNER_LLM_KEY: "secret-key",
      }),
    );
    assert.equal(response.status, 200);
    assert.equal(called, "https://api.deepseek.com/chat/completions");
    assert.equal(authorization, "Bearer secret-key");
    const body = (await response.json()) as { text: string; tokensIn: number };
    assert.equal(body.text, "hello");
    assert.equal(body.tokensIn, 2);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("OpenCode requests carry a stable session header", async () => {
  const seen: (string | null)[] = [];
  stubFetch((_url, init) => {
    seen.push(new Headers(init?.headers).get("x-opencode-session"));
    return new Response(
      JSON.stringify({ choices: [{ message: { content: "ok" } }], usage: {} }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });

  try {
    const owner = env({
      OWNER_LLM_PROVIDER: "opencode",
      OWNER_LLM_MODEL: "opencode-model",
      OWNER_LLM_KEY: "secret-key",
    });
    await worker.fetch(
      new Request("https://jobpilot.example/api/llm", {
        method: "POST",
        body: JSON.stringify({ user: "u" }),
      }),
      owner,
    );
    assert.match(String(seen[0]), /^[0-9a-f-]{8,}$/, "a request without a session gets one");

    await worker.fetch(
      new Request("https://jobpilot.example/api/llm", {
        method: "POST",
        headers: { "x-opencode-session": "run-12345678" },
        body: JSON.stringify({ user: "u" }),
      }),
      owner,
    );
    assert.equal(seen[1], "run-12345678", "the page's session is preserved for caching");

    await worker.fetch(
      new Request("https://jobpilot.example/api/llm", {
        method: "POST",
        headers: { "x-opencode-session": "bad header" },
        body: JSON.stringify({ user: "u" }),
      }),
      owner,
    );
    assert.match(String(seen[2]), /^[0-9a-f-]{8,}$/, "an invalid session is replaced, not forwarded");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("the search proxy returns Serper links", async () => {
  stubFetch(() =>
    new Response(JSON.stringify({ organic: [{ link: "https://jobs.lever.co/acme" }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );

  try {
    const response = await worker.fetch(
      new Request("https://jobpilot.example/api/search", {
        method: "POST",
        body: JSON.stringify({ query: "lever tel aviv" }),
      }),
      env({ OWNER_SEARCH_PROVIDER: "serper", OWNER_SEARCH_KEY: "search-key" }),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { urls: ["https://jobs.lever.co/acme"] });
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("owner mode without keys fails clearly", async () => {
  const response = await worker.fetch(
    new Request("https://jobpilot.example/api/llm", {
      method: "POST",
      body: JSON.stringify({ user: "u" }),
    }),
    env(),
  );
  assert.equal(response.status, 503);
  assert.match((await response.json() as { error: string }).error, /OWNER_LLM_PROVIDER/);
});

test("other routes go to the static assets", async () => {
  const response = await worker.fetch(
    new Request("https://jobpilot.example/"),
    env({
      ASSETS: { fetch: async () => new Response("the page", { status: 200 }) },
    }),
  );
  assert.equal(await response.text(), "the page");
});

test("the proxy refuses a GET", async () => {
  const response = await worker.fetch(
    new Request("https://jobpilot.example/api/llm"),
    env(),
  );
  assert.equal(response.status, 405);
});

test("the ATS proxy forwards only allowlisted hosts", async () => {
  let seen = "";
  let header = "";
  stubFetch((url, init) => {
    seen = url;
    header = new Headers(init?.headers).get("companyidentifier") ?? "";
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });

  try {
    const target = "https://example-name.careers.hibob.com/api/job-ad";
    const response = await worker.fetch(
      new Request(`https://jobpilot.example/api/ats?url=${encodeURIComponent(target)}`),
      env({}),
    );
    assert.equal(response.status, 200);
    assert.equal(seen, target);
    assert.equal(header, "example-name", "the tenant header comes from the host");

    const rejected = await worker.fetch(
      new Request(
        `https://jobpilot.example/api/ats?url=${encodeURIComponent("https://example.com/x")}`,
      ),
      env({}),
    );
    assert.equal(rejected.status, 400);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("the ATS proxy forwards a Workday POST and its body", async () => {
  let seen = "";
  let method = "";
  let body = "";
  stubFetch((url, init) => {
    seen = url;
    method = init?.method ?? "GET";
    body = String(init?.body ?? "");
    return new Response(JSON.stringify({ total: 0, jobPostings: [] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });

  try {
    const target =
      "https://example.wd5.myworkdayjobs.com/wday/cxs/example/ExampleCareers/jobs";
    const response = await worker.fetch(
      new Request(`https://jobpilot.example/api/ats?url=${encodeURIComponent(target)}`, {
        method: "POST",
        body: JSON.stringify({ limit: 20, offset: 0 }),
      }),
      env({}),
    );
    assert.equal(response.status, 200);
    assert.equal(seen, target);
    assert.equal(method, "POST");
    assert.equal(body, JSON.stringify({ limit: 20, offset: 0 }));
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("diagnostics are for the owner's address only", async () => {
  const fetchDebug = (headers: Record<string, string>, envExtra: Partial<Env>) =>
    worker.fetch(
      new Request("https://jobpilot.example/debug", { headers }),
      env(envExtra),
    );

  const allowed = { DEBUG_UI: "true", DEBUG_IPS: "203.0.113.7, 198.51.100.2" };
  const own = await (await fetchDebug({ "CF-Connecting-IP": "203.0.113.7" }, allowed)).json();
  assert.deepEqual(own, { debug: true });

  const other = await (await fetchDebug({ "CF-Connecting-IP": "192.0.2.1" }, allowed)).json();
  assert.deepEqual(other, { debug: false }, "another address sees production");

  const noList = await (await fetchDebug({ "CF-Connecting-IP": "203.0.113.7" }, { DEBUG_UI: "true" })).json();
  assert.deepEqual(noList, { debug: false }, "an empty list admits nobody");

  const off = await (await fetchDebug({ "CF-Connecting-IP": "203.0.113.7" }, { DEBUG_UI: "false", DEBUG_IPS: "203.0.113.7" })).json();
  assert.deepEqual(off, { debug: false });

  const spoofed = await (await fetchDebug({ "X-Forwarded-For": "203.0.113.7" }, allowed)).json();
  assert.deepEqual(spoofed, { debug: false }, "only Cloudflare's header counts");
});

test("an IPv6 prefix admits the household and nothing else", () => {
  const prefix = "2a0d:6fc0:315:e800::/64";
  assert.equal(ipAllowed("2a0d:6fc0:315:e800:1962:3729:b8d8:f1b4", prefix), true);
  assert.equal(ipAllowed("2a0d:6fc0:315:e800:aaaa:bbbb:cccc:dddd", prefix), true, "rotated host");
  assert.equal(ipAllowed("2a0d:6fc0:315:e801:1962:3729:b8d8:f1b4", prefix), false);
  assert.equal(ipAllowed("203.0.113.7", prefix), false, "another family");
});

test("an entry without a prefix is one exact address", () => {
  assert.equal(ipAllowed("203.0.113.7", "203.0.113.7"), true);
  assert.equal(ipAllowed("203.0.113.8", "203.0.113.7"), false);
  assert.equal(ipAllowed("203.0.113.7", "203.0.113.0/24"), true);
  assert.equal(ipAllowed("203.0.114.7", "203.0.113.0/24"), false);
});

test("a malformed entry admits nobody", () => {
  for (const entry of ["nonsense", "999.1.1.1", "2a0d::/129", "2a0d::1/abc"]) {
    assert.equal(ipAllowed("2a0d:6fc0:315:e800:1962:3729:b8d8:f1b4", entry), false, entry);
  }
});

test("the debug route honours a prefix", async () => {
  const response = await worker.fetch(
    new Request("https://jobpilot.example/debug", {
      headers: { "CF-Connecting-IP": "2a0d:6fc0:315:e800:aaaa:bbbb:cccc:dddd" },
    }),
    env({ DEBUG_UI: "true", DEBUG_IPS: "2a0d:6fc0:315:e800::/64" }),
  );
  assert.deepEqual(await response.json(), { debug: true });
});
