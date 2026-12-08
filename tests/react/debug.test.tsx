import { test, expect } from "vitest";
import { screen } from "@testing-library/react";
import App from "../../src/ui/App.tsx";
import { describeRun } from "../../src/ui/components/RunControls.tsx";
import { renderWithClient } from "./helpers.tsx";
import { fakeServer } from "./server.ts";

test("a visitor sees no counters, plan internals or reject reasons", async () => {
  fakeServer({
    state: {
      rejects: [{ reason: "title_not_in_track", n: 12091 }],
      rejectSamples: ["Account Manager"],
      activeTracks: ["mobile_engineering_leadership"],
    },
  });
  const { container } = renderWithClient(<App settingsOn version="0.0.0" />, { debug: false });

  await screen.findByText("Where");
  expect(container.querySelector("#cvStatus")).toBeNull();
  expect(screen.queryByText("What")).toBeNull();
  expect(screen.queryByText(/Tracks:/)).toBeNull();
  expect(screen.queryByText(/dropped — why/)).toBeNull();
});

test("a run ends with a plain sentence when diagnostics are off", () => {
  const summary = {
    collected: 4145,
    inserted: null,
    evaluated: 4157,
    eligible: 16,
    scored: 16,
    matches: 0,
    found: null,
    stored: null,
    added: null,
    matchedRoles: null,
    errors: 0,
    failure: null,
    sources: 6,
  };
  expect(describeRun({ code: 0, summary }, false)).toBe(
    "Done. 4,145 postings read from 6 sources.",
  );
  expect(describeRun({ code: 0, summary }, true)).toBe(
    "4145 collected · 4157 checked · 16 passed the filters · 16 scored · 6 sources",
  );
});
