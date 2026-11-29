import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client.ts";
import { keys } from "../state/queries.ts";
import { useToastStore } from "../state/toast.ts";

export function useLearning() {
  return useQuery({
    queryKey: keys.learning,
    queryFn: api.getLearning,
  });
}

export function useConstraint() {
  const queryClient = useQueryClient();
  const show = useToastStore((state) => state.show);

  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: "confirmed" | "rejected" }) =>
      api.setConstraint(id, status),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: keys.learning }),
    onError: () =>
      show({ message: "Could not save that change. Try again.", kind: "bad" }),
  });
}
