import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import { useFilterStore } from "../../src/ui/state/filter.ts";
import { useRunStore } from "../../src/ui/state/run.ts";
import { useToastStore } from "../../src/ui/state/toast.ts";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  // The toast store outlives a render; a leftover message would leak forward.
  useToastStore.getState().dismiss();
  useFilterStore.getState().setMin(65);
  useRunStore.setState({ status: "idle", label: "", summary: null, kind: null });
  localStorage.clear();
});
