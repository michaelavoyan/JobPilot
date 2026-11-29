import { create } from "zustand";

interface FilterStore {
  /** The threshold both the results and the learning panel agree on. */
  min: number;
  setMin: (min: number) => void;
}

export const useFilterStore = create<FilterStore>((set) => ({
  min: 65,
  setMin: (min) => set({ min }),
}));
