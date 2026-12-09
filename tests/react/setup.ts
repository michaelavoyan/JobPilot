import { afterEach, beforeEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import { useOnboardingStore } from "../../src/ui/state/onboarding.ts";
import { useRunStore } from "../../src/ui/state/run.ts";
import { useToastStore } from "../../src/ui/state/toast.ts";

beforeEach(() => {
  // Existing UI tests are not about the first-open wizard; the onboarding
  // tests clear this themselves.
  localStorage.setItem("jobpilot.onboarded.v1", "1");
});

afterEach(() => {
  cleanup();
  // Matches keeps its band and search in the address; a file shares one.
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
  // The toast store outlives a render; a leftover message would leak forward.
  useToastStore.getState().dismiss();
  useRunStore.setState({ status: "idle", label: "", summary: null, kind: null });
  localStorage.clear();
  useOnboardingStore.setState({ show: false });
});
