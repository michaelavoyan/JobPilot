import { create } from "zustand";

/**
 * A new CV changes the profile and the plan, so the scores on screen belong to
 * the previous one. The cards stay — they are still real postings — but they are
 * marked outdated until the next run replaces them.
 */
interface ResultsStore {
  outdated: boolean;
  mark: () => void;
  clear: () => void;
}

export const useResultsStore = create<ResultsStore>((set) => ({
  outdated: false,
  mark: () => set({ outdated: true }),
  clear: () => set({ outdated: false }),
}));
