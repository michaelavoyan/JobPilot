import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Stage } from "../../shared/api.ts";
import { api } from "../api/client.ts";
import { invalidateAfterDecision, keys } from "../state/queries.ts";
import { useToastStore } from "../state/toast.ts";

/** Every posting the user has labelled, with the stage it reached. */
export function useDecisions() {
  return useQuery({
    queryKey: keys.decisions,
    queryFn: api.getDecisions,
  });
}

function plural(count: number): string {
  return `${count} posting${count === 1 ? "" : "s"}`;
}

export function useRestoreDecision() {
  const queryClient = useQueryClient();
  const show = useToastStore((state) => state.show);

  return useMutation({
    mutationFn: (jobId: string) => api.undo(jobId),
    onError: () =>
      show({ message: "Could not restore that posting. Try again.", kind: "bad" }),
    onSettled: () => invalidateAfterDecision(queryClient),
  });
}

export function useRestoreAll() {
  const queryClient = useQueryClient();
  const show = useToastStore((state) => state.show);

  return useMutation({
    mutationFn: (count: number) => api.undoAll(),
    onSuccess: (_result, count) =>
      show({ message: `Restored ${plural(count)}.` }),
    onError: () =>
      show({ message: "Could not restore the hidden jobs. Try again.", kind: "bad" }),
    onSettled: () => invalidateAfterDecision(queryClient),
  });
}

export function useChangeStage() {
  const queryClient = useQueryClient();
  const show = useToastStore((state) => state.show);

  return useMutation({
    mutationFn: ({ jobId, label }: { jobId: string; label: Stage }) =>
      api.feedback(jobId, label),
    onError: () =>
      show({ message: "Could not change that stage. Try again.", kind: "bad" }),
    onSettled: () => invalidateAfterDecision(queryClient),
  });
}
