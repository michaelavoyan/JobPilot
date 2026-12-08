import { expect, test, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { SettingsFields } from "../../src/ui/components/SettingsPanel.tsx";
import { describeDiscovery } from "../../src/ui/components/RunControls.tsx";
import App from "../../src/ui/App.tsx";
import { renderWithClient } from "./helpers.tsx";
import { fakeServer } from "./server.ts";

function respond(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

test("a .env file fills the settings and saves them", async () => {
  const posted: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (!url.includes("/api/settings")) throw new Error(`unexpected fetch ${url}`);
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        posted.push(body);
        return respond({
          provider: body.provider ?? null,
          model: body.model ?? null,
          searchProvider: body.searchProvider ?? null,
          hasLlmKey: Boolean(body.llmKey),
          hasSearchKey: Boolean(body.searchKey),
          googleCx: body.googleCx ?? null,
        });
      }
      return respond({
        provider: null,
        model: null,
        searchProvider: null,
        hasLlmKey: false,
        hasSearchKey: false,
        googleCx: null,
      });
    }),
  );

  renderWithClient(<SettingsFields />);
  await screen.findByLabelText("Model");

  const content = "LLM_MODEL=deepseek-chat\nDEEPSEEK_API_KEY=sk-test\nSERPER_API_KEY=serper-test\n";
  const file = new File([content], ".env", { type: "text/plain" });
  Object.defineProperty(file, "text", { value: async () => content });

  const input = screen.getByLabelText("Import .env file") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });

  await waitFor(() => expect(posted.length).toBe(1));
  expect(posted[0]).toMatchObject({
    provider: "deepseek",
    llmKey: "sk-test",
    model: "deepseek-chat",
    searchProvider: "serper",
    searchKey: "serper-test",
  });
  expect(await screen.findByText(/Imported DEEPSEEK_API_KEY, LLM_MODEL, SERPER_API_KEY/)).toBeTruthy();
});

test("a field saves when it loses focus, with no save button", async () => {
  const posted: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (!url.includes("/api/settings")) throw new Error(`unexpected fetch ${url}`);
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        posted.push(body);
        return respond({
          provider: body.provider ?? null,
          model: body.model ?? null,
          searchProvider: body.searchProvider ?? null,
          hasLlmKey: Boolean(body.llmKey),
          hasSearchKey: Boolean(body.searchKey),
          googleCx: body.googleCx ?? null,
        });
      }
      return respond({
        provider: "deepseek",
        model: "existing-model",
        searchProvider: null,
        hasLlmKey: false,
        hasSearchKey: false,
        googleCx: null,
      });
    }),
  );

  renderWithClient(<SettingsFields />);
  const loaded = screen.getByLabelText("Model") as HTMLInputElement;
  await waitFor(() => expect(loaded.value).toBe("existing-model"));
  expect(screen.queryByRole("button", { name: "Save settings" })).toBeNull();

  const model = screen.getByLabelText("Model");
  fireEvent.change(model, { target: { value: "deepseek-chat" } });
  fireEvent.blur(model);
  await waitFor(() => expect(posted.length).toBe(1));
  expect(posted[0]).toMatchObject({ model: "deepseek-chat" });

  const key = screen.getByLabelText("AI key");
  fireEvent.change(key, { target: { value: "sk-test" } });
  fireEvent.blur(key);
  await waitFor(() => expect(posted.length).toBe(2));
  expect(posted[1]).toMatchObject({ llmKey: "sk-test" });
  await waitFor(() => expect((key as HTMLInputElement).value).toBe(""));
});

test("owner mode has no key section at all", async () => {
  fakeServer();
  renderWithClient(<App settingsOn={false} />);
  await screen.findByText("Mobile Team Lead");

  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  expect(screen.queryByText("Model and search")).toBeNull();
  expect(screen.queryByLabelText("Model")).toBeNull();
  expect(screen.queryByLabelText("AI key")).toBeNull();
});

class FakeStream {
  static last: FakeStream | null = null;
  listeners: Record<string, ((event: { data: string }) => void)[]> = {};
  onerror: (() => void) | null = null;
  readonly url: string;
  closed = false;
  constructor(url: string) {
    this.url = url;
    FakeStream.last = this;
  }
  addEventListener(type: string, listener: (event: { data: string }) => void) {
    (this.listeners[type] ??= []).push(listener);
  }
  close() {
    this.closed = true;
  }
}

test("finding companies starts a full sweep and closes the panel", async () => {
  fakeServer({ state: { discovery: { configured: true } } });
  vi.stubGlobal("EventSource", FakeStream);
  FakeStream.last = null;
  renderWithClient(<App />);
  await screen.findByText(/Find jobs/);

  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  fireEvent.click(screen.getByRole("button", { name: "Find more companies" }));

  const stream = FakeStream.last as unknown as FakeStream;
  expect(stream.url).toContain("action=discover-web");
  expect(stream.url).toContain("bands=1-20,21-100");
  expect(screen.queryByRole("heading", { name: "Settings" })).toBeNull();
});

test("a sweep reports companies, not postings", () => {
  expect(
    describeDiscovery({
      code: 0,
      summary: { added: 3, matchedRoles: 40 } as never,
    }),
  ).toBe("3 new companies · 40 roles in your field");
  expect(describeDiscovery({ code: 1, summary: null })).toBe("Discovery failed — see the log.");
});
