import { expect, test, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { Decision } from "../../src/shared/api.ts";
import App from "../../src/ui/App.tsx";
import { renderWithClient } from "./helpers.tsx";
import { fakeServer } from "./server.ts";

const hiddenJobs: Decision[] = [
  { jobId: "a", label: "skipped", company: "Via", title: "Mobile Team Lead", at: "2026-01-01" },
  { jobId: "b", label: "applied", company: "Taboola", title: "Data Team Lead", at: "2026-01-02" },
];

test("the hidden section is absent when nothing is hidden", async () => {
  fakeServer({ jobs: [] });
  const { container } = renderWithClient(<App />);

  await screen.findByText("No posting scored above zero — press Find jobs to try again.");
  expect(container.querySelector("#hiddenBox")).toBeNull();
});

test("hidden jobs are listed with a stage and a way back", async () => {
  const server = fakeServer({ jobs: [], decisions: hiddenJobs });
  const { container } = renderWithClient(<App />);

  expect(await screen.findByText("2 hidden")).toBeTruthy();
  const rows = container.querySelectorAll(".hidden-row");
  expect(rows.length).toBe(2);
  expect(rows[0].textContent).toMatch(/Via/);
  expect(rows[0].textContent).toMatch(/skipped/);

  const stage = within(rows[0] as HTMLElement).getByLabelText(
    "Stage for this posting",
  ) as HTMLSelectElement;
  expect(stage.value).toBe("skipped");

  fireEvent.click(within(rows[0] as HTMLElement).getByRole("button", { name: "Restore" }));
  await waitFor(() => {
    expect(
      server.calls.some((call) => call.url.includes("/api/undo") && call.body?.includes('"a"')),
    ).toBe(true);
  });
});

test("hidden jobs can be searched before restoring one", async () => {
  fakeServer({ jobs: [], decisions: hiddenJobs });
  const { container } = renderWithClient(<App />);
  await screen.findByText("2 hidden");

  const search = screen.getByLabelText("Search hidden jobs");
  fireEvent.change(search, { target: { value: "taboola" } });
  expect(container.querySelectorAll(".hidden-row").length).toBe(1);
  expect(container.querySelector(".hidden-row")?.textContent).toMatch(/Taboola/);

  fireEvent.change(search, { target: { value: "nothing-like-it" } });
  expect(container.querySelectorAll(".hidden-row").length).toBe(0);
  expect(screen.getByText("No hidden job matches that search.")).toBeTruthy();
});

test("a decided job's stage can change without restoring it", async () => {
  const server = fakeServer({ jobs: [], decisions: [hiddenJobs[0]] });
  renderWithClient(<App />);
  await screen.findByText("1 hidden");

  const stage = screen.getByLabelText("Stage for this posting") as HTMLSelectElement;
  expect(stage.value).toBe("skipped");

  fireEvent.change(stage, { target: { value: "interview" } });

  await waitFor(() => {
    expect(
      server.calls.some(
        (call) =>
          call.url.includes("/api/feedback") && call.body?.includes('"label":"interview"'),
      ),
    ).toBe(true);
  });
});

test("restore all asks first, then clears everything", async () => {
  const server = fakeServer({ jobs: [], decisions: hiddenJobs });
  renderWithClient(<App />);
  await screen.findByText("2 hidden");

  const ask = vi.spyOn(window, "confirm").mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Restore all" }));

  expect(ask).toHaveBeenCalledTimes(1);
  expect(String(ask.mock.calls[0][0])).toMatch(/Restore all 2 hidden postings/);
  expect(String(ask.mock.calls[0][0])).toMatch(/clears their Applied and Skipped labels/);

  await waitFor(() => {
    expect(
      server.calls.some(
        (call) => call.url.includes("/api/undo") && call.body?.includes('"all":true'),
      ),
    ).toBe(true);
  });
  expect(await screen.findByRole("status")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toMatch(/Restored 2 postings/);
});

test("restore all does nothing when the confirmation is declined", async () => {
  const server = fakeServer({ jobs: [], decisions: hiddenJobs });
  renderWithClient(<App />);
  await screen.findByText("2 hidden");

  vi.spyOn(window, "confirm").mockReturnValue(false);
  fireEvent.click(screen.getByRole("button", { name: "Restore all" }));

  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(server.calls.some((call) => call.url.includes("/api/undo"))).toBe(false);
  expect(screen.getByText("2 hidden")).toBeTruthy();
});
