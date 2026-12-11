import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreateProjectInput, UpdateProjectInput } from "@dms/shared";
import { api } from "../api/client";
import { queryKeys, type ProjectListParams } from "../lib/query";

export function useProjectsQuery(params?: ProjectListParams) {
  return useQuery({
    queryKey: queryKeys.projects(params),
    queryFn: () => api.projects.list(params),
  });
}

export function useProjectQuery(id: string) {
  return useQuery({
    queryKey: ["projects", "detail", id] as const,
    queryFn: () => api.projects.get(id),
    enabled: Boolean(id),
  });
}

export function useProjectTimelineQuery(id: string) {
  return useQuery({
    queryKey: ["projects", "timeline", id] as const,
    queryFn: () => api.projects.timeline(id),
    enabled: Boolean(id),
  });
}

export function useCreateProjectMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateProjectInput) => api.projects.create(body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}

export function useUpdateProjectMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      patch: UpdateProjectInput;
    }) => api.projects.update(id, patch),
    onSuccess: (updated) => {
      queryClient.setQueryData(["projects", "detail", updated.id], updated);
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}
