import { expect, test, vi } from "vitest";
import { screen } from "@testing-library/react";
import { Header } from "../../src/ui/components/Header.tsx";
import { renderWithClient, stateFixture } from "./helpers.tsx";

test("the header shows the CV and a healthy state without noise", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(stateFixture), { status: 200 })),
  );
  renderWithClient(<Header />);

  expect(await screen.findByText("CV: jane-doe.pdf")).toBeTruthy();
  expect(screen.queryByText(/Scoring is off/)).toBeNull();
});

test("a missing key is reported as a pill", async () => {
  const state = { ...stateFixture, llm: { configured: false, model: null } };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(state), { status: 200 })),
  );
  renderWithClient(<Header />);

  expect(await screen.findByText(/Scoring is off/)).toBeTruthy();
  expect(screen.getByText(/add an API key/)).toBeTruthy();
});
