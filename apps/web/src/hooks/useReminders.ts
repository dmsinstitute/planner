import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreateReminderInput, UpdateReminderInput } from "@dms/shared";
import { api } from "../api/client";

export function useRemindersQuery(upcoming = false) {
  return useQuery({
    queryKey: ["reminders", { upcoming }] as const,
    queryFn: () => api.reminders.list({ upcoming }),
  });
}

export function useCreateReminderMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateReminderInput) => api.reminders.create(body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["reminders"] });
    },
  });
}

export function useUpdateReminderMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateReminderInput }) =>
      api.reminders.update(id, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["reminders"] });
    },
  });
}

export function useRemoveReminderMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.reminders.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["reminders"] });
    },
  });
}
