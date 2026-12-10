import { expect, test } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import App from "../../src/ui/App.tsx";
import { renderWithClient } from "./helpers.tsx";
import { useRunStore } from "../../src/ui/state/run.ts";
import { fakeServer, jobFixture } from "./server.ts";

test("a card shows the score, the company and the two decisions", async () => {
  fakeServer();
  renderWithClient(<App />);

  expect(await screen.findByText("Mobile Team Lead")).toBeTruthy();
  expect(screen.getByText("84%")).toBeTruthy();
  expect(screen.getByText("Via · Tel Aviv")).toBeTruthy();
  expect(screen.getByText("direct domain match")).toBeTruthy();
  expect(screen.getByText("team size unspecified")).toBeTruthy();
  expect(screen.getByRole("button", { name: /Applied/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Skip/ })).toBeTruthy();
  expect(screen.getByText("1 posting, best fit first")).toBeTruthy();
});

test("a decision updates the match count", async () => {
  fakeServer();
  renderWithClient(<App />);
  expect(await screen.findByText("1 posting, best fit first")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: /Skip/ }));

  expect(
    await screen.findByText("No posting scored above zero — press Find jobs to try again."),
  ).toBeTruthy();
});

test("the apply link opens safely in a new tab", async () => {
  fakeServer();
  renderWithClient(<App />);

  const link = (await screen.findByRole("link", { name: /Apply/ })) as HTMLAnchorElement;
  expect(link.href).toBe("https://example.com/1");
  expect(link.target).toBe("_blank");
  expect(link.rel).toMatch(/noopener/);
});

test("job text is rendered as text, never as markup", async () => {
  fakeServer({ jobs: [{ ...jobFixture, company: "<img src=x onerror=alert(1)>" }] });
  const { container } = renderWithClient(<App />);

  await screen.findByText("Mobile Team Lead");
  expect(container.querySelectorAll("img").length).toBe(0);
  expect(screen.getByText(/<img src=x/)).toBeTruthy();
});

test("a card shows one location and keeps the rest in the tooltip", async () => {
  fakeServer({
    jobs: [
      {
        ...jobFixture,
        locations: ["Tel Aviv-Yafo, Gush Dan, Israel", "Tel Aviv, Israel - HQ"],
      },
    ],
  });
  renderWithClient(<App />);

  const meta = await screen.findByText(/Via · Tel Aviv-Yafo/);
  expect(meta.textContent).not.toMatch(/Israel - HQ/);
  expect(meta.getAttribute("title")).toMatch(/Israel - HQ/);
});

test("nothing collected is named as the cause of no matches", async () => {
  fakeServer({
    jobs: [],
    boards: 0,
    state: { stats: { jobs: 0, active: 0, scored: 0, decisions: 0, rejects: 0 } },
  });
  renderWithClient(<App />);

  expect(await screen.findByText(/Nothing collected yet/)).toBeTruthy();
});

test("a retired directory with postings is not called empty", async () => {
  // Boards can be switched off while their postings stay in the database.
  fakeServer({ jobs: [], boards: 0 });
  renderWithClient(<App />);

  expect(
    await screen.findByText("No posting scored above zero — press Find jobs to try again."),
  ).toBeTruthy();
  expect(screen.queryByText(/Nothing collected yet/)).toBeNull();
});

test("a dead server is reported instead of an empty list", async () => {
  fakeServer({ failJobs: true });
  renderWithClient(<App />);

  expect(await screen.findByText(/Could not reach the server/)).toBeTruthy();
});

test("a skip hides the card, offers undo, and undo brings it back", async () => {
  const server = fakeServer();
  renderWithClient(<App />);
  await screen.findByText("Mobile Team Lead");

  fireEvent.click(screen.getByRole("button", { name: /Skip/ }));

  const toast = await screen.findByRole("status");
  expect(toast.textContent).toMatch(/Skipped · Via — Mobile Team Lead/);
  await waitFor(() => expect(screen.queryByText("Mobile Team Lead")).toBeNull());
  expect(
    server.calls.some(
      (call) => call.url.includes("/api/feedback") && call.body?.includes('"label":"skipped"'),
    ),
  ).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: "Undo" }));

  await waitFor(() => {
    expect(
      server.calls.some((call) => call.url.includes("/api/undo") && call.body?.includes("abc123")),
    ).toBe(true);
  });
  expect(await screen.findByText("Mobile Team Lead")).toBeTruthy();
  expect(screen.queryByRole("status")).toBeNull();
});

