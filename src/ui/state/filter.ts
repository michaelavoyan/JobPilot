import { create } from "zustand";

interface FilterStore {
  /** The fit floor both panels agree on; null shows every scored posting. */
  min: number | null;
  setMin: (min: number | null) => void;
}

export const useFilterStore = create<FilterStore>((set) => ({
  min: null,
  setMin: (min) => set({ min }),
}));
