import { QueryClient } from "@tanstack/react-query";
import type { SmartListId } from "@dms/shared";

export type TaskListParams = {
  list?: SmartListId;
  folderId?: string;
  projectId?: string;
  contextId?: string;
  parentTaskId?: string;
  includeSubtasks?: boolean;
  q?: string;
  includeDescendants?: boolean;
  trash?: boolean;
};

export type DateRangeParams = {
  start?: string;
  end?: string;
};

export type EventListParams = DateRangeParams & {
  calendarId?: string;
  trash?: boolean;
};

export type PlanningBlockListParams = DateRangeParams & {
  taskId?: string;
};

export type ProjectListParams = {
  folderId?: string;
  contextId?: string;
  archived?: "all" | boolean;
  q?: string;
};

export type NoteListParams = {
  projectId?: string;
  folderId?: string;
  notebookId?: string;
  sectionId?: string;
  tagId?: string;
  q?: string;
  archived?: "all" | boolean;
  pinned?: boolean;
  includeDescendants?: boolean;
};

/** Drop undefined flags so list keys don't collide with the unfiltered query. */
export function compactNoteListParams(
  params?: NoteListParams,
): NoteListParams {
  if (!params) return {};
  const out: NoteListParams = {};
  if (params.projectId) out.projectId = params.projectId;
  if (params.folderId) out.folderId = params.folderId;
  if (params.notebookId) out.notebookId = params.notebookId;
  if (params.sectionId) out.sectionId = params.sectionId;
  if (params.tagId) out.tagId = params.tagId;
  if (params.q) out.q = params.q;
  if (params.archived !== undefined) out.archived = params.archived;
  if (params.pinned) out.pinned = params.pinned;
  if (params.includeDescendants !== undefined) {
    out.includeDescendants = params.includeDescendants;
  }
  return out;
}

/** Stable query keys for the web app cache. */
export const queryKeys = {
  tasks: (params?: TaskListParams) => ["tasks", params ?? {}] as const,
  folders: (kind?: string) =>
    kind ? (["folders", kind] as const) : (["folders"] as const),
  projects: (params?: ProjectListParams) =>
    ["projects", params ?? {}] as const,
  notes: (params?: NoteListParams) =>
    ["notes", compactNoteListParams(params)] as const,
  note: (id: string | undefined) => ["notes", "detail", id] as const,
  notebooks: ["notebooks"] as const,
  contexts: ["contexts"] as const,
  noteTags: ["noteTags"] as const,
  noteSections: (notebookId?: string) =>
    ["noteSections", notebookId ?? "all"] as const,
  calendars: ["calendars"] as const,
  events: (params?: EventListParams) => ["events", params ?? {}] as const,
  planningBlocks: (params?: PlanningBlockListParams) =>
    ["planningBlocks", params ?? {}] as const,
  settings: ["settings"] as const,
};

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: true,
      },
    },
  });
}
