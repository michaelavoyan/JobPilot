import { QueryClient } from "@tanstack/react-query";

/** Every server read the page performs. One place, so invalidation can name it. */
export const keys = {
  state: ["state"] as const,
  jobs: (min: number) => ["jobs", min] as const,
  decisions: ["decisions"] as const,
  learning: ["learning"] as const,
};

/** What a decision changes. Kept here rather than repeated in components. */
export const afterDecision = [
  ["jobs"],
  keys.decisions,
  keys.learning,
  keys.state,
] as const;

/** What a run changes. */
export const afterRun = afterDecision;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // The server sends no-store; a cache older than a moment would be a lie.
        staleTime: 0,
        gcTime: 5 * 60_000,
        retry: 1,
        refetchOnWindowFocus: true,
      },
      mutations: { retry: 0 },
    },
  });
}
