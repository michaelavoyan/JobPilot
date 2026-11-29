import { create } from "zustand";
import type { RunSummary } from "../../shared/api.ts";

export type RunStatus = "idle" | "running" | "failed";

interface RunStore {
  status: RunStatus;
  /** The start label, then the last log line, then the outcome. */
  label: string;
  summary: RunSummary | null;
  /** A failed connection or a non-zero exit, for the status line's styling. */
  kind: "bad" | null;
  start: (label: string) => void;
  log: (line: string) => void;
  finish: (message: string, summary: RunSummary | null, bad?: boolean) => void;
  fail: (message: string) => void;
}

/**
 * One run at a time, and its state belongs to the session rather than to a
 * query: a stream has a lifecycle, a single consumer and no cache.
 */
export const useRunStore = create<RunStore>((set) => ({
  status: "idle",
  label: "",
  summary: null,
  kind: null,
  start: (label) => set({ status: "running", label, summary: null, kind: null }),
  log: (line) => set({ label: line }),
  finish: (message, summary, bad = false) =>
    set({ status: "idle", label: message, summary, kind: bad ? "bad" : null }),
  fail: (message) => set({ status: "failed", label: message, summary: null, kind: "bad" }),
}));
