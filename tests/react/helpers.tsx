import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { StateResponse } from "../../src/shared/api.ts";
import { useDebugStore } from "../../src/ui/state/debug.ts";
import { useFilterStore } from "../../src/ui/state/filter.ts";
import { useResultsStore } from "../../src/ui/state/results.ts";

export function renderWithClient(ui: ReactElement, options: { debug?: boolean } = {}) {
  // Diagnostics are on in tests unless a test asks for the visitor's view.
  useDebugStore.setState({ debug: options.debug ?? true });
  useResultsStore.setState({ outdated: false });
  useFilterStore.setState({ min: null });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

export const stateFixture: StateResponse = {
  configDir: "/repo/config",
  llm: { configured: true, model: "deepseek-v4.1-flash" },
  profile: {
    cvFile: "jane-doe.pdf",
    field: "it",
    alsoFields: [],
    headline: "",
    years: 19,
    managementYears: 9,
    stack: 12,
    domains: 4,
    compFloor: null,
    locations: 5,
    tracks: [{ key: "b_senior_em", label: "Senior EM" }],
  },
  profileError: null,
  market: { country: "IL", currency: "ILS", period: "month" },
  interests: [],
  stats: { jobs: 1619, active: 1619, scored: 65, decisions: 2, rejects: 4810 },
  rejects: [],
  rejectSamples: [],
  planError: null,
  plan: {
    field: "Hi-Tech & Software",
    tracks: [{ key: "b", label: "Engineering Manager" }],
    exclusions: ["sales", "recruiter"],
  },
  activeTracks: [],
  trackTerms: [],
  tracksDebug: null,
  fields: [{ id: "it", label: "Hi-Tech & Software" }],
  boards: 28,
  platforms: 5,
  discovery: { configured: false },
  markets: ["il", "us"],
  running: false,
};