test("a decision that cannot be saved puts the card back and says so", async () => {
  fakeServer({ failFeedback: true });
  renderWithClient(<App />);
  await screen.findByText("Mobile Team Lead");

  fireEvent.click(screen.getByRole("button", { name: /Applied/ }));

  const toast = await screen.findByRole("status");
  expect(toast.textContent).toMatch(/Could not save that decision/);
  expect(await screen.findByText("Mobile Team Lead")).toBeTruthy();
});

test("a skip takes an optional note and sends it with the decision", async () => {
  const server = fakeServer();
  renderWithClient(<App />);
  await screen.findByText("Mobile Team Lead");

  fireEvent.click(screen.getByRole("button", { name: /Skip/ }));
  const input = await screen.findByLabelText("Why you skipped this job");
  fireEvent.change(input, { target: { value: "no outsourcing" } });
  fireEvent.click(screen.getByRole("button", { name: "Save note" }));

  await waitFor(() => {
    expect(
      server.calls.some(
        (call) => call.url.includes("/api/feedback") && call.body?.includes("no outsourcing"),
      ),
    ).toBe(true);
  });
});

test("a run marks the previous cards as stale instead of emptying the list", async () => {
  fakeServer();
  useRunStore.setState({ status: "running", label: "Collecting postings…" });
  try {
    const { container } = renderWithClient(<App settingsOn version="0.0.0" />);
    await screen.findByText("84%");
    const section = container.querySelector(".results") as HTMLElement;
    expect(section.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByText("updating")).toBeTruthy();
    expect(screen.getByText("84%")).toBeTruthy();
  } finally {
    useRunStore.setState({ status: "idle", label: "" });
  }
});

test("the fit input narrows the list and the address", async () => {
  const server = fakeServer();
  renderWithClient(<App />);
  await screen.findByText("1 posting, best fit first");

  const input = screen.getByLabelText("min fit");
  // Empty means every score.
  expect((input as HTMLInputElement).value).toBe("");
  fireEvent.change(input, { target: { value: "70" } });

  await waitFor(() => {
    expect(
      server.calls.some((call) => call.url.includes("/api/jobs") && call.url.includes("min=70")),
    ).toBe(true);
  });
  expect(await screen.findByText(/at 70% or above/)).toBeTruthy();
});

test("search asks the server for the whole directory", async () => {
  const server = fakeServer();
  renderWithClient(<App />);
  await screen.findByText("1 posting, best fit first");

  fireEvent.change(screen.getByLabelText("Search jobs"), { target: { value: "mobile" } });

  await waitFor(
    () => {
      expect(
        server.calls.some((call) => call.url.includes("/api/jobs") && call.url.includes("q=mobile")),
      ).toBe(true);
    },
    { timeout: 2_000 },
  );
  expect(await screen.findByText(/for “mobile”/)).toBeTruthy();
  const marks = screen.getAllByText("Mobile");
  expect(marks.some((node) => node.tagName === "MARK")).toBe(true);
});

test("remote only and sort are sent to the server", async () => {
  const server = fakeServer();
  renderWithClient(<App />);
  await screen.findByText("1 posting, best fit first");

  fireEvent.click(screen.getByRole("button", { name: "Remote only" }));
  await waitFor(() => {
    expect(
      server.calls.some((call) => call.url.includes("/api/jobs") && call.url.includes("remote=1")),
    ).toBe(true);
  });

  fireEvent.click(screen.getByRole("button", { name: "Best fit" }));
  await waitFor(() => {
    expect(
      server.calls.some((call) => call.url.includes("/api/jobs") && call.url.includes("sort=newest")),
    ).toBe(true);
  });
  expect(screen.getByRole("button", { name: "Newest" }).getAttribute("aria-pressed")).toBe("true");
});
