import { create } from "zustand";

export interface ToastNote {
  placeholder: string;
  label: string;
  ariaLabel: string;
  onSave: (text: string) => void | Promise<void>;
}

export interface ToastMessage {
  id: number;
  message: string;
  kind?: "bad";
  undo?: () => void;
  note?: ToastNote;
  /** Milliseconds before it goes away on its own. */
  ttl: number;
}

interface ToastInput {
  message: string;
  kind?: "bad";
  undo?: () => void;
  note?: ToastNote;
  ttl?: number;
}

interface ToastStore {
  toast: ToastMessage | null;
  show: (toast: ToastInput) => void;
  dismiss: () => void;
}

let nextId = 1;

/**
 * One toast by design: a second message replaces the first rather than stacking,
 * and a decision's Undo must not be buried under a later notice.
 */
export const useToastStore = create<ToastStore>((set) => ({
  toast: null,
  show: (toast) =>
    set({
      toast: {
        ...toast,
        id: nextId++,
        // A note needs time to be typed; a plain confirmation does not.
        ttl: toast.ttl ?? (toast.note ? 25_000 : 7_000),
      },
    }),
  dismiss: () => set({ toast: null }),
}));
