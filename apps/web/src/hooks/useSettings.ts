import { useQuery } from "@tanstack/react-query";
import {
  DEFAULT_ESTIMATED_MINUTES,
  DEFAULT_MAX_FOLDER_DEPTH,
  DEFAULT_TASK_ESTIMATE_PRESETS,
  normalizeTaskEstimatePresets,
} from "@dms/shared";
import { api } from "../api/client";
import { queryKeys } from "../lib/query";

export function useSettingsQuery() {
  return useQuery({
    queryKey: queryKeys.settings,
    queryFn: () => api.settings.get(),
    staleTime: 60_000,
  });
}

export function useMaxFolderDepth() {
  const { data } = useSettingsQuery();
  return data?.maxFolderDepth ?? DEFAULT_MAX_FOLDER_DEPTH;
}

export function useDefaultEstimatedMinutes() {
  const { data } = useSettingsQuery();
  return data?.defaultEstimatedMinutes ?? DEFAULT_ESTIMATED_MINUTES;
}

export function useTaskEstimatePresets(): number[] {
  const { data } = useSettingsQuery();
  const raw = data?.taskEstimatePresets;
  if (!raw) return [...DEFAULT_TASK_ESTIMATE_PRESETS];
  return normalizeTaskEstimatePresets(raw);
}
