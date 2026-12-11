import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Calendar } from "@dms/shared";
import { api } from "../api/client";
import { queryKeys } from "../lib/query";

export function useCalendarsQuery() {
  return useQuery({
    queryKey: queryKeys.calendars,
    queryFn: () => api.calendars.list(),
  });
}

export function useUpdateCalendarMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string;
      body: Partial<
        Pick<Calendar, "isVisible" | "name" | "color" | "agentPermission">
      >;
    }) => api.calendars.update(id, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.calendars });
    },
  });
}
