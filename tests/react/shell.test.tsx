import { test, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import App from "../../src/ui/App.tsx";

test("the React shell renders", () => {
  render(<App />);
  expect(screen.getByRole("heading", { name: "JobPilot" })).toBeTruthy();
});
