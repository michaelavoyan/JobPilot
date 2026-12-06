import { expect, test } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import App from "../../src/ui/App.tsx";
import { renderWithClient, stateFixture } from "./helpers.tsx";
import { fakeServer } from "./server.ts";
import { useRunStore } from "../../src/ui/state/run.ts";

test("the CV panel shows the file name, not the person's name", async () => {
  fakeServer();
  const { container } = renderWithClient(<App />);

  expect(await screen.findByText("CV: jane-doe.pdf")).toBeTruthy();
  expect(container.querySelector("#dropTitle")?.textContent).toBe("jane-doe.pdf");
  expect(container.textContent).not.toMatch(/Jane Doe/);
  expect(container.querySelector("#cvStatus")?.textContent).toMatch(/19 years experience/);
});

test("the CV input accepts PDF, DOCX and Markdown, but not plain text", async () => {
  fakeServer();
  const { container } = renderWithClient(<App />);

  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  expect(input.accept).toMatch(/\.pdf/);
  expect(input.accept).toMatch(/\.docx/);
  expect(input.accept).toMatch(/\.md/);
  expect(input.accept).not.toMatch(/\.txt/);
});

test("uploading a CV shows a spinner until it finishes", async () => {
  const server = fakeServer();
  let release!: () => void;
  server.cvGate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const { container } = renderWithClient(<App />);
  await screen.findByText(/19 years experience/);

  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(["cv"], "new-cv.pdf", { type: "application/pdf" });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  fireEvent.change(input);

  const status = container.querySelector("#cvStatus") as HTMLElement;
  await waitFor(() => expect(status.querySelector(".spinner")).toBeTruthy());
  expect(status.textContent).toMatch(/new-cv\.pdf/);
  // A run started now would score against a half-written profile and plan.
  expect((screen.getByRole("button", { name: /Searching|Find jobs/ }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("AI is analyzing your CV")).toBeTruthy();
  expect(screen.getByText(/Understanding your experience/)).toBeTruthy();

  release();
  await waitFor(() => expect(status.querySelector(".spinner")).toBeNull());
  expect((screen.getByRole("button", { name: "Find jobs" }) as HTMLButtonElement).disabled).toBe(false);
  // The cards on screen were scored from the previous CV.
  expect(await screen.findByText(/outdated — run again/)).toBeTruthy();
  expect(screen.queryByText("AI is analyzing your CV")).toBeNull();
  expect(await screen.findByText(/CV analyzed · 19 years/)).toBeTruthy();
});

test("a CV that cannot be read says so instead of looking saved", async () => {
  fakeServer({ failCv: true });
  const { container } = renderWithClient(<App />);
  await screen.findByText(/19 years experience/);

  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(["nope"], "broken.pdf", { type: "application/pdf" });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  fireEvent.change(input);

  expect(await screen.findByText("could not read that file")).toBeTruthy();
});

test("the form has no step numbers and separates what from where", async () => {
  fakeServer();
  const { container } = renderWithClient(<App />);
  await screen.findByText("CV: jane-doe.pdf");

  expect(container.querySelectorAll(".step .n").length).toBe(0);
  const headings = [...container.querySelectorAll(".wizard h2")].map((h) => h.textContent?.trim());
  expect(headings.slice(0, 3)).toEqual(["Your CV", "What", "Where"]);

  expect(container.querySelector("#market")).toBeTruthy();
});

test("the target is shown from the plan, with its tracks", async () => {
  fakeServer();
  renderWithClient(<App />);

  expect(await screen.findByText("Hi-Tech & Software")).toBeTruthy();
  expect(screen.getByText(/Tracks: Engineering Manager/)).toBeTruthy();
});

test("the country dropdown offers the configured markets and selects the active one", async () => {
  const server = fakeServer();
  renderWithClient(<App />);

  const select = (await screen.findByLabelText("Country")) as HTMLSelectElement;
  await waitFor(() => expect(select.options.length).toBe(2));
  expect([...select.options].map((option) => option.value)).toEqual(["il", "us"]);
  expect(select.value).toBe("il");
  expect(select.options[0].textContent).toBe("Israel");
  expect(select.options[1].textContent).toBe("United States (in progress)");
  expect(select.options[1].disabled).toBe(true);
  expect(screen.getByText("ILS · salaries per month")).toBeTruthy();

  expect(select.options[1].disabled).toBe(true);
});

test("interests render as chips inside the field", async () => {
  fakeServer({ interests: ["platform engineering"] });
  const { container } = renderWithClient(<App />);
  await screen.findByText("CV: jane-doe.pdf");

  const field = container.querySelector("#tokenField") as HTMLElement;
  await waitFor(() => expect(field.querySelectorAll(".tag").length).toBe(1));
  const chip = field.querySelector(".tag") as HTMLElement;
  expect(chip.textContent).toMatch(/platform engineering/);
  expect(chip.querySelector("button")?.title).toBe("Remove");
  expect(field.querySelector("input")).toBeTruthy();
});

test("typing a comma turns the text into a chip immediately", async () => {
  const server = fakeServer();
  const { container } = renderWithClient(<App />);
  await screen.findByText("CV: jane-doe.pdf");

  const input = container.querySelector("#interestInput") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "developer tooling," } });

  await waitFor(() => expect(input.value).toBe(""));
  expect(container.querySelector("#tokenField .tag")?.textContent).toMatch(/developer tooling/);
  expect(
    server.calls.some(
      (call) =>
        call.url.includes("/api/interests") && call.body?.includes('"developer tooling"'),
    ),
  ).toBe(true);
});

