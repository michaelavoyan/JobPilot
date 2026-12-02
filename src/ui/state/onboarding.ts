import { create } from "zustand";

interface OnboardingStore {
  /** Set when the footer asks to read the wizard again. */
  show: boolean;
  open: () => void;
  close: () => void;
}

export const useOnboardingStore = create<OnboardingStore>((set) => ({
  show: false,
  open: () => set({ show: true }),
  close: () => set({ show: false }),
}));
