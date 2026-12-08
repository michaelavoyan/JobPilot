import { expect, test, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { Onboarding } from "../../src/ui/components/Onboarding.tsx";
import App from "../../src/ui/App.tsx";
import { renderWithClient, stateFixture } from "./helpers.tsx";
import { fakeServer } from "./server.ts";

test("the wizard walks through its three steps and finishes", () => {
  const done = vi.fn();
  renderWithClient(<Onboarding onDone={done} />);

  expect(screen.getByRole("heading", { name: "An AI search that learns you" })).toBeTruthy();
  expect(screen.getByText("1 of 3")).toBeTruthy();
  expect(screen.getByText(/The model makes every decision/)).toBeTruthy();
  expect(screen.getByText(/best fit first/)).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByRole("heading", { name: "Set up in a few minutes" })).toBeTruthy();
  expect(screen.getByText("2 of 3")).toBeTruthy();
  expect(screen.getByText("Settings")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(screen.getByRole("heading", { name: "An AI search that learns you" })).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(
    screen.getByRole("heading", { name: "Everything stays in this browser" }),
  ).toBeTruthy();
  expect(screen.getByText(/System, Light or Dark/)).toBeTruthy();
  expect(
    screen.getByText(/Export data/),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Skip" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Start using JobPilot" }));
  expect(done).toHaveBeenCalledTimes(1);
});

test("owner mode does not send the visitor to Settings", () => {
  const done = vi.fn();
  renderWithClient(<Onboarding onDone={done} settingsOn={false} />);

  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByRole("heading", { name: "Set up in a few minutes" })).toBeTruthy();
  expect(screen.queryByText(/Open Settings/)).toBeNull();
  expect(screen.getByText(/already supplies the AI and search keys/)).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByText(/supplies the keys and pays/)).toBeTruthy();
  // Export works in owner mode too: it lives in Settings, not in the hidden section.
  expect(screen.getByText(/Export data/)).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Start using JobPilot" }));
  expect(done).toHaveBeenCalledTimes(1);
});

test("skip leaves it for good", () => {
  const done = vi.fn();
  renderWithClient(<Onboarding onDone={done} />);
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  expect(done).toHaveBeenCalledTimes(1);
});

test("a new installation sees it, and skipping writes the flag", async () => {
  localStorage.removeItem("jobpilot.onboarded.v1");
  fakeServer({
    jobs: [],
    state: {
      profile: null,
      boards: 0,
      stats: { ...stateFixture.stats, jobs: 0, active: 0, scored: 0, decisions: 0 },
    },
  });
  renderWithClient(<App />);

  expect(await screen.findByRole("dialog")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(localStorage.getItem("jobpilot.onboarded.v1")).toBe("1");
});

test("an installation with a profile still sees it once", async () => {
  localStorage.removeItem("jobpilot.onboarded.v1");
  fakeServer();
  renderWithClient(<App />);

  expect(await screen.findByRole("dialog")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(localStorage.getItem("jobpilot.onboarded.v1")).toBe("1");
});

test("the footer can bring it back after it was dismissed", async () => {
  fakeServer();
  renderWithClient(<App />);
  await screen.findByText("Mobile Team Lead");
  expect(screen.queryByRole("dialog")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  fireEvent.click(screen.getByRole("button", { name: "Show welcome" }));
  expect(await screen.findByRole("dialog")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the flag keeps it away on the next load", async () => {
  fakeServer();
  renderWithClient(<App />);

  expect(await screen.findByText("Mobile Team Lead")).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
});
