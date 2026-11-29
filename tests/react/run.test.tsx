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

  close() {
    this.closed = true;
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

  const status = await screen.findByText("Finished with errors — see runs/ for the log.");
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

test("bulk discovery is only offered when a search provider exists", async () => {
  fakeServer();
  const { unmount } = renderWithClient(<App />);
  await screen.findByText("Mobile Team Lead");
  expect(screen.queryByRole("button", { name: "Find more companies" })).toBeNull();
  unmount();

  fakeServer({ state: { discovery: { configured: true } } });
  renderWithClient(<App />);
  expect(
    await screen.findByRole("button", { name: "Find more companies" }),
  ).toBeTruthy();
});

test("discovery streams the bands, shows progress and refreshes the directory", async () => {
  const server = fakeServer({ state: { discovery: { configured: true } } });
  installStreams();
  renderWithClient(<App />);
  await screen.findByText("Mobile Team Lead");

  const stateCalls = () =>
    server.calls.filter((call) => call.url.includes("/api/state")).length;
  const before = stateCalls();

  fireEvent.click(screen.getByRole("button", { name: "Find more companies" }));

  const source = FakeEventSource.last!;
  expect(source.url).toContain("action=discover-web");
  expect(source.url).toContain("bands=1-20,21-100,101-500");
  expect(await screen.findByText("Looking for companies…")).toBeTruthy();
  expect(
    (screen.getByRole("button", { name: "Find more companies" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  expect((screen.getByRole("button", { name: /Searching…|Find jobs/ }) as HTMLButtonElement).disabled).toBe(
    true,
  );

  source.emit("log", { text: "searching 6 cities\n2 boards in bands\n" });
  expect(await screen.findByText("2 boards in bands")).toBeTruthy();

  source.emit("done", {
    code: 0,
    summary: { found: 2, stored: 2, added: 2, errors: 0 },
  });

  expect(await screen.findByText("2 companies added.")).toBeTruthy();
  await waitFor(() => expect(stateCalls()).toBeGreaterThan(before));
  expect(
    (screen.getByRole("button", { name: "Find more companies" }) as HTMLButtonElement).disabled,
  ).toBe(false);
});

test("discovery that finds nothing says so instead of claiming success", async () => {
  fakeServer({ state: { discovery: { configured: true } } });
  installStreams();
  renderWithClient(<App />);
  await screen.findByText("Mobile Team Lead");

  fireEvent.click(screen.getByRole("button", { name: "Find more companies" }));
  FakeEventSource.last!.emit("done", {
    code: 0,
    summary: { found: 0, stored: 0, added: 0, errors: 0 },
  });

  const status = await screen.findByText("No new companies found.");
  expect(status.className).not.toMatch(/bad/);
});

test("discovery that only re-finds known companies does not claim an update", async () => {
  fakeServer({ state: { discovery: { configured: true } } });
  installStreams();
  renderWithClient(<App />);
  await screen.findByText("Mobile Team Lead");

  fireEvent.click(screen.getByRole("button", { name: "Find more companies" }));
  FakeEventSource.last!.emit("done", {
    code: 0,
    summary: { found: 2, stored: 2, added: 0, errors: 0 },
  });

  expect(
    await screen.findByText("2 companies found, already in your directory."),
  ).toBeTruthy();
  expect(screen.queryByText("Companies updated.")).toBeNull();
});

test("one added company is singular", async () => {
  fakeServer({ state: { discovery: { configured: true } } });
  installStreams();
  renderWithClient(<App />);
  await screen.findByText("Mobile Team Lead");

  fireEvent.click(screen.getByRole("button", { name: "Find more companies" }));
  FakeEventSource.last!.emit("done", {
    code: 0,
    summary: { found: 1, stored: 1, added: 1, errors: 0 },
  });

  expect(await screen.findByText("1 company added.")).toBeTruthy();
});

test("a discovery run without counts still says the directory was updated", async () => {
  fakeServer({ state: { discovery: { configured: true } } });
  installStreams();
  renderWithClient(<App />);
  await screen.findByText("Mobile Team Lead");

  fireEvent.click(screen.getByRole("button", { name: "Find more companies" }));
  FakeEventSource.last!.emit("done", { code: 0, summary: null });

  expect(await screen.findByText("Companies updated.")).toBeTruthy();
});

test("a discovery run that could not search is reported as a failure", async () => {
  fakeServer({ state: { discovery: { configured: true } } });
  installStreams();
  renderWithClient(<App />);
  await screen.findByText("Mobile Team Lead");

  fireEvent.click(screen.getByRole("button", { name: "Find more companies" }));
  FakeEventSource.last!.emit("done", {
    code: 1,
    summary: { found: 0, stored: 0, added: 0, errors: 1 },
  });

  const status = await screen.findByText("Discovery stopped — check the search key in .env.");
  expect(status.className).toMatch(/bad/);
  expect(
    (screen.getByRole("button", { name: "Find more companies" }) as HTMLButtonElement).disabled,
  ).toBe(false);
});

test("a lost connection during discovery puts both buttons back", async () => {
  fakeServer({ state: { discovery: { configured: true } } });
  installStreams();
  renderWithClient(<App />);
  await screen.findByText("Mobile Team Lead");

  fireEvent.click(screen.getByRole("button", { name: "Find more companies" }));
  FakeEventSource.last!.fail();

  expect(await screen.findByText("Connection lost — try again.")).toBeTruthy();
  expect(
    (screen.getByRole("button", { name: "Find more companies" }) as HTMLButtonElement).disabled,
  ).toBe(false);
  expect((screen.getByRole("button", { name: "Find jobs" }) as HTMLButtonElement).disabled).toBe(
    false,
  );
});
