import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CreateFolderInput,
  Folder,
  FolderKind,
  UpdateFolderInput,
} from "@dms/shared";
import { api } from "../api/client";
import { queryKeys } from "../lib/query";

export function useFoldersQuery(kind?: FolderKind) {
  return useQuery({
    queryKey: queryKeys.folders(kind),
    queryFn: () => api.folders.list(kind ? { kind } : undefined),
  });
}

export function useCreateFolderMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateFolderInput) => api.folders.create(body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["folders"] });
    },
  });
}

export function useUpdateFolderMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateFolderInput }) =>
      api.folders.update(id, body),
    onMutate: async ({ id, body }) => {
      await queryClient.cancelQueries({ queryKey: ["folders"] });
      const previous = queryClient.getQueriesData<Folder[]>({
        queryKey: ["folders"],
      });
      for (const [key, data] of previous) {
        if (!data) continue;
        queryClient.setQueryData(
          key,
          data.map((f) => (f.id === id ? { ...f, ...body } : f)),
        );
      }
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (!ctx?.previous) return;
      for (const [key, data] of ctx.previous) {
        queryClient.setQueryData(key, data);
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["folders"] });
    },
  });
}

export function useRemoveFolderMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.folders.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["folders"] });
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
      void queryClient.invalidateQueries({ queryKey: ["notes"] });
    },
  });
}

export type { Folder };
