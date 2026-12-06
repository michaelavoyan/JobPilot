import { useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client.ts";
import { keys } from "../state/queries.ts";
import { useResultsStore } from "../state/results.ts";

/**
 * Profile writes all invalidate the same read. They share a mutation key so a
 * step can disable its controls while any change is in flight, instead of the
 * page tracking a "busy" boolean by hand.
 */
function useProfileMutation<TVariables, TResult>(
  mutationFn: (variables: TVariables) => Promise<TResult>,
  onSuccess?: () => void,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: ["profile"],
    mutationFn,
    onSuccess: () => {
      onSuccess?.();
      void queryClient.invalidateQueries({ queryKey: keys.state });
    },
  });
}

export function useCvUpload() {
  const controller = useRef<AbortController | null>(null);
  // The scores on screen were computed from the previous CV.
  const mutation = useProfileMutation(
    (file: File) => {
      controller.current = new AbortController();
      return api.uploadCv(file, controller.current.signal);
    },
    () => useResultsStore.getState().mark(),
  );
  return { mutation, cancel: () => controller.current?.abort() };
}

export function useFieldChange() {
  return useProfileMutation((input: { field: string; also: string[] }) =>
    api.setField(input.field, input.also),
  );
}

export function useMarketChange() {
  return useProfileMutation((market: string) => api.setMarket(market));
}

export function useInterestsSave() {
  return useProfileMutation((interests: string[]) => api.setInterests(interests));
}
