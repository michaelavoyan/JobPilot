import { expect, test, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import App from "../../src/ui/App.tsx";
import { renderWithClient } from "./helpers.tsx";
import { fakeServer } from "./server.ts";

class FakeEventSource {
  static last: FakeEventSource | null = null;
  listeners: Record<string, ((event: { data: string }) => void)[]> = {};
  onerror: (() => void) | null = null;
  readonly url: string;
  closed = false;

  constructor(url: string) {
    this.url = url;
    FakeEventSource.last = this;
  }

  addEventListener(type: string, listener: (event: { data: string }) => void) {
    (this.listeners[type] ??= []).push(listener);
  }

  stopped = false;

  close() {
    this.closed = true;
  }

  stop() {
    this.stopped = true;
  }

  emit(type: string, payload: unknown) {
    for (const listener of this.listeners[type] ?? []) {
      listener({ data: JSON.stringify(payload) });
    }
  }

  fail() {
    this.onerror?.();
  }
}

function installStreams() {
  FakeEventSource.last = null;
  vi.stubGlobal("EventSource", FakeEventSource);
}

test("with no profile the search button is disabled and the page says why", async () => {
  fakeServer({ state: { profile: null, profileError: "no profile yet" } });
  renderWithClient(<App />);

  const button = (await screen.findByRole("button", { name: "Find jobs" })) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(await screen.findByText(/add your cv/i)).toBeTruthy();
});

test("a search streams, shows the last line, and refreshes the matches", async () => {
  const server = fakeServer();
  installStreams();
  renderWithClient(<App />);
  await screen.findByText("Mobile Team Lead");

  const before = server.calls.filter((call) => call.url.includes("/api/jobs")).length;
  fireEvent.click(screen.getByRole("button", { name: "Find jobs" }));
  expect(screen.getByText("AI is working")).toBeTruthy();

  const source = FakeEventSource.last!;
  expect(source.url).toContain("action=run");

  const searching = (await screen.findByRole("button", { name: /Searching/ })) as HTMLButtonElement;
  expect(searching.disabled).toBe(true);

  source.emit("log", { text: "collecting boards\nscoring 4 postings\n" });
  expect(await screen.findByText("scoring 4 postings")).toBeTruthy();

  source.emit("done", {
    code: 0,
    summary: { collected: 10, evaluated: 10, eligible: 2, scored: 2 },
  });

  expect(
    await screen.findByText("10 collected · 10 checked · 2 passed the filters · 2 scored"),
  ).toBeTruthy();
  await waitFor(() =>
    expect(server.calls.filter((call) => call.url.includes("/api/jobs")).length).toBeGreaterThan(
      before,
    ),
  );
  expect((screen.getByRole("button", { name: "Find jobs" }) as HTMLButtonElement).disabled).toBe(
    false,
  );
});

test("a run that ends with an error says so instead of showing success", async () => {
  fakeServer();
  installStreams();
  const { container } = renderWithClient(<App />);
  await screen.findByText("Mobile Team Lead");

  fireEvent.click(screen.getByRole("button", { name: "Find jobs" }));
  FakeEventSource.last!.emit("done", { code: 1, summary: null });

  const status = await screen.findByText("The run failed — try again.");
  expect(status.className).toMatch(/bad/);
  expect(container.querySelector("#searchStatus")).toBe(status);
});

test("a lost connection is reported and the button comes back", async () => {
  fakeServer();
  installStreams();
  renderWithClient(<App />);
  await screen.findByText("Mobile Team Lead");

  fireEvent.click(screen.getByRole("button", { name: "Find jobs" }));
  FakeEventSource.last!.fail();

  expect(await screen.findByText("Connection lost — try again.")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Find jobs" }) as HTMLButtonElement).disabled).toBe(
    false,
  );
});

test("the page says why postings were dropped", async () => {
  fakeServer({
    state: {
      rejects: [
        { reason: "title_not_in_track", n: 4100 },
        { reason: "remote_outside:kyiv", n: 20 },
      ],
    },
  });
  renderWithClient(<App />);

  expect(await screen.findByText(/4120 posting\(s\) dropped/)).toBeTruthy();
  expect(screen.getByText("Title not in a track")).toBeTruthy();
  expect(screen.getByText(/Remote, tied to another country: kyiv/)).toBeTruthy();
});

test("Stop asks the engine to stop and waits for it to confirm", async () => {
  fakeServer();
  installStreams();
  renderWithClient(<App />);
  await screen.findByText("Mobile Team Lead");

  fireEvent.click(screen.getByRole("button", { name: "Find jobs" }));
  const source = FakeEventSource.last!;
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));

  // The stream stays open until the run actually ends, so a second run cannot
  // start against a worker that is still winding down.
  expect(source.stopped).toBe(true);
  expect(source.closed).toBe(false);
  expect(await screen.findByText("Stopping…")).toBeTruthy();
  expect(
    (screen.getByRole("button", { name: /Searching/ }) as HTMLButtonElement).disabled,
  ).toBe(true);

  source.emit("done", { code: 1, summary: null, error: "cancelled" });
  expect(await screen.findByText("Stopped — results may be partial.")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Find jobs" }) as HTMLButtonElement).disabled).toBe(
    false,
  );
});

test("a failed run names its reason instead of pointing at a log", async () => {
  fakeServer();
  installStreams();
  renderWithClient(<App />);
  await screen.findByText("Mobile Team Lead");

  fireEvent.click(screen.getByRole("button", { name: "Find jobs" }));
  FakeEventSource.last!.emit("done", {
    code: 1,
    summary: null,
    error: "no model key configured",
  });

  const status = await screen.findByText("The run failed: no model key configured");
  expect(status.className).toMatch(/bad/);
});