test("backspace on an empty field removes the last chip", async () => {
  const server = fakeServer({ interests: ["platform engineering"] });
  const { container } = renderWithClient(<App />);
  await screen.findByText("CV: jane-doe.pdf");

  const input = container.querySelector("#interestInput") as HTMLInputElement;
  await waitFor(() => expect(container.querySelectorAll("#tokenField .tag").length).toBe(1));

  fireEvent.keyDown(input, { key: "Backspace" });

  await waitFor(() => expect(container.querySelectorAll("#tokenField .tag").length).toBe(0));
  expect(
    server.calls.some(
      (call) => call.url.includes("/api/interests") && call.body?.includes('"interests":[]'),
    ),
  ).toBe(true);
});

test("a comma-separated phrase becomes several interest tags", async () => {
  const server = fakeServer();
  const { container } = renderWithClient(<App />);
  await screen.findByText("CV: jane-doe.pdf");

  const input = container.querySelector("#interestInput") as HTMLInputElement;
  fireEvent.change(input, {
    target: { value: "platform engineering, developer tooling ,  devrel " },
  });
  fireEvent.keyDown(input, { key: "Enter" });

  await waitFor(() => expect(container.querySelectorAll("#tokenField .tag").length).toBe(3));
  const last = server.calls.filter((call) => call.url.includes("/api/interests")).at(-1);
  expect(last?.body).toContain("platform engineering");
  expect(last?.body).toContain("developer tooling");
  expect(last?.body).toContain("devrel");
  expect(input.value).toBe("");
});

test("a chip can be removed", async () => {
  const server = fakeServer({ interests: ["platform engineering"] });
  const { container } = renderWithClient(<App />);
  await screen.findByText("CV: jane-doe.pdf");
  await waitFor(() => expect(container.querySelectorAll("#tokenField .tag").length).toBe(1));

  fireEvent.click(screen.getByTitle("Remove"));

  await waitFor(() => expect(container.querySelectorAll("#tokenField .tag").length).toBe(0));
  expect(
    server.calls.some(
      (call) => call.url.includes("/api/interests") && call.body?.includes('"interests":[]'),
    ),
  ).toBe(true);
});

test("the CV drop zone is locked while a run is in progress", async () => {
  const server = fakeServer();
  useRunStore.setState({ status: "running", label: "Collecting postings…" });
  try {
    const { container } = renderWithClient(<App />);
    await screen.findByText(/19 years experience/);

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.disabled).toBe(true);
    const drop = container.querySelector("#drop") as HTMLElement;
    expect(drop.getAttribute("aria-disabled")).toBe("true");
    expect(drop.className).toMatch(/locked/);

    const file = new File(["cv"], "ignored.pdf", { type: "application/pdf" });
    fireEvent.drop(drop, { dataTransfer: { files: [file] } });
    expect(server.calls.some((call) => call.url.includes("/api/cv"))).toBe(false);
  } finally {
    useRunStore.setState({ status: "idle", label: "" });
  }
});

test("a finished upload says CV ready when diagnostics are off", async () => {
  fakeServer();
  const { container } = renderWithClient(<App />, { debug: false });
  await screen.findByText("Where");

  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(["cv"], "new-cv.pdf", { type: "application/pdf" });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  fireEvent.change(input);

  expect(await screen.findByText("CV ready")).toBeTruthy();
});
