import { test, expect } from "vitest";
import { screen } from "@testing-library/react";
import App from "../../src/ui/App.tsx";
import { renderWithClient } from "./helpers.tsx";
import { fakeServer } from "./server.ts";

test("the footer names the author and links out", async () => {
  fakeServer();
  renderWithClient(<App />);

  expect(
    await screen.findByText(`© ${new Date().getFullYear()} Michael Avoyan`),
  ).toBeTruthy();
  expect(screen.getByRole("link", { name: "GitHub" }).getAttribute("href")).toBe(
    "https://github.com/michaelavoyan",
  );
  expect(screen.getByRole("link", { name: "LinkedIn" }).getAttribute("href")).toBe(
    "https://www.linkedin.com/in/michael-avoyan/",
  );
});

test("the React shell renders", async () => {
  fakeServer();
  renderWithClient(<App />);
  expect(screen.getByRole("heading", { name: "JobPilot" })).toBeTruthy();
  expect(await screen.findByText("CV: jane-doe.pdf")).toBeTruthy();
  expect(await screen.findByText("Mobile Team Lead")).toBeTruthy();
});
