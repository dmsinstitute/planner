import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import type {
  CreatePlanningBlockInput,
  PlanningBlock,
  UpdatePlanningBlockInput,
} from "@dms/shared";
import { api } from "../api/client";
import {
  queryKeys,
  type PlanningBlockListParams,
} from "../lib/query";

function patchBlockLists(
  queryClient: ReturnType<typeof useQueryClient>,
  updater: (blocks: PlanningBlock[]) => PlanningBlock[],
) {
  const entries = queryClient.getQueriesData<PlanningBlock[]>({
    queryKey: ["planningBlocks"],
  });
  for (const [key, data] of entries) {
    if (!data) continue;
    queryClient.setQueryData(key, updater(data));
  }
}

function restoreBlockLists(
  queryClient: ReturnType<typeof useQueryClient>,
  snapshots: [QueryKey, PlanningBlock[] | undefined][],
) {
  for (const [key, data] of snapshots) {
    queryClient.setQueryData(key, data);
  }
}

export function usePlanningBlocksQuery(params?: PlanningBlockListParams) {
  return useQuery({
    queryKey: queryKeys.planningBlocks(params),
    queryFn: () => api.planningBlocks.list(params),
    enabled: Boolean(params?.start && params?.end) || Boolean(params?.taskId),
  });
}

export function useCreatePlanningBlockMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreatePlanningBlockInput) =>
      api.planningBlocks.create(body),
    onMutate: async (body) => {
      await queryClient.cancelQueries({ queryKey: ["planningBlocks"] });
      await queryClient.cancelQueries({ queryKey: ["tasks"] });
      const previousBlocks = queryClient.getQueriesData<PlanningBlock[]>({
        queryKey: ["planningBlocks"],
      });
      const now = new Date().toISOString();
      const optimistic: PlanningBlock = {
        id: `optimistic-${crypto.randomUUID()}`,
        userId: "",
        taskId: body.taskId,
        calendarId: body.calendarId,
        startTime: body.startTime,
        endTime: body.endTime,
        externalEventId: null,
        status: "scheduled",
        createdAt: now,
        updatedAt: now,
      };
      patchBlockLists(queryClient, (blocks) => [...blocks, optimistic]);
      return { previousBlocks };
    },
    onError: (_err, _body, ctx) => {
      if (ctx?.previousBlocks)
        restoreBlockLists(queryClient, ctx.previousBlocks);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["planningBlocks"] });
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}

export function useUpdatePlanningBlockMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string;
      body: UpdatePlanningBlockInput;
    }) => api.planningBlocks.update(id, body),
    onMutate: async ({ id, body }) => {
      await queryClient.cancelQueries({ queryKey: ["planningBlocks"] });
      const previousBlocks = queryClient.getQueriesData<PlanningBlock[]>({
        queryKey: ["planningBlocks"],
      });
      patchBlockLists(queryClient, (blocks) =>
        blocks.map((b) => (b.id === id ? { ...b, ...body } : b)),
      );
      return { previousBlocks };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previousBlocks)
        restoreBlockLists(queryClient, ctx.previousBlocks);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["planningBlocks"] });
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}

export function useCompletePlanningBlockMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.planningBlocks.complete(id),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ["planningBlocks"] });
      await queryClient.cancelQueries({ queryKey: ["tasks"] });
      const previousBlocks = queryClient.getQueriesData<PlanningBlock[]>({
        queryKey: ["planningBlocks"],
      });
      patchBlockLists(queryClient, (blocks) =>
        blocks.map((b) =>
          b.id === id ? { ...b, status: "completed" as const } : b,
        ),
      );
      return { previousBlocks };
    },
    onError: (_err, _id, ctx) => {
      if (ctx?.previousBlocks)
        restoreBlockLists(queryClient, ctx.previousBlocks);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["planningBlocks"] });
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}

export function useRemovePlanningBlockMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.planningBlocks.remove(id),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ["planningBlocks"] });
      await queryClient.cancelQueries({ queryKey: ["tasks"] });
      const previousBlocks = queryClient.getQueriesData<PlanningBlock[]>({
        queryKey: ["planningBlocks"],
      });
      patchBlockLists(queryClient, (blocks) =>
        blocks.filter((b) => b.id !== id),
      );
      return { previousBlocks };
    },
    onError: (_err, _id, ctx) => {
      if (ctx?.previousBlocks)
        restoreBlockLists(queryClient, ctx.previousBlocks);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["planningBlocks"] });
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}
