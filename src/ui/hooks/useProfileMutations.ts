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
  // The scores on screen were computed from the previous CV.
  return useProfileMutation(
    (file: File) => api.uploadCv(file),
    () => useResultsStore.getState().mark(),
  );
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
