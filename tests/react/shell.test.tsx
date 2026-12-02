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
  const github = screen.getByRole("link", { name: "GitHub" });
  expect(github.getAttribute("href")).toBe("https://github.com/michaelavoyan");
  expect(github.querySelector("svg")).toBeTruthy();
  const linkedin = screen.getByRole("link", { name: "LinkedIn" });
  expect(linkedin.getAttribute("href")).toBe("https://www.linkedin.com/in/michael-avoyan/");
  expect(linkedin.querySelector("svg")).toBeTruthy();
  const medium = screen.getByRole("link", { name: "Medium" });
  expect(medium.getAttribute("href")).toBe("https://medium.com/@michael.avoyan");
  expect(medium.querySelector("svg")).toBeTruthy();
});

test("the footer shows the version when the build provides one", async () => {
  fakeServer();
  renderWithClient(<App version="9.9.9" />);
  expect(await screen.findByText(/v9\.9\.9/)).toBeTruthy();
});

test("the React shell renders", async () => {
  fakeServer();
  renderWithClient(<App />);
  expect(screen.getByRole("heading", { name: "JobPilot" })).toBeTruthy();
  expect(await screen.findByText("CV: jane-doe.pdf")).toBeTruthy();
  expect(await screen.findByText("Mobile Team Lead")).toBeTruthy();
});
