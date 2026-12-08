import { test, expect } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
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
  expect(github.getAttribute("href")).toBe("https://github.com/michaelavoyan/JobPilot");
  expect(github.querySelector("svg")).toBeTruthy();
  const linkedin = screen.getByRole("link", { name: "LinkedIn" });
  expect(linkedin.getAttribute("href")).toBe("https://www.linkedin.com/in/michael-avoyan/");
  expect(linkedin.querySelector("svg")).toBeTruthy();
  const medium = screen.getByRole("link", { name: "Medium" });
  expect(medium.getAttribute("href")).toBe("https://medium.com/@michael.avoyan");
  expect(medium.querySelector("svg")).toBeTruthy();
});

const footerPrivacy = () =>
  within(screen.getByRole("contentinfo")).getByRole("button", { name: "Privacy notice" });

test("the footer opens the privacy notice", async () => {
  fakeServer();
  renderWithClient(<App />);

  await screen.findByText(/Michael Avoyan/);
  fireEvent.click(footerPrivacy());
  expect(screen.getByRole("heading", { name: "Privacy notice" })).toBeTruthy();
  expect(screen.getByText(/Two things leave/)).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("heading", { name: "Privacy notice" })).toBeNull();
});

test("only owner mode says the site pays for the keys", async () => {
  fakeServer();
  renderWithClient(<App settingsOn={false} />);

  await screen.findByText(/Michael Avoyan/);
  fireEvent.click(footerPrivacy());
  expect(screen.getByText(/billed to its owner/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
});

test("per-user mode leaves the owner sentence out", async () => {
  fakeServer();
  renderWithClient(<App />);

  await screen.findByText(/Michael Avoyan/);
  fireEvent.click(footerPrivacy());
  expect(screen.queryByText(/billed to its owner/)).toBeNull();
  expect(screen.getByText(/any key you enter stay in this browser/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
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
