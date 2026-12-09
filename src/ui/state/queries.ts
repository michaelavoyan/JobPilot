import { QueryClient } from "@tanstack/react-query";

/** Every server read the page performs. One place, so invalidation can name it. */
export const keys = {
  state: ["state"] as const,
  jobs: (min = 1, q = "", remote = false, sort = "fit") =>
    ["jobs", min, q, remote, sort] as const,
  decisions: ["decisions"] as const,
  learning: ["learning"] as const,
};

/** What a decision changes. Kept here rather than repeated in components. */
const afterDecision = [
  ["jobs"],
  keys.decisions,
  keys.learning,
  keys.state,
] as const;

/** What a run changes. */
export const afterRun = afterDecision;

/** Marks everything a decision touches as stale. One call, one list. */
export function invalidateAfterDecision(queryClient: QueryClient): void {
  for (const key of afterDecision) {
    void queryClient.invalidateQueries({ queryKey: key });
  }
}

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
