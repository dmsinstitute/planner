import { isLocalMode } from "./session";
import { LocalHttpError } from "./local/error";
import { ensureLocalSeeded } from "./local/seed";
import { handleLocal } from "./local/router";
import type {
  AnalyticsSummary,
  Calendar,
  CalendarEvent,
  Context,
  CreateContextInput,
  CreateEventInput,
  CreateFlashcardDeckInput,
  CreateFlashcardInput,
  CreateFolderInput,
  CreateGoalInput,
  CreateNoteInput,
  CreateNoteTagInput,
  CreateNotebookInput,
  CreateNoteSectionInput,
  NoteTag,
  CreatePlanningBlockInput,
  CreateProjectInput,
  CreateTaskInput,
  Flashcard,
  FlashcardDeck,
  FlashcardLanguage,
  FlashcardReviewGrade,
  Folder,
  Goal,
  GoalProgress,
  Note,
  NoteLink,
  Notebook,
  NoteSection,
  PlanningBlock,
  Project,
  Reminder,
  ReviewFlashcardInput,
  ScheduleSuggestion,
  SchedulingPrefs,
  SearchResult,
  SmartListId,
  SyncFranklinProjectInput,
  Task,
  TaskNoteLink,
  TimeEntry,
  UpdateContextInput,
  UpdateEventInput,
  UpdateFlashcardDeckInput,
  UpdateFlashcardInput,
  UpdateFolderInput,
  UpdateGoalInput,
  UpdateNoteInput,
  UpdateNoteTagInput,
  UpdateNotebookInput,
  UpdateNoteSectionInput,
  UpdatePlanningBlockInput,
  UpdateProjectInput,
  TaskDependency,
  UpdateTaskInput,
  UpdateUserSettingsInput,
  UpdateWorkGoalInput,
  UpdateWorkIntervalInput,
  User,
  UserSettings,
  WorkDashboard,
  WorkDayLog,
  WorkGoal,
  WorkIntervalEdit,
  WorkIntervalView,
  WorkStatus,
  WorkTimesheet,
  WorkTimesheetView,
} from "@dms/shared";

const USER_KEY = "dms_user_id";

export function getUserId(): string | null {
  return localStorage.getItem(USER_KEY);
}

export function setUserId(id: string) {
  localStorage.setItem(USER_KEY, id);
}

export function clearUserId() {
  localStorage.removeItem(USER_KEY);
}

export { isLocalMode, LOCAL_USER_ID } from "./session";

function usesCloudAuth(path: string): boolean {
  return (
    path.startsWith("/auth/login") ||
    path.startsWith("/auth/register") ||
    path.startsWith("/auth/logout")
  );
}

/**
 * Cloud requests authenticate with the HttpOnly session cookie (sent by the
 * browser automatically). The custom header proves the request came from this
 * page (CSRF guard); the user id is never used as a credential.
 */
export const CSRF_HEADERS = { "X-DMS-CSRF": "1" } as const;

/** Fired when the server says the session is gone, so the app can show sign-in. */
export const AUTH_EXPIRED_EVENT = "dms-auth-expired";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (isLocalMode() && !usesCloudAuth(path)) {
    await ensureLocalSeeded();
    const url = new URL(path, "http://local.planner");
    const method = (init?.method ?? "GET").toUpperCase();
    let body: unknown;
    if (typeof init?.body === "string" && init.body) {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = {};
      }
    }
    try {
      return (await handleLocal(method, url.pathname, url.searchParams, body)) as T;
    } catch (err) {
      if (err instanceof LocalHttpError) throw new Error(err.message);
      throw err;
    }
  }

  const headers = new Headers(init?.headers);
  headers.set("Content-Type", "application/json");
  headers.set("X-DMS-CSRF", "1");

  const res = await fetch(path, { ...init, headers, credentials: "same-origin" });
  if (res.status === 401 && !usesCloudAuth(path) && path !== "/auth/me") {
    window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? res.statusText);
  }
  return res.json() as Promise<T>;
}

export type NoteDetail = {
  note: Note;
  outgoing: NoteLink[];
  backlinks: NoteLink[];
  relatedTasks: TaskNoteLink[];
  tags?: NoteTag[];
};

