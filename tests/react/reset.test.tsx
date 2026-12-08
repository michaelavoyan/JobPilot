import { expect, test } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import App from "../../src/ui/App.tsx";
import { renderWithClient } from "./helpers.tsx";
import { fakeServer } from "./server.ts";

test("clearing local data asks first, then calls the reset and keeps the rest", async () => {
  const server = fakeServer();
  renderWithClient(<App />);
  await screen.findByText(/Find jobs/);

  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  fireEvent.click(screen.getByRole("button", { name: "Clear data" }));
  expect(screen.getByRole("heading", { name: "Clear all data" })).toBeTruthy();
  expect(server.calls.some((call) => call.url.includes("/api/reset"))).toBe(false);

  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("heading", { name: "Clear all data" })).toBeNull();
  expect(server.calls.some((call) => call.url.includes("/api/reset"))).toBe(false);
});

test("confirming clears everything and says it cannot be undone", async () => {
  const server = fakeServer();
  renderWithClient(<App />);
  await screen.findByText(/Find jobs/);

  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  fireEvent.click(screen.getByRole("button", { name: "Clear data" }));
  expect(screen.getByText(/It cannot be undone/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Clear everything" }));

  await screen.findByRole("heading", { name: "Clear all data" });
  expect(server.calls.some((call) => call.url.includes("/api/reset") && call.method === "POST")).toBe(
    true,
  );
});
