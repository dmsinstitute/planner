import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreateEventInput } from "@dms/shared";
import { api } from "../api/client";
import { queryKeys, type EventListParams } from "../lib/query";

export function useEventsQuery(params?: EventListParams) {
  return useQuery({
    queryKey: queryKeys.events(params),
    queryFn: () => api.events.list(params),
    enabled: Boolean(params?.start && params?.end),
    refetchInterval: 20_000,
  });
}

export function useCreateEventMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateEventInput) => api.events.create(body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["events"] });
    },
  });
}

export function useRemoveEventMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.events.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["events"] });
    },
  });
}