export type KnowledgeGraph = {
  nodes: {
    id: string;
    title: string;
    blurb: string;
    contentFormat: string;
    updatedAt: string;
  }[];
  edges: {
    id: string;
    sourceNoteId: string;
    targetNoteId: string | null;
    targetTitle: string;
    resolved: boolean;
  }[];
  unresolved: {
    id: string;
    sourceNoteId: string;
    sourceTitle: string;
    targetTitle: string;
  }[];
  focusId: string | null;
  stats: {
    notes: number;
    links: number;
    resolved: number;
    unresolved: number;
  };
};

export type FlashcardDeckSummary = FlashcardDeck & {
  cardCount: number;
  dueCount: number;
};

export type FlashcardDueItem = Flashcard & {
  displayFront: string;
  displayBack: string;
  deckName: string;
  effectiveLanguage: FlashcardLanguage;
};

export type ProjectTimeline = {
  project: Project;
  tasks: Task[];
  planningBlocks: PlanningBlock[];
};

export type ProjectProgress = {
  tasksTotal: number;
  tasksCompleted: number;
  percent: number;
};

export type ProjectWithProgress = Project & { progress: ProjectProgress };

export const api = {
  localLogin: () =>
    request<{ user: User; provider: string }>("/auth/local", { method: "POST" }),
  emailLogin: (body: { email: string; password: string }) =>
    request<{ user: User; provider: string }>("/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  emailRegister: (body: { email: string; password: string }) =>
    request<{ user: User; provider: string }>("/auth/register", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  me: () => request<User>("/auth/me"),
  logout: () => request<{ ok: boolean }>("/auth/logout", { method: "POST" }),
  authTokens: {
    list: () =>
      request<
        {
          id: string;
          kind: "web" | "api";
          name: string | null;
          userAgent: string | null;
          createdAt: string;
          lastUsedAt: string;
          expiresAt: string | null;
          current: boolean;
        }[]
      >("/api/auth-tokens"),
    create: (name: string) =>
      request<{ token: string; id: string; name: string }>("/api/auth-tokens", {
        method: "POST",
        body: JSON.stringify({ name }),
      }),
    revoke: (id: string) =>
      request<{ ok: boolean }>(`/api/auth-tokens/${encodeURIComponent(id)}`, { method: "DELETE" }),
    revokeOtherSessions: () =>
      request<{ ok: boolean; revoked: number }>("/api/auth-tokens/revoke-other-sessions", {
        method: "POST",
      }),
  },

  folders: {
    list: (params?: { kind?: "task" | "note" | "learn" }) => {
      const sp = new URLSearchParams();
      if (params?.kind) sp.set("kind", params.kind);
      const qs = sp.toString();
      return request<Folder[]>(`/api/folders${qs ? `?${qs}` : ""}`);
    },
    create: (body: CreateFolderInput) =>
      request<Folder>("/api/folders", { method: "POST", body: JSON.stringify(body) }),
    update: (id: string, body: UpdateFolderInput) =>
      request<Folder>(`/api/folders/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    remove: (id: string) =>
      request<{ ok: boolean; deletedCount?: number }>(`/api/folders/${id}`, {
        method: "DELETE",
      }),
  },

  settings: {
    get: () => request<UserSettings>("/api/settings"),
    update: (body: UpdateUserSettingsInput) =>
      request<UserSettings>("/api/settings", {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
  },

  dependencies: {
    list: (params?: { projectId?: string }) => {
      const sp = new URLSearchParams();
      if (params?.projectId) sp.set("projectId", params.projectId);
      const qs = sp.toString();
      return request<TaskDependency[]>(
        `/api/dependencies${qs ? `?${qs}` : ""}`,
      );
    },
    create: (body: { predecessorId: string; successorId: string }) =>
      request<TaskDependency>("/api/dependencies", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/dependencies/${id}`, {
        method: "DELETE",
      }),
  },

  projects: {
    list: (params?: {
      folderId?: string;
      contextId?: string;
      archived?: "all" | boolean;
      q?: string;
    }) => {
      const sp = new URLSearchParams();
      if (params?.folderId) sp.set("folderId", params.folderId);
      if (params?.contextId) sp.set("contextId", params.contextId);
      if (params?.q) sp.set("q", params.q);
      if (params?.archived === "all") sp.set("archived", "all");
      else if (params?.archived === true) sp.set("archived", "1");
      const qs = sp.toString();
      return request<ProjectWithProgress[]>(`/api/projects${qs ? `?${qs}` : ""}`);
    },
    get: (id: string) => request<Project>(`/api/projects/${id}`),
    timeline: (id: string) =>
      request<ProjectTimeline>(`/api/projects/${id}/timeline`),
    create: (body: CreateProjectInput) =>
      request<Project>("/api/projects", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    update: (id: string, body: UpdateProjectInput) =>
      request<Project>(`/api/projects/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    archive: (id: string) =>
      request<Project>(`/api/projects/${id}/archive`, { method: "POST" }),
    complete: (id: string) =>
      request<Project>(`/api/projects/${id}/complete`, { method: "POST" }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/projects/${id}`, { method: "DELETE" }),
    franklin: (id: string) =>
      request<{
        project: Project;
        generated: Task[];
        manual: Task[];
        machineComplete: boolean;
      }>(`/api/projects/${id}/franklin`),
    franklinSync: (id: string, body?: SyncFranklinProjectInput) =>
      request<{
        project: Project;
        created: number;
        updated: number;
        skipped: boolean;
        fabReady: boolean;
        vacuousCount: number;
        openCount: number;
        doneCount: number;
        blockedCount: number;
        digest: string | null;
        machineComplete: boolean;
      }>(`/api/projects/${id}/franklin/sync`, {
        method: "POST",
        body: JSON.stringify(body ?? {}),
      }),
  },

  notes: {
    list: (params?: {
      projectId?: string;
      folderId?: string;
      notebookId?: string;
      sectionId?: string;
      tagId?: string;
      q?: string;
      archived?: "all" | boolean;
      pinned?: boolean;
      includeDescendants?: boolean;
      /** Default API behaviour is summary (no board JSON). Pass "full" only if needed. */
      fields?: "summary" | "full";
    }) => {
      const sp = new URLSearchParams();
      if (params?.projectId) sp.set("projectId", params.projectId);
      if (params?.folderId) sp.set("folderId", params.folderId);
      if (params?.notebookId) sp.set("notebookId", params.notebookId);
      if (params?.sectionId) sp.set("sectionId", params.sectionId);
      if (params?.tagId) sp.set("tagId", params.tagId);
      if (params?.q) sp.set("q", params.q);
      if (params?.pinned) sp.set("pinned", "1");
      if (params?.includeDescendants === false) sp.set("includeDescendants", "0");
      if (params?.archived === "all") sp.set("archived", "all");
      else if (params?.archived === true) sp.set("archived", "1");
      if (params?.fields === "full") sp.set("fields", "full");
      const qs = sp.toString();
      return request<Note[]>(`/api/notes${qs ? `?${qs}` : ""}`);
    },
    get: (id: string) => request<NoteDetail>(`/api/notes/${id}`),
    create: (body: CreateNoteInput) =>
      request<Note>("/api/notes", { method: "POST", body: JSON.stringify(body) }),
    update: (id: string, body: UpdateNoteInput) =>
      request<Note>(`/api/notes/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/notes/${id}`, { method: "DELETE" }),
    linkTask: (noteId: string, taskId: string) =>
      request<TaskNoteLink>(`/api/notes/${noteId}/link-task`, {
        method: "POST",
        body: JSON.stringify({ taskId }),
      }),
    unlinkTask: (noteId: string, taskId: string) =>
      request<{ ok: boolean }>(`/api/notes/${noteId}/link-task/${taskId}`, {
        method: "DELETE",
      }),
    addTag: (noteId: string, tagId: string) =>
      request<{ link: { id: string }; tag: NoteTag }>(
        `/api/notes/${noteId}/tags/${tagId}`,
        { method: "POST" },
      ),
    removeTag: (noteId: string, tagId: string) =>
      request<{ ok: boolean }>(`/api/notes/${noteId}/tags/${tagId}`, {
        method: "DELETE",
      }),
  },

  noteTags: {
    list: () => request<NoteTag[]>("/api/note-tags"),
    create: (body: CreateNoteTagInput) =>
      request<NoteTag>("/api/note-tags", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    update: (id: string, body: UpdateNoteTagInput) =>
      request<NoteTag>(`/api/note-tags/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/note-tags/${id}`, { method: "DELETE" }),
  },

  notebooks: {
    list: (params?: { archived?: "all" | boolean }) => {
      const sp = new URLSearchParams();
      if (params?.archived === "all") sp.set("archived", "all");
      else if (params?.archived === true) sp.set("archived", "1");
      const qs = sp.toString();
      return request<Notebook[]>(`/api/notebooks${qs ? `?${qs}` : ""}`);
    },
    create: (body: CreateNotebookInput) =>
      request<{ notebook: Notebook; section: NoteSection }>("/api/notebooks", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    update: (id: string, body: UpdateNotebookInput) =>
      request<Notebook>(`/api/notebooks/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/notebooks/${id}`, { method: "DELETE" }),
    sections: (notebookId: string) =>
      request<NoteSection[]>(`/api/notebooks/${notebookId}/sections`),
  },

  noteSections: {
    list: (params?: { notebookId?: string }) => {
      const sp = new URLSearchParams();
      if (params?.notebookId) sp.set("notebookId", params.notebookId);
      const qs = sp.toString();
      return request<NoteSection[]>(
        `/api/note-sections${qs ? `?${qs}` : ""}`,
      );
    },
    create: (body: CreateNoteSectionInput) =>
      request<NoteSection>("/api/note-sections", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    update: (id: string, body: UpdateNoteSectionInput) =>
      request<NoteSection>(`/api/note-sections/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    remove: (id: string) =>
      request<{ ok: boolean; movedToSectionId?: string }>(
        `/api/note-sections/${id}`,
        { method: "DELETE" },
      ),
  },

  search: {
    query: (q: string) =>
      request<SearchResult[]>(`/api/search?q=${encodeURIComponent(q)}`),
  },

  knowledge: {
    graph: (params?: { focus?: string }) => {
      const sp = new URLSearchParams();
      if (params?.focus) sp.set("focus", params.focus);
      const qs = sp.toString();
      return request<KnowledgeGraph>(
        `/api/knowledge/graph${qs ? `?${qs}` : ""}`,
      );
    },
    define: (body: {
      term: string;
      definition?: string;
      folderId?: string | null;
      sourceNoteId?: string;
    }) =>
      request<{ note: Note; created: boolean; wiki: string }>(
        "/api/knowledge/define",
        { method: "POST", body: JSON.stringify(body) },
      ),
    relate: (body: {
      fromNoteId: string;
      toTitle: string;
      label?: string;
    }) =>
      request<{
        target: Note;
        created: boolean;
        wiki: string;
        insertion: string;
      }>("/api/knowledge/relate", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    suggest: (q?: string) =>
      request<{ id: string; title: string }[]>(
        `/api/knowledge/suggest${q ? `?q=${encodeURIComponent(q)}` : ""}`,
      ),
  },

  flashcards: {
    stats: () =>
      request<{ due: number; total: number; decks: number }>(
        "/api/flashcards/stats",
      ),
    listDecks: () =>
      request<FlashcardDeckSummary[]>("/api/flashcards/decks"),
    createDeck: (body: CreateFlashcardDeckInput) =>
      request<FlashcardDeck>("/api/flashcards/decks", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    updateDeck: (id: string, body: UpdateFlashcardDeckInput) =>
      request<FlashcardDeck>(`/api/flashcards/decks/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    removeDeck: (id: string) =>
      request<{ ok: boolean }>(`/api/flashcards/decks/${id}`, {
        method: "DELETE",
      }),
    listCards: (params?: { deckId?: string; noteId?: string; due?: boolean }) => {
      const sp = new URLSearchParams();
      if (params?.deckId) sp.set("deckId", params.deckId);
      if (params?.noteId) sp.set("noteId", params.noteId);
      if (params?.due) sp.set("due", "1");
      const qs = sp.toString();
      return request<Flashcard[]>(
        `/api/flashcards/cards${qs ? `?${qs}` : ""}`,
      );
    },
    due: (params?: { deckId?: string; limit?: number }) => {
      const sp = new URLSearchParams();
      if (params?.deckId) sp.set("deckId", params.deckId);
      if (params?.limit) sp.set("limit", String(params.limit));
      const qs = sp.toString();
      return request<FlashcardDueItem[]>(
        `/api/flashcards/due${qs ? `?${qs}` : ""}`,
      );
    },
    createCard: (body: CreateFlashcardInput) =>
      request<Flashcard>("/api/flashcards/cards", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    updateCard: (id: string, body: UpdateFlashcardInput) =>
      request<Flashcard>(`/api/flashcards/cards/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    removeCard: (id: string) =>
      request<{ ok: boolean }>(`/api/flashcards/cards/${id}`, {
        method: "DELETE",
      }),
    review: (id: string, body: ReviewFlashcardInput | { grade: FlashcardReviewGrade }) =>
      request<Flashcard>(`/api/flashcards/cards/${id}/review`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    tts: (body: {
      text: string;
      language: FlashcardLanguage;
      rate?: number;
    }) =>
      request<{
        provider: "google" | "translate";
        mimeType: string;
        audioContent: string;
      }>("/api/flashcards/tts", {
        method: "POST",
        body: JSON.stringify(body),
      }),
  },

  goals: {
    list: (params?: {
      archived?: "all" | boolean;
      contextId?: string;
    }) => {
      const sp = new URLSearchParams();
      if (params?.archived === "all") sp.set("archived", "all");
      else if (params?.archived === true) sp.set("archived", "1");
      if (params?.contextId) sp.set("contextId", params.contextId);
      const qs = sp.toString();
      return request<Array<Goal & { progress: GoalProgress }>>(
        `/api/goals${qs ? `?${qs}` : ""}`,
      );
    },
    get: (id: string) =>
      request<Goal & { projects: Project[]; progress: GoalProgress }>(
        `/api/goals/${id}`,
      ),
    create: (body: CreateGoalInput) =>
      request<Goal & { progress: GoalProgress }>("/api/goals", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    update: (id: string, body: UpdateGoalInput) =>
      request<Goal & { progress: GoalProgress }>(`/api/goals/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/goals/${id}`, { method: "DELETE" }),
  },

  contexts: {
    list: (params?: { archived?: "all" | boolean }) => {
      const sp = new URLSearchParams();
      if (params?.archived === "all") sp.set("archived", "all");
      else if (params?.archived === true) sp.set("archived", "1");
      const qs = sp.toString();
      return request<Context[]>(`/api/contexts${qs ? `?${qs}` : ""}`);
    },
    get: (id: string) => request<Context>(`/api/contexts/${id}`),
    create: (body: CreateContextInput) =>
      request<Context>("/api/contexts", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    update: (id: string, body: UpdateContextInput) =>
      request<Context>(`/api/contexts/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/contexts/${id}`, { method: "DELETE" }),
  },

  time: {
    summary: () =>
      request<
        Array<{
          taskId: string;
          title: string;
          status: string;
          estimatedMinutes: number | null;
          actualMinutes: number;
          timerStartedAt: string | null;
          runningMinutes: number;
        }>
      >("/api/time/summary"),
    entries: (params?: { taskId?: string }) => {
      const sp = new URLSearchParams();
      if (params?.taskId) sp.set("taskId", params.taskId);
      const qs = sp.toString();
      return request<
        Array<
          TimeEntry & {
            taskTitle: string;
            projectId: string | null;
            projectName: string | null;
          }
        >
      >(`/api/time/entries${qs ? `?${qs}` : ""}`);
    },
    running: () => request<Task[]>("/api/time/running"),
    start: (taskId: string) =>
      request<Task & { alreadyRunning?: boolean }>("/api/time/start", {
        method: "POST",
        body: JSON.stringify({ taskId }),
      }),
    stop: (body?: { taskId?: string; note?: string | null }) =>
      request<{ task: Task; entry: TimeEntry }>("/api/time/stop", {
        method: "POST",
        body: JSON.stringify(body ?? {}),
      }),
    updateEntry: (
      entryId: string,
      body: {
        minutes?: number;
        note?: string | null;
        startedAt?: string;
        endedAt?: string | null;
      },
    ) =>
      request<
        TimeEntry & {
          taskTitle: string;
          projectId: string | null;
          projectName: string | null;
        }
      >(`/api/time/entries/${entryId}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    removeEntry: (entryId: string) =>
      request<{ ok: boolean }>(`/api/time/entries/${entryId}`, {
        method: "DELETE",
      }),
    report: (params?: { groupBy?: "day" | "week" | "project" }) => {
      const sp = new URLSearchParams();
      if (params?.groupBy) sp.set("groupBy", params.groupBy);
      const qs = sp.toString();
      return request<{
        groupBy: "day" | "week" | "project";
        totalMinutes: number;
        rows: Array<{ key: string; label: string; minutes: number }>;
      }>(`/api/time/report${qs ? `?${qs}` : ""}`);
    },
  },

  work: {
    status: () => request<WorkStatus>("/api/work/status"),
    dashboard: () => request<WorkDashboard>("/api/work/dashboard"),
    goal: () => request<WorkGoal>("/api/work/goal"),
    updateGoal: (body: UpdateWorkGoalInput) =>
      request<WorkGoal>("/api/work/goal", {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    start: (body?: { taskId?: string | null; note?: string | null }) =>
      request<WorkStatus>("/api/work/start", {
        method: "POST",
        body: JSON.stringify(body ?? {}),
      }),
    pause: () =>
      request<WorkStatus>("/api/work/pause", { method: "POST" }),
    resume: (body?: { taskId?: string | null }) =>
      request<WorkStatus>("/api/work/resume", {
        method: "POST",
        body: JSON.stringify(body ?? {}),
      }),
    stop: () => request<WorkStatus>("/api/work/stop", { method: "POST" }),
    linkTask: (taskId: string | null, note?: string | null) =>
      request<WorkStatus>("/api/work/link-task", {
        method: "POST",
        body: JSON.stringify({ taskId, note }),
      }),
    log: (from: string, to: string) => {
      const sp = new URLSearchParams({ from, to });
      return request<{ days: WorkDayLog[] }>(`/api/work/log?${sp}`);
    },
    timesheet: (params?: {
      view?: WorkTimesheetView;
      start?: string;
      end?: string;
    }) => {
      const sp = new URLSearchParams();
      if (params?.view) sp.set("view", params.view);
      if (params?.start) sp.set("start", params.start);
      if (params?.end) sp.set("end", params.end);
      const qs = sp.toString();
      return request<WorkTimesheet>(
        `/api/work/timesheet${qs ? `?${qs}` : ""}`,
      );
    },
    addInterval: (body: {
      startTime: string;
      endTime: string;
      taskId?: string | null;
      note?: string | null;
    }) =>
      request<WorkIntervalView>("/api/work/intervals", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    updateInterval: (id: string, body: UpdateWorkIntervalInput) =>
      request<WorkIntervalView>(`/api/work/intervals/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    removeInterval: (id: string) =>
      request<{ ok: boolean }>(`/api/work/intervals/${id}`, {
        method: "DELETE",
      }),
    intervalHistory: (id: string) =>
      request<WorkIntervalEdit[]>(`/api/work/intervals/${id}/history`),
  },

  analytics: {
    summary: (params?: { from?: string; to?: string }) => {
      const sp = new URLSearchParams();
      if (params?.from) sp.set("from", params.from);
      if (params?.to) sp.set("to", params.to);
      const qs = sp.toString();
      return request<AnalyticsSummary>(
        `/api/analytics/summary${qs ? `?${qs}` : ""}`,
      );
    },
  },

  aiScheduling: {
    suggestions: (params?: { days?: number; limit?: number }) => {
      const sp = new URLSearchParams();
      if (params?.days) sp.set("days", String(params.days));
      if (params?.limit) sp.set("limit", String(params.limit));
      const qs = sp.toString();
      return request<{
        suggestions: ScheduleSuggestion[];
        count: number;
        prefs?: SchedulingPrefs;
        heuristic?: boolean;
      }>(`/api/ai-scheduling/suggestions${qs ? `?${qs}` : ""}`);
    },
    prefs: () => request<SchedulingPrefs>("/api/ai-scheduling/prefs"),
    apply: (
      suggestions: Array<{
        taskId: string;
        startTime: string;
        endTime: string;
        calendarId?: string;
      }>,
    ) =>
      request<{
        created: PlanningBlock[];
        count: number;
        blockIds: string[];
        undo: { blockIds: string[] };
      }>("/api/ai-scheduling/apply", {
        method: "POST",
        body: JSON.stringify({ suggestions }),
      }),
    undo: (blockIds: string[]) =>
      request<{ ok: boolean; deleted: number; blockIds: string[] }>(
        "/api/ai-scheduling/undo",
        {
          method: "POST",
          body: JSON.stringify({ blockIds }),
        },
      ),
  },

  collaboration: {
    users: () =>
      request<
        Array<{
          id: string;
          email: string;
          displayName: string;
          avatarUrl?: string | null;
        }>
      >("/api/collaboration/users"),
    members: (projectId: string) =>
      request<{
        projectId: string;
        ownerUserId: string | null;
        shareToken: string | null;
        access?: "owner" | "member";
        members: Array<{
          id: string;
          projectId: string;
          userId: string;
          role: string;
          displayName: string;
          email: string | null;
        }>;
      }>(`/api/collaboration/projects/${projectId}/members`),
    share: (projectId: string) =>
      request<{ projectId: string; shareToken: string; joinPath: string }>(
        `/api/collaboration/projects/${projectId}/share`,
        { method: "POST" },
      ),
    unshare: (projectId: string) =>
      request<{ ok: boolean }>(
        `/api/collaboration/projects/${projectId}/unshare`,
        { method: "POST" },
      ),
    join: (token: string) =>
      request<{
        project: Project;
        member: { id: string; projectId: string; userId: string; role: string };
        alreadyJoined?: boolean;
      }>(`/api/collaboration/join/${encodeURIComponent(token)}`, {
        method: "POST",
      }),
    setAssignee: (taskId: string, assigneeUserId: string | null) =>
      request<Task>(`/api/collaboration/tasks/${taskId}/assignee`, {
        method: "PATCH",
        body: JSON.stringify({ assigneeUserId }),
      }),
  },

  tasks: {
    list: (params?: {
      list?: SmartListId;
      folderId?: string;
      projectId?: string;
      contextId?: string;
      parentTaskId?: string;
      includeSubtasks?: boolean;
      q?: string;
      includeDescendants?: boolean;
      trash?: boolean;
    }) => {
      const sp = new URLSearchParams();
      if (params?.list) sp.set("list", params.list);
      if (params?.folderId) sp.set("folderId", params.folderId);
      if (params?.projectId) sp.set("projectId", params.projectId);
      if (params?.contextId) sp.set("contextId", params.contextId);
      if (params?.parentTaskId) sp.set("parentTaskId", params.parentTaskId);
      if (params?.includeSubtasks) sp.set("includeSubtasks", "1");
      if (params?.q) sp.set("q", params.q);
      if (params?.trash) sp.set("trash", "1");
      if (params?.includeDescendants === true) {
        sp.set("includeDescendants", "1");
      } else if (params?.includeDescendants === false) {
        sp.set("includeDescendants", "0");
      }
      const qs = sp.toString();
      return request<Task[]>(`/api/tasks${qs ? `?${qs}` : ""}`);
    },
    listSubtasks: (parentTaskId: string) =>
      request<Task[]>(`/api/tasks/${parentTaskId}/subtasks`),
    create: (body: CreateTaskInput) =>
      request<Task>("/api/tasks", { method: "POST", body: JSON.stringify(body) }),
    update: (id: string, body: UpdateTaskInput) =>
      request<Task>(`/api/tasks/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    complete: (id: string) =>
      request<Task>(`/api/tasks/${id}/complete`, { method: "POST" }),
    override: (id: string, reason: string) =>
      request<Task>(`/api/tasks/${id}/override`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      }),
    reopen: (id: string) =>
      request<Task>(`/api/tasks/${id}/reopen`, { method: "POST" }),
    archive: (id: string) =>
      request<Task>(`/api/tasks/${id}/archive`, { method: "POST" }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/tasks/${id}`, { method: "DELETE" }),
    restore: (id: string) =>
      request<Task>(`/api/tasks/${id}/restore`, { method: "POST" }),
    purge: (id: string) =>
      request<{ ok: boolean }>(`/api/tasks/${id}/purge`, { method: "DELETE" }),
  },

  calendars: {
    list: () => request<Calendar[]>("/api/calendars"),
    update: (
      id: string,
      body: Partial<Pick<Calendar, "isVisible" | "name" | "color" | "agentPermission">>,
    ) =>
      request<Calendar>(`/api/calendars/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
  },

  events: {
    list: (params?: {
      start?: string;
      end?: string;
      calendarId?: string;
      trash?: boolean;
    }) => {
      const sp = new URLSearchParams();
      if (params?.start) sp.set("start", params.start);
      if (params?.end) sp.set("end", params.end);
      if (params?.calendarId) sp.set("calendarId", params.calendarId);
      if (params?.trash) sp.set("trash", "1");
      const qs = sp.toString();
      return request<CalendarEvent[]>(`/api/events${qs ? `?${qs}` : ""}`);
    },
    create: (body: CreateEventInput) =>
      request<CalendarEvent>("/api/events", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    update: (id: string, body: UpdateEventInput) =>
      request<CalendarEvent>(`/api/events/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/events/${id}`, { method: "DELETE" }),
    restore: (id: string) =>
      request<CalendarEvent>(`/api/events/${id}/restore`, { method: "POST" }),
    purge: (id: string) =>
      request<{ ok: boolean }>(`/api/events/${id}/purge`, {
        method: "DELETE",
      }),
  },

  planningBlocks: {
    list: (params?: { start?: string; end?: string; taskId?: string }) => {
      const sp = new URLSearchParams();
      if (params?.start) sp.set("start", params.start);
      if (params?.end) sp.set("end", params.end);
      if (params?.taskId) sp.set("taskId", params.taskId);
      const qs = sp.toString();
      return request<PlanningBlock[]>(
        `/api/planning-blocks${qs ? `?${qs}` : ""}`,
      );
    },
    create: (body: CreatePlanningBlockInput) =>
      request<PlanningBlock>("/api/planning-blocks", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    update: (id: string, body: UpdatePlanningBlockInput) =>
      request<PlanningBlock>(`/api/planning-blocks/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/planning-blocks/${id}`, {
        method: "DELETE",
      }),
    complete: (id: string) =>
      request<{ ok: boolean }>(`/api/planning-blocks/${id}/complete`, {
        method: "POST",
      }),
  },

  reminders: {
    list: (opts?: { upcoming?: boolean; standalone?: boolean }) => {
      const q = new URLSearchParams();
      if (opts?.upcoming) q.set("upcoming", "1");
      if (opts?.standalone) q.set("standalone", "1");
      const qs = q.toString();
      return request<Reminder[]>(`/api/reminders${qs ? `?${qs}` : ""}`);
    },
    create: (body: {
      title?: string;
      fireAt: string;
      minutesBefore?: number;
      objectType?: string;
      objectId?: string;
      taskId?: string | null;
      planningBlockId?: string | null;
      folderId?: string | null;
    }) =>
      request<Reminder>("/api/reminders", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    update: (
      id: string,
      body: {
        title?: string;
        fireAt?: string;
        minutesBefore?: number;
        deliveredAt?: string | null;
        folderId?: string | null;
      },
    ) =>
      request<Reminder>(`/api/reminders/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    snooze: (
      id: string,
      body: { until?: string; minutes?: number; preset?: string },
    ) =>
      request<Reminder>(`/api/reminders/${id}/snooze`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/reminders/${id}`, { method: "DELETE" }),
  },

  integrations: {
    googleStatus: () =>
      request<{
        linked: boolean;
        calendarLinked: boolean;
        calendarNeedsReauth?: boolean;
        email: string | null;
      }>("/api/integrations/google/status"),
    googleSync: (range?: { start?: string; end?: string }) =>
      request<{
        ok: boolean;
        calendars: number;
        eventsSynced: number;
        eventsRemoved?: number;
        planningBlocksUpdated: number;
        calendarErrors?: string[];
      }>("/api/integrations/google/sync", {
        method: "POST",
        body: JSON.stringify(range ?? {}),
      }),
  },

  notifications: {
    pending: () =>
      request<
        Array<{
          id: string;
          title: string;
          body: string | null;
          href: string | null;
        }>
      >("/api/notifications/pending"),
    ack: (id: string) =>
      request<{ ok: boolean }>(`/api/notifications/${id}/ack`, {
        method: "POST",
      }),
  },

  push: {
    vapidPublicKey: () =>
      request<{ publicKey: string | null }>("/api/push/vapid-public-key"),
  },

  devices: {
    register: (body: {
      platform: "web" | "ubuntu" | "android" | "ios";
      pushToken?: string | null;
      name?: string | null;
    }) =>
      request("/api/devices", { method: "POST", body: JSON.stringify(body) }),
  },
};
