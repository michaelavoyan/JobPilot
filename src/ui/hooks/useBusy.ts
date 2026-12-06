import { useIsMutating } from "@tanstack/react-query";
import { useRunStore } from "../state/run.ts";

/**
 * A run and a profile write are exclusive: the engine rewrites the profile and
 * the plan, and a run scores against them. Every input that feeds either one
 * disables itself from this single answer, instead of each rejecting an edit
 * after the fact.
 */
export function useBusy(): boolean {
  const running = useRunStore((state) => state.status === "running");
  const writing = useIsMutating({ mutationKey: ["profile"] }) > 0;
  return running || writing;
}
