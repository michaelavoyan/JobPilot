import { test, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import App from "../../src/ui/App.tsx";
import { renderWithClient, stateFixture } from "./helpers.tsx";

test("the React shell renders", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(stateFixture), { status: 200 })),
  );
  renderWithClient(<App />);
  expect(screen.getByRole("heading", { name: "JobPilot" })).toBeTruthy();
  expect(await screen.findByText("CV: jane-doe.pdf")).toBeTruthy();
});
