import { expect, test } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import App from "../../src/ui/App.tsx";
import { renderWithClient } from "./helpers.tsx";
import { fakeServer } from "./server.ts";

test("the header opens one place for export, import, clearing and privacy", async () => {
  fakeServer();
  renderWithClient(<App />);
  await screen.findByText(/Find jobs/);

  fireEvent.click(screen.getByRole("button", { name: "Data" }));
  expect(screen.getByRole("heading", { name: "Your data" })).toBeTruthy();
  for (const name of ["Export data", "Import data", "Clear data", "Privacy notice"]) {
    expect(screen.getByRole("button", { name })).toBeTruthy();
  }
});

test("owner mode says where the keys come from", async () => {
  fakeServer();
  renderWithClient(<App settingsOn={false} />);
  await screen.findByText(/Find jobs/);

  fireEvent.click(screen.getByRole("button", { name: "Data" }));
  expect(screen.getByText(/This deployment supplies the model and search keys/)).toBeTruthy();
});

test("export asks the server for the archive", async () => {
  const server = fakeServer();
  renderWithClient(<App />);
  await screen.findByText(/Find jobs/);

  fireEvent.click(screen.getByRole("button", { name: "Data" }));
  fireEvent.click(screen.getByRole("button", { name: "Export data" }));

  await screen.findByRole("button", { name: "Export data" });
  expect(server.calls.some((call) => call.url.includes("/api/export"))).toBe(true);
});

test("clearing from the data panel still asks first", async () => {
  const server = fakeServer();
  renderWithClient(<App />);
  await screen.findByText(/Find jobs/);

  fireEvent.click(screen.getByRole("button", { name: "Data" }));
  fireEvent.click(screen.getByRole("button", { name: "Clear data" }));
  expect(screen.getByRole("heading", { name: "Clear all data" })).toBeTruthy();
  expect(server.calls.some((call) => call.url.includes("/api/reset"))).toBe(false);

  fireEvent.click(screen.getByRole("button", { name: "Clear everything" }));
  await screen.findByRole("heading", { name: "Clear all data" });
  expect(server.calls.some((call) => call.url.includes("/api/reset"))).toBe(true);
});
