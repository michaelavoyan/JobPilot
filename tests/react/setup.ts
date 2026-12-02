import { afterEach, beforeEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import { useFilterStore } from "../../src/ui/state/filter.ts";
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
  vi.unstubAllGlobals();
  // The toast store outlives a render; a leftover message would leak forward.
  useToastStore.getState().dismiss();
  useFilterStore.getState().setMin(65);
  useRunStore.setState({ status: "idle", label: "", summary: null, kind: null });
  localStorage.clear();
  useOnboardingStore.setState({ show: false });
});
