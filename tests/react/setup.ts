import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import { useToastStore } from "../../src/ui/state/toast.ts";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  // The toast store outlives a render; a leftover message would leak forward.
  useToastStore.getState().dismiss();
});
