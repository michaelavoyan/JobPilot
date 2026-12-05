import { create } from "zustand";

/**
 * Diagnostics — funnel counts, reject reasons, the plan's tracks and
 * exclusions — are for the owner, not for a visitor. The Worker decides with
 * DEBUG_UI; a page that cannot reach it stays quiet.
 */
interface DebugStore {
  debug: boolean;
  set: (debug: boolean) => void;
}

export const useDebugStore = create<DebugStore>((set) => ({
  debug: false,
  set: (debug) => set({ debug }),
}));
