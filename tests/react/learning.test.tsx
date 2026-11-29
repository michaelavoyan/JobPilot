import { expect, test } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { LearningResponse } from "../../src/shared/api.ts";
import App from "../../src/ui/App.tsx";
import { renderWithClient } from "./helpers.tsx";
import { emptyLearning, fakeServer } from "./server.ts";

const baseLearning: LearningResponse = {
  applied: 5,
  skipped: 10,
  enoughLabels: true,
  tracks: [{ track: "b", applied: 5, skipped: 10, appliedMedian: 85, skippedMedian: 50 }],
  suggestedMinScore: 68,
  preferences: [],
  constraints: [],
  shadow: null,
};

test("the learning section stays hidden until there is something to say", async () => {
  fakeServer({ learning: emptyLearning });
  const { container } = renderWithClient(<App />);

  await screen.findByText("Mobile Team Lead");
  expect(container.querySelector(".learning")).toBeNull();
});

test("with enough decisions it shows the counts, the bar and a way to adopt it", async () => {
  const server = fakeServer({ learning: baseLearning });
  const { container } = renderWithClient(<App />);

  expect(await screen.findByText("5 applied · 10 skipped")).toBeTruthy();
  expect(container.querySelector("#learning")?.className).toMatch(/learning/);

  const evidence = container.querySelector("#learningEvidence") as HTMLElement;
  expect(evidence.textContent).toMatch(/around 85/);
  expect(evidence.textContent).toMatch(/bar at about 68/);

  fireEvent.click(screen.getByRole("button", { name: "Use it" }));

  await waitFor(() =>
    expect((screen.getByLabelText("min score") as HTMLInputElement).value).toBe("68"),
  );
  expect(
    server.calls.some(
      (call) => call.url.includes("/api/jobs") && call.url.includes("min=68"),
    ),
  ).toBe(true);
});

test("below the sample gate it says so instead of inventing a bar", async () => {
  fakeServer({
    learning: {
      ...baseLearning,
      applied: 4,
      skipped: 5,
      enoughLabels: false,
      suggestedMinScore: null,
    },
  });
  const { container } = renderWithClient(<App />);

  await screen.findByText("4 applied · 5 skipped");
  const evidence = container.querySelector("#learningEvidence") as HTMLElement;
  expect(evidence.textContent).toMatch(/Not enough decisions/);
  expect(evidence.textContent).not.toMatch(/around 85/);
  expect(screen.queryByRole("button", { name: "Use it" })).toBeNull();
});

test("a comparison is only drawn when the sample supports it", async () => {
  fakeServer({
    learning: {
      ...baseLearning,
      shadow: {
        n: 10,
        labelled: 4,
        meanDelta: 3.8,
        agreement: 0.6,
        needed: 20,
        solidAt: 50,
        comparison: null,
      },
    },
  });
  const { container } = renderWithClient(<App />);

  await screen.findByText("5 applied · 10 skipped");
  const text = container.querySelector("#learningComparison")?.textContent ?? "";
  expect(text).toMatch(/needs 20/);
  expect(text).not.toMatch(/outrank/);
});

test("a proposed constraint is confirmed through the page", async () => {
  const server = fakeServer({
    learning: {
      ...baseLearning,
      constraints: [
        {
          id: "domain_penalty:adtech",
          kind: "domain_penalty",
          value: "adtech",
          note: "no more adtech",
          status: "proposed",
          text: "Down-weight roles in adtech",
        },
      ],
    },
  });
  const { container } = renderWithClient(<App />);

  await screen.findByText("5 applied · 10 skipped");
  const row = container.querySelector(".constraint") as HTMLElement;
  expect(row.textContent).toMatch(/Down-weight roles in adtech/);
  expect(row.textContent).toMatch(/no more adtech/);

  fireEvent.click(screen.getByRole("button", { name: "Keep" }));

  await waitFor(() => {
    expect(
      server.calls.some(
        (call) =>
          call.url.includes("/api/learning/constraint") &&
          call.body?.includes("domain_penalty:adtech") &&
          call.body?.includes("confirmed"),
      ),
    ).toBe(true);
  });
  expect(await screen.findByRole("button", { name: "Remove" })).toBeTruthy();
});

test("a confirmed constraint can be removed again", async () => {
  const server = fakeServer({
    learning: {
      ...baseLearning,
      constraints: [
        {
          id: "domain_penalty:adtech",
          kind: "domain_penalty",
          value: "adtech",
          note: "no more adtech",
          status: "confirmed",
          text: "Down-weight roles in adtech",
        },
      ],
    },
  });
  renderWithClient(<App />);

  await screen.findByText("5 applied · 10 skipped");
  fireEvent.click(screen.getByRole("button", { name: "Remove" }));

  await waitFor(() => {
    expect(
      server.calls.some(
        (call) =>
          call.url.includes("/api/learning/constraint") && call.body?.includes("rejected"),
      ),
    ).toBe(true);
  });
});

test("a proposal is visible even before there are enough decisions", async () => {
  fakeServer({
    learning: {
      ...emptyLearning,
      constraints: [
        {
          id: "location:remote",
          kind: "location",
          value: "remote",
          note: "remote only",
          status: "proposed",
          text: "Only remote roles",
        },
      ],
    },
  });
  const { container } = renderWithClient(<App />);

  expect(await screen.findByText("0 applied · 0 skipped")).toBeTruthy();
  expect(container.querySelector("#learningEvidence")?.textContent).toMatch(
    /Not enough decisions/,
  );
  expect(screen.getByRole("button", { name: "Keep" })).toBeTruthy();
});
