import { test, expect } from "vitest";
import { screen } from "@testing-library/react";
import App from "../../src/ui/App.tsx";
import { renderWithClient } from "./helpers.tsx";
import { fakeServer } from "./server.ts";

test("the React shell renders", async () => {
  fakeServer();
  renderWithClient(<App />);
  expect(screen.getByRole("heading", { name: "JobPilot" })).toBeTruthy();
  expect(await screen.findByText("CV: jane-doe.pdf")).toBeTruthy();
  expect(await screen.findByText("Mobile Team Lead")).toBeTruthy();
});
