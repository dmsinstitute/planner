import { useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type {
  CreateNoteInput,
  CreateNotebookInput,
  CreateNoteSectionInput,
  CreateNoteTagInput,
  Note,
  UpdateNoteInput,
  UpdateNotebookInput,
  UpdateNoteSectionInput,
} from "@dms/shared";
import { noteSearchText } from "@dms/shared";
import { api, type NoteDetail } from "../api/client";
import {
  compactNoteListParams,
  queryKeys,
  type NoteListParams,
} from "../lib/query";

const NOTES_STALE_MS = 60_000;

/** List rows keep a short preview — never re-inject full board JSON into caches. */
function listRowFromNote(updated: Note, prev?: Note): Note {
  if (updated.contentFormat === "canvas") {
    return {
      ...updated,
      content: noteSearchText(updated.content, "canvas").slice(0, 240),
    };
  }
  const keepPreview =
    prev &&
    prev.contentFormat === "excalidraw" &&
    updated.contentFormat === "excalidraw" &&
    updated.content.length > 400;
  return {
    ...updated,
    content: keepPreview
      ? prev!.content
      : updated.contentFormat === "excalidraw" && updated.content.length > 400
        ? ""
        : updated.content.length > 240
          ? updated.content.slice(0, 240)
          : updated.content,
  };
}

function listParamsFromKey(key: QueryKey): NoteListParams | null {
  if (!Array.isArray(key) || key[0] !== "notes") return null;
  if (key[1] === "detail") return null;
  if (key[1] && typeof key[1] === "object") {
    return compactNoteListParams(key[1] as NoteListParams);
  }
  return {};
}

function noteMatchesListParams(note: Note, params: NoteListParams): boolean {
  if (params.archived === true) {
    if (!note.archived) return false;
  } else if (params.archived !== "all" && note.archived) {
    return false;
  }
  if (params.pinned && !note.pinned) return false;
  if (params.projectId && note.projectId !== params.projectId) return false;
  if (params.folderId && note.folderId !== params.folderId) return false;
  if (params.notebookId && note.notebookId !== params.notebookId) return false;
  if (params.sectionId && note.sectionId !== params.sectionId) return false;
  return true;
}

function patchNotesCaches(
  qc: ReturnType<typeof useQueryClient>,
  id: string,
  updated: Note,
) {
  qc.setQueryData(queryKeys.note(id), (old: NoteDetail | undefined) => {
    if (!old) return old;
    return { ...old, note: { ...old.note, ...updated } };
  });

  const lists = qc.getQueriesData<Note[]>({ queryKey: ["notes"] });
  for (const [key, data] of lists) {
    if (!Array.isArray(data)) continue;
    const params = listParamsFromKey(key);
    if (params == null) continue;

    const prev = data.find((n) => n.id === id);
    const row = listRowFromNote(updated, prev);
    const belongs = noteMatchesListParams(updated, params);
    const fuzzy = Boolean(params.q || params.tagId);

    if (fuzzy) {
      qc.setQueryData(
        key,
        data
          .map((n) => (n.id === id ? row : n))
          .filter((n) => n.id !== id || belongs),
      );
      continue;
    }

    const without = data.filter((n) => n.id !== id);
    if (!belongs) {
      if (without.length !== data.length) qc.setQueryData(key, without);
      continue;
    }
    if (prev) {
      qc.setQueryData(
        key,
        data.map((n) => (n.id === id ? row : n)),
      );
    } else {
      qc.setQueryData(key, [row, ...without]);
    }
  }
}

function bodyTouchesStructure(body: UpdateNoteInput): boolean {
  return (
    body.folderId !== undefined ||
    body.notebookId !== undefined ||
    body.sectionId !== undefined ||
    body.archived !== undefined ||
    body.pinned !== undefined ||
    body.tagIds !== undefined ||
    body.projectId !== undefined ||
    body.sortOrder !== undefined
  );
}

export function useNotesQuery(
  params?: NoteListParams,
  options?: { enabled?: boolean },
) {
  const compact = compactNoteListParams(params);
  return useQuery({
    queryKey: queryKeys.notes(compact),
    queryFn: () => api.notes.list(compact),
    staleTime: NOTES_STALE_MS,
    enabled: options?.enabled ?? true,
  });
}

export function useNoteQuery(noteId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.note(noteId),
    queryFn: () => api.notes.get(noteId!),
    enabled: Boolean(noteId),
    staleTime: NOTES_STALE_MS,
    refetchOnWindowFocus: false,
  });
}

