import { test } from "node:test";
import assert from "node:assert/strict";
import { israelHighTechCompanies } from "../src/engine/company-list.ts";

function jwt(payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `eyJhbGciOiJIUzI1NiJ9.${body}.c2ln`;
}

const response = (body: string, status = 200): Response =>
  new Response(body, { status, headers: { "content-type": "application/json" } });

test("the site's anon key is read from its bundle on every call", async () => {
  const key = jwt({ role: "anon", ref: "example-project" });
  const requests: { url: string; headers: Headers }[] = [];
  const fetchFn = (async (input: string, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, headers: new Headers(init?.headers) });
    if (url === "https://www.israelhightech.com/directory/") {
      return new Response('<script type="module" src="/assets/app.js"></script>', {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    }
    if (url === "https://www.israelhightech.com/assets/app.js") {
      return new Response(`const notAKey="eyJhbGciOiJIUzI1NiJ9.${Buffer.from("{}").toString("base64url")}.x"; const k="${key}";`, {
        status: 200,
        headers: { "content-type": "text/javascript" },
      });
    }
    if (url.startsWith("https://example-project.supabase.co/rest/v1/companies")) {
      return response(
        JSON.stringify([
          { name: "Example Name", domain: "example.com" },
          { name: "Example Name", domain: null },
          { name: "", domain: null },
        ]),
      );
    }
    return response("{}", 404);
  }) as unknown as typeof fetch;

  const list = await israelHighTechCompanies(fetchFn);
  assert.deepEqual(list, [{ name: "Example Name", domain: "example.com" }]);
  assert.equal(requests.length, 3, "page, bundle, then the data");
  const data = requests[2];
  assert.match(data.url, /^https:\/\/example-project\.supabase\.co\//);
  assert.equal(data.headers.get("apikey"), key);
});

test("a bundle without an anon key fails clearly", async () => {
  const fetchFn = (async (input: string) => {
    const url = String(input);
    if (url.endsWith("/directory/")) {
      return new Response('<script type="module" src="/assets/app.js"></script>');
    }
    return new Response('const analytics="G-123";', { status: 200 });
  }) as unknown as typeof fetch;

  await assert.rejects(israelHighTechCompanies(fetchFn), /no Supabase anon key/);
});
