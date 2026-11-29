import { expect, test, vi } from "vitest";
import { ApiError, api } from "../../src/ui/api/client.ts";
import { stateFixture } from "./helpers.tsx";

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("a successful read is parsed", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => respond(stateFixture)));
  const state = await api.getState();
  expect(state.profile?.cvFile).toBe("jane-doe.pdf");
});

test("a failed request carries the server's message", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => respond({ error: "no posting for id" }, 404)));
  await expect(api.getState()).rejects.toMatchObject({
    name: "ApiError",
    status: 404,
    message: "no posting for id",
  } satisfies Partial<ApiError>);
});

test("a non-JSON failure still says something useful", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("gateway down", { status: 502 })),
  );
  await expect(api.getState()).rejects.toThrow("gateway down");
});
