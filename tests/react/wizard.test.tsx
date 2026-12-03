import { expect, test } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import App from "../../src/ui/App.tsx";
import { renderWithClient, stateFixture } from "./helpers.tsx";
import { fakeServer } from "./server.ts";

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

  release();
  await waitFor(() => expect(status.querySelector(".spinner")).toBeNull());
  expect(await screen.findByText(/CV read · 19 years/)).toBeTruthy();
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

  const field = container.querySelector("#field")!.closest(".step");
  const market = container.querySelector("#market")!.closest(".step");
  expect(field).not.toBe(market);
});

test("the field selector shows the single supported field and is locked", async () => {
  fakeServer();
  renderWithClient(<App />);

  const select = (await screen.findByLabelText("Field")) as HTMLSelectElement;
  await waitFor(() => expect(select.options.length).toBe(1));
  expect(select.options[0].textContent).toBe("Hi-Tech & Software");
  expect(select.value).toBe("it");
  expect(select.disabled).toBe(true);
});

test("adjacent fields can be added, up to two", async () => {
  fakeServer({
    state: {
      ...stateFixture,
      fields: [
        { id: "it", label: "Hi-Tech & Software" },
        { id: "product", label: "Product & Design" },
        { id: "sales", label: "Sales & Customer Success" },
        { id: "finance", label: "Finance & Accounting" },
      ],
    },
  });
  renderWithClient(<App />);

  const product = (await screen.findByRole("checkbox", {
    name: "Product & Design",
  })) as HTMLInputElement;
  const sales = screen.getByRole("checkbox", {
    name: "Sales & Customer Success",
  }) as HTMLInputElement;
  const finance = screen.getByRole("checkbox", {
    name: "Finance & Accounting",
  }) as HTMLInputElement;

  expect(finance.disabled).toBe(false);
  fireEvent.click(product);
  fireEvent.click(sales);
  await waitFor(() => expect(product.checked).toBe(true));
  await waitFor(() => expect(sales.checked).toBe(true));
  await waitFor(() => expect(finance.disabled).toBe(true), { timeout: 3000 });

  fireEvent.click(product);
  await waitFor(() => expect(finance.disabled).toBe(false), { timeout: 3000 });
});

test("a second field unlocks the selector and can be chosen", async () => {
  fakeServer({
    state: {
      ...stateFixture,
      fields: [
        { id: "it", label: "Hi-Tech & Software" },
        { id: "product", label: "Product & Design" },
      ],
    },
  });
  renderWithClient(<App />);

  const select = (await screen.findByLabelText("Field")) as HTMLSelectElement;
  await waitFor(() => expect(select.options.length).toBe(2));
  expect(select.disabled).toBe(false);
  expect(select.options[1].textContent).toBe("Product & Design");

  fireEvent.change(select, { target: { value: "product" } });
  await waitFor(() => expect(select.value).toBe("product"));
  expect(screen.getByText(/Sets which titles are out of scope/)).toBeTruthy();
});

test("the country dropdown offers the configured markets and selects the active one", async () => {
  const server = fakeServer();
  renderWithClient(<App />);

  const select = (await screen.findByLabelText("Country")) as HTMLSelectElement;
  await waitFor(() => expect(select.options.length).toBe(2));
  expect([...select.options].map((option) => option.value)).toEqual(["il", "us"]);
  expect(select.value).toBe("il");
  expect(select.options[0].textContent).toBe("Israel");
  expect(select.options[1].textContent).toBe("United States");
  expect(screen.getByText("ILS · salaries per month")).toBeTruthy();

  fireEvent.change(select, { target: { value: "us" } });
  expect(await screen.findByText("USD · salaries per month")).toBeTruthy();
  expect(
    server.calls.some(
      (call) => call.url.includes("/api/market") && call.body?.includes('"market":"us"'),
    ),
  ).toBe(true);
});

test("the companies step reports the directory size and adds a URL", async () => {
  const server = fakeServer();
  const { container } = renderWithClient(<App />);

  expect(await screen.findByText("28 companies")).toBeTruthy();
  const add = screen.getByRole("button", { name: "Add" }) as HTMLButtonElement;
  expect(add.disabled).toBe(true);

  const input = container.querySelector("#companyUrl") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "https://jobs.lever.co/acme" } });
  expect(add.disabled).toBe(false);
  fireEvent.click(add);

  expect(await screen.findByText("29 companies")).toBeTruthy();
  expect(input.value).toBe("");
  expect(
    server.calls.some(
      (call) =>
        call.url.includes("/api/discover") && call.body?.includes("jobs.lever.co/acme"),
    ),
  ).toBe(true);
});

test("an empty directory is explained instead of showing a bare zero", async () => {
  fakeServer({ boards: 0, jobs: [] });
  const { container } = renderWithClient(<App />);

  await waitFor(() => {
    expect(container.querySelector("#companiesNote")?.textContent).toMatch(/No companies yet/);
  });
  expect(container.querySelector("#companiesNote")?.className).toMatch(/warn/);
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
