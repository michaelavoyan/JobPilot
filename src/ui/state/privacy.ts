import { create } from "zustand";

interface PrivacyStore {
  /** Set when the footer or the CV step asks for the notice. */
  show: boolean;
  open: () => void;
  close: () => void;
}

export const usePrivacyStore = create<PrivacyStore>((set) => ({
  show: false,
  open: () => set({ show: true }),
  close: () => set({ show: false }),
}));
