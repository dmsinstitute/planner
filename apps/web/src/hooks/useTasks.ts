import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import type { CreateTaskInput, Task, UpdateTaskInput } from "@dms/shared";
import { api } from "../api/client";
import { queryKeys, type TaskListParams } from "../lib/query";

function patchTaskLists(
  queryClient: ReturnType<typeof useQueryClient>,
  updater: (tasks: Task[]) => Task[],
) {
  const entries = queryClient.getQueriesData<Task[]>({
    queryKey: ["tasks"],
  });
  for (const [key, data] of entries) {
    if (!data) continue;
    queryClient.setQueryData(key, updater(data));
  }
}

function restoreTaskLists(
  queryClient: ReturnType<typeof useQueryClient>,
  snapshots: [QueryKey, Task[] | undefined][],
) {
  for (const [key, data] of snapshots) {
    queryClient.setQueryData(key, data);
  }
}

export function useTasksQuery(params?: TaskListParams) {
  return useQuery({
    queryKey: queryKeys.tasks(params),
    queryFn: () => api.tasks.list(params),
  });
}

export function useSubtasksQuery(parentTaskId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.tasks({ parentTaskId }),
    queryFn: () => api.tasks.listSubtasks(parentTaskId!),
    enabled: Boolean(parentTaskId),
  });
}

export function useCreateTaskMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateTaskInput) => api.tasks.create(body),
    onMutate: async (body) => {
      await queryClient.cancelQueries({ queryKey: ["tasks"] });
      const previous = queryClient.getQueriesData<Task[]>({
        queryKey: ["tasks"],
      });
      const now = new Date().toISOString();
      const optimistic: Task = {
        id: `optimistic-${crypto.randomUUID()}`,
        userId: "",
        projectId: body.projectId ?? null,
        folderId: body.folderId ?? null,
        parentTaskId: body.parentTaskId ?? null,
        title: body.title,
        description: body.description ?? body.notes ?? null,
        status: body.status ?? "todo",
        priority: body.priority ?? 3,
        estimatedMinutes: body.estimatedMinutes ?? null,
        actualMinutes: body.actualMinutes ?? 0,
        timerStartedAt: null,
        assigneeUserId: body.assigneeUserId ?? null,
        dueAt: body.dueAt ?? null,
        earliestStart: body.earliestStart ?? null,
        reminderMinutesBefore: body.reminderMinutesBefore ?? null,
        sortOrder: 0,
        archived: false,
        completedAt: null,
        archivedAt: null,
        deletedAt: null,
        source: "manual",
        gateId: null,
        blocker: null,
        nextAction: null,
        acceptance: null,
        evidence: null,
        closedBy: null,
        manualOverride: false,
        manualOverrideReason: null,
        franklinState: null,
        createdAt: now,
        updatedAt: now,
      };
      patchTaskLists(queryClient, (tasks) => [optimistic, ...tasks]);
      return { previous };
    },
    onError: (_err, _body, ctx) => {
      if (ctx?.previous) restoreTaskLists(queryClient, ctx.previous);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}

export function useCompleteTaskMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.tasks.complete(id),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ["tasks"] });
      const previous = queryClient.getQueriesData<Task[]>({
        queryKey: ["tasks"],
      });
      const now = new Date().toISOString();
      patchTaskLists(queryClient, (tasks) =>
        tasks.map((t) =>
          t.id === id
            ? { ...t, status: "completed" as const, completedAt: now }
            : t,
        ),
      );
      return { previous };
    },
    onError: (_err, _id, ctx) => {
      if (ctx?.previous) restoreTaskLists(queryClient, ctx.previous);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
      void queryClient.invalidateQueries({ queryKey: ["planningBlocks"] });
    },
  });
}

export function useReopenTaskMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.tasks.reopen(id),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ["tasks"] });
      const previous = queryClient.getQueriesData<Task[]>({
        queryKey: ["tasks"],
      });
      patchTaskLists(queryClient, (tasks) =>
        tasks.map((t) =>
          t.id === id
            ? { ...t, status: "todo" as const, completedAt: null }
            : t,
        ),
      );
      return { previous };
    },
    onError: (_err, _id, ctx) => {
      if (ctx?.previous) restoreTaskLists(queryClient, ctx.previous);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}

export function useUpdateTaskMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateTaskInput }) =>
      api.tasks.update(id, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}

export function useArchiveTaskMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.tasks.archive(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}

export function useRemoveTaskMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.tasks.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}

/** Toggle complete ↔ reopen with optimistic cache updates. */
export function useToggleTaskCompleteMutation() {
  const complete = useCompleteTaskMutation();
  const reopen = useReopenTaskMutation();
  return {
    mutateAsync: async (task: Task) => {
      if (task.status === "completed") await reopen.mutateAsync(task.id);
      else await complete.mutateAsync(task.id);
    },
    isPending: complete.isPending || reopen.isPending,
  };
}