export function useNotebooksQuery() {
  return useQuery({
    queryKey: queryKeys.notebooks,
    queryFn: () => api.notebooks.list(),
    staleTime: NOTES_STALE_MS,
  });
}

export function useNoteTagsQuery() {
  return useQuery({
    queryKey: queryKeys.noteTags,
    queryFn: () => api.noteTags.list(),
    staleTime: NOTES_STALE_MS,
  });
}

export function useNoteSectionsQuery(notebookId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.noteSections(notebookId),
    queryFn: () =>
      notebookId
        ? api.notebooks.sections(notebookId)
        : api.noteSections.list(),
    enabled: Boolean(notebookId),
    staleTime: NOTES_STALE_MS,
  });
}

export function useNoteMutations() {
  const qc = useQueryClient();
  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ["notes"] });
    void qc.invalidateQueries({ queryKey: ["notebooks"] });
    void qc.invalidateQueries({ queryKey: ["noteSections"] });
    void qc.invalidateQueries({ queryKey: ["noteTags"] });
  };

  const createNote = useMutation({
    mutationFn: (body: CreateNoteInput) => api.notes.create(body),
    onSuccess: invalidateAll,
  });
  const updateNote = useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateNoteInput }) =>
      api.notes.update(id, body),
    onSuccess: async (updated, { id, body }) => {
      const structure = bodyTouchesStructure(body);
      if (structure) {
        // Drop in-flight lists so a pre-move response can't put the page back.
        await qc.cancelQueries({ queryKey: ["notes"] });
      }
      patchNotesCaches(qc, id, updated);
      if (structure) {
        void qc.invalidateQueries({ queryKey: ["notes"] });
      }
    },
  });
  const removeNote = useMutation({
    mutationFn: (id: string) => api.notes.remove(id),
    onSuccess: invalidateAll,
  });
  const createNotebook = useMutation({
    mutationFn: (body: CreateNotebookInput) => api.notebooks.create(body),
    onSuccess: invalidateAll,
  });
  const updateNotebook = useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateNotebookInput }) =>
      api.notebooks.update(id, body),
    onSuccess: invalidateAll,
  });
  const removeNotebook = useMutation({
    mutationFn: (id: string) => api.notebooks.remove(id),
    onSuccess: invalidateAll,
  });
  const createSection = useMutation({
    mutationFn: (body: CreateNoteSectionInput) => api.noteSections.create(body),
    onSuccess: invalidateAll,
  });
  const updateSection = useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string;
      body: UpdateNoteSectionInput;
    }) => api.noteSections.update(id, body),
    onSuccess: invalidateAll,
  });
  const removeSection = useMutation({
    mutationFn: (id: string) => api.noteSections.remove(id),
    onSuccess: invalidateAll,
  });
  const createTag = useMutation({
    mutationFn: (body: CreateNoteTagInput) => api.noteTags.create(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["noteTags"] });
    },
  });
  const addNoteTag = useMutation({
    mutationFn: ({ noteId, tagId }: { noteId: string; tagId: string }) =>
      api.notes.addTag(noteId, tagId),
    onSuccess: (_data, { noteId }) => {
      void qc.invalidateQueries({ queryKey: queryKeys.note(noteId) });
      void qc.invalidateQueries({ queryKey: ["noteTags"] });
    },
  });
  const removeNoteTag = useMutation({
    mutationFn: ({ noteId, tagId }: { noteId: string; tagId: string }) =>
      api.notes.removeTag(noteId, tagId),
    onSuccess: (_data, { noteId }) => {
      void qc.invalidateQueries({ queryKey: queryKeys.note(noteId) });
      void qc.invalidateQueries({ queryKey: ["noteTags"] });
    },
  });

  return {
    createNote,
    updateNote,
    removeNote,
    createNotebook,
    updateNotebook,
    removeNotebook,
    createSection,
    updateSection,
    removeSection,
    createTag,
    addNoteTag,
    removeNoteTag,
  };
}
