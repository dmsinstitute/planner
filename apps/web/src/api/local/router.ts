import {
  SmartListIdSchema,
  isOpenTaskStatus,
  matchHelpSearch,
  matchSettingsSearch,
  normalizeTaskEstimatePresets,
  noteSearchText,
  LEARN_MAX_DEPTH,
  type SearchResult,
  type UserSettings,
} from "@dms/shared";
import { LOCAL_USER_ID, localGuestUser } from "../session";
import { LocalHttpError, badRequest, notFound } from "./error";
import { deleteRow, getAll, getById, putRow } from "./idb";
import { endOfDay, newId, nowIso, startOfDay } from "./ids";
import {
  collectDescendantIds,
  enrichTask,
  folderDepth,
  hasSchedulableRemaining,
  remainingPlanningMinutes,
  taskBudgetMinutes,
  usedPlanningMinutesByTask,
  wikiTitles,
  wouldCreateCycle,
  type FolderRow,
  type TaskRow,
} from "./helpers";
import { defaultSettings, inboxFolder, planningCalendar, saveSettings } from "./seed";
import * as work from "./work";

type Body = Record<string, unknown>;

function match(pattern: string, path: string): Record<string, string> | null {
  const pp = pattern.split("/").filter(Boolean);
  const segs = path.split("/").filter(Boolean);
  if (pp.length !== segs.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < pp.length; i++) {
    const p = pp[i]!;
    const s = segs[i]!;
    if (p.startsWith(":")) params[p.slice(1)] = decodeURIComponent(s);
    else if (p !== s) return null;
  }
  return params;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

function bool(v: unknown): boolean | undefined {
  return typeof v === "boolean" ? v : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

async function allTasks(): Promise<TaskRow[]> {
  return getAll<TaskRow>("tasks");
}

async function allFolders(): Promise<FolderRow[]> {
  return getAll<FolderRow>("folders");
}

async function rebuildNoteLinks(noteId: string, title: string, content: string) {
  const existing = (await getAll<{ id: string; sourceNoteId: string }>(
    "noteLinks",
  )).filter((l) => l.sourceNoteId === noteId);
  for (const l of existing) await deleteRow("noteLinks", l.id);
  const notes = await getAll<{ id: string; title: string }>("notes");
  const ts = nowIso();
  for (const targetTitle of wikiTitles(content)) {
    const target = notes.find(
      (n) => n.id !== noteId && n.title.toLowerCase() === targetTitle.toLowerCase(),
    );
    await putRow("noteLinks", {
      id: newId("nlink"),
      sourceNoteId: noteId,
      targetNoteId: target?.id ?? null,
      targetTitle,
      createdAt: ts,
    });
  }
  void title;
}

function applySm2(
  state: { easeFactor: number; intervalDays: number; repetitions: number },
  grade: string,
  now = new Date(),
) {
  let { easeFactor, intervalDays, repetitions } = state;
  const ease = easeFactor / 1000;
  if (grade === "again") {
    return {
      easeFactor: Math.max(1300, Math.round((ease - 0.2) * 1000)),
      intervalDays: 0,
      repetitions: 0,
      dueAt: new Date(now.getTime() + 10 * 60 * 1000).toISOString(),
      lastReviewedAt: now.toISOString(),
    };
  }
  if (repetitions === 0) intervalDays = 1;
  else if (repetitions === 1)
    intervalDays = grade === "hard" ? 2 : grade === "easy" ? 4 : 3;
  else {
    const mult =
      grade === "hard" ? 1.2 : grade === "easy" ? Math.max(ease, 1.3) * 1.3 : ease;
    intervalDays = Math.max(1, Math.round(intervalDays * mult));
  }
  if (grade === "hard") easeFactor = Math.max(1300, Math.round((ease - 0.15) * 1000));
  else if (grade === "easy") easeFactor = Math.round((ease + 0.15) * 1000);
  repetitions += 1;
  const due = new Date(now);
  due.setDate(due.getDate() + intervalDays);
  return {
    easeFactor,
    intervalDays,
    repetitions,
    dueAt: due.toISOString(),
    lastReviewedAt: now.toISOString(),
  };
}

async function listTasks(q: URLSearchParams) {
  const list = q.get("list");
  const folderId = q.get("folderId");
  const projectId = q.get("projectId");
  const contextId = q.get("contextId");
  const parentTaskId = q.get("parentTaskId");
  const includeDescendants =
    q.get("includeDescendants") === "1" || q.get("includeDescendants") === "true";
  const query = q.get("q");
  const trash = q.get("trash") === "1";
  const includeSubtasks = q.get("includeSubtasks") === "1";

  let rows = await allTasks();
  rows.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
  rows = rows.filter((t) => (trash ? t.deletedAt != null : t.deletedAt == null));

  if (parentTaskId) rows = rows.filter((t) => t.parentTaskId === parentTaskId);
  else if (!includeSubtasks) rows = rows.filter((t) => t.parentTaskId == null);

  if (query) {
    const needle = query.toLowerCase();
    rows = rows.filter(
      (t) =>
        t.title.toLowerCase().includes(needle) ||
        (t.description ?? "").toLowerCase().includes(needle),
    );
  }

  if (contextId) {
    const projects = await getAll<{ id: string; contextId?: string | null }>("projects");
    const projectContext = new Map(projects.map((p) => [p.id, p.contextId ?? null]));
    if (contextId === "none" || contextId === "null") {
      rows = rows.filter((t) => !t.projectId || !projectContext.get(t.projectId));
    } else {
      rows = rows.filter((t) => {
        if (!t.projectId) return true;
        return projectContext.get(t.projectId) === contextId;
      });
    }
  }

  if (projectId) {
    rows = rows.filter(
      (t) => t.projectId === projectId && !t.archived && isOpenTaskStatus(t.status),
    );
  }

  if (folderId) {
    const folders = await allFolders();
    const allowed = includeDescendants
      ? collectDescendantIds(folderId, folders)
      : new Set([folderId]);
    rows = rows.filter(
      (t) =>
        t.folderId != null &&
        allowed.has(t.folderId) &&
        !t.archived &&
        isOpenTaskStatus(t.status),
    );
  }

  const settings = await defaultSettings();
  const defaultMinutes = settings.defaultEstimatedMinutes;
  const blocks = await getAll<{
    id: string;
    taskId: string;
    startTime: string;
    endTime: string;
    status: string;
  }>("planningBlocks");
  const usedByTask = usedPlanningMinutesByTask(blocks);
  const all = await allTasks();
  const children = all.filter((t) => t.parentTaskId != null && t.deletedAt == null);

  if (list) {
    const parsed = SmartListIdSchema.safeParse(list);
    if (parsed.success) {
      const todayStart = startOfDay().toISOString();
      const todayEnd = endOfDay().toISOString();
      const inbox = await inboxFolder();
      switch (parsed.data) {
        case "inbox":
          rows = rows.filter(
            (t) =>
              !t.archived &&
              isOpenTaskStatus(t.status) &&
              !t.projectId &&
              (t.folderId === null || t.folderId === inbox?.id),
          );
          break;
        case "today":
          rows = rows.filter(
            (t) =>
              !t.archived &&
              isOpenTaskStatus(t.status) &&
              t.dueAt &&
              t.dueAt >= todayStart &&
              t.dueAt <= todayEnd,
          );
          break;
        case "upcoming":
          rows = rows.filter(
            (t) =>
              !t.archived &&
              isOpenTaskStatus(t.status) &&
              t.dueAt &&
              t.dueAt >= todayStart,
          );
          break;
        case "unscheduled":
          rows = rows.filter((t) => {
            if (t.archived || !isOpenTaskStatus(t.status)) return false;
            const remaining = remainingPlanningMinutes(
              taskBudgetMinutes(t.estimatedMinutes, defaultMinutes),
              usedByTask.get(t.id) ?? 0,
            );
            return hasSchedulableRemaining(remaining);
          });
          break;
        case "completed":
          rows = rows.filter((t) => t.status === "completed" && !t.archived);
          break;
        case "archive":
          rows = rows.filter((t) => t.archived);
          break;
      }
    }
  }

  return rows.map((t) =>
    enrichTask(
      t,
      children.filter((c) => c.parentTaskId === t.id),
      usedByTask,
      defaultMinutes,
    ),
  );
}

async function presentTask(row: TaskRow) {
  const settings = await defaultSettings();
  const blocks = await getAll<{
    id: string;
    taskId: string;
    startTime: string;
    endTime: string;
    status: string;
  }>("planningBlocks");
  const children = (await allTasks()).filter(
    (t) => t.parentTaskId === row.id && t.deletedAt == null,
  );
  return enrichTask(
    row,
    children,
    usedPlanningMinutesByTask(blocks),
    settings.defaultEstimatedMinutes,
  );
}

async function createTask(body: Body) {
  const title = str(body.title)?.trim();
  if (!title) badRequest("Title is required");
  const ts = nowIso();
  const parentId = str(body.parentTaskId) ?? null;
  let folderId = (body.folderId as string | null | undefined) ?? null;
  let projectId = (body.projectId as string | null | undefined) ?? null;
  if (parentId) {
    const parent = await getById<TaskRow>("tasks", parentId);
    if (!parent) badRequest("Parent task not found");
    if (parent.parentTaskId) badRequest("Subtasks cannot have their own subtasks (max 1 level)");
    if (!folderId) folderId = parent.folderId;
    if (!projectId) projectId = parent.projectId;
  }
  if (!folderId && !projectId && !parentId) {
    folderId = (await inboxFolder())?.id ?? null;
  }
  const all = await allTasks();
  const maxOrder = all.reduce((m, t) => Math.max(m, t.sortOrder ?? 0), 0);
  const row: TaskRow = {
    id: newId("task"),
    userId: LOCAL_USER_ID,
    projectId,
    folderId,
    parentTaskId: parentId,
    title,
    description: str(body.description) ?? str(body.notes) ?? null,
    status: str(body.status) ?? "todo",
    priority: num(body.priority) ?? 4,
    estimatedMinutes: (body.estimatedMinutes as number | null) ?? null,
    actualMinutes: num(body.actualMinutes) ?? 0,
    timerStartedAt: null,
    assigneeUserId: (body.assigneeUserId as string | null) ?? null,
    dueAt: (body.dueAt as string | null) ?? null,
    earliestStart: (body.earliestStart as string | null) ?? null,
    reminderMinutesBefore: (body.reminderMinutesBefore as number | null) ?? null,
    sortOrder: maxOrder + 1,
    archived: false,
    completedAt: null,
    archivedAt: null,
    deletedAt: null,
    source: str(body.source) ?? "manual",
    createdAt: ts,
    updatedAt: ts,
  };
  await putRow("tasks", row);
  return presentTask(row);
}

async function patchTask(id: string, body: Body) {
  const existing = await getById<TaskRow>("tasks", id);
  if (!existing) notFound();
  const ts = nowIso();
  const next: TaskRow = {
    ...existing,
    title: str(body.title) ?? existing.title,
    description:
      body.description !== undefined
        ? ((body.description as string | null) ?? null)
        : body.notes !== undefined
          ? ((body.notes as string | null) ?? null)
          : existing.description,
    status: str(body.status) ?? existing.status,
    priority: num(body.priority) ?? existing.priority,
    estimatedMinutes:
      body.estimatedMinutes !== undefined
        ? ((body.estimatedMinutes as number | null) ?? null)
        : existing.estimatedMinutes,
    folderId:
      body.folderId !== undefined ? ((body.folderId as string | null) ?? null) : existing.folderId,
    projectId:
      body.projectId !== undefined
        ? ((body.projectId as string | null) ?? null)
        : existing.projectId,
    parentTaskId:
      body.parentTaskId !== undefined
        ? ((body.parentTaskId as string | null) ?? null)
        : existing.parentTaskId,
    dueAt: body.dueAt !== undefined ? ((body.dueAt as string | null) ?? null) : existing.dueAt,
    earliestStart:
      body.earliestStart !== undefined
        ? ((body.earliestStart as string | null) ?? null)
        : existing.earliestStart,
    reminderMinutesBefore:
      body.reminderMinutesBefore !== undefined
        ? ((body.reminderMinutesBefore as number | null) ?? null)
        : existing.reminderMinutesBefore,
    sortOrder: num(body.sortOrder) ?? existing.sortOrder,
    archived: bool(body.archived) ?? existing.archived,
    timerStartedAt:
      body.timerStartedAt !== undefined
        ? ((body.timerStartedAt as string | null) ?? null)
        : existing.timerStartedAt,
    assigneeUserId:
      body.assigneeUserId !== undefined
        ? ((body.assigneeUserId as string | null) ?? null)
        : existing.assigneeUserId,
    updatedAt: ts,
  };
  if (next.status === "completed" && !existing.completedAt) next.completedAt = ts;
  if (next.archived && !existing.archivedAt) next.archivedAt = ts;
  await putRow("tasks", next);
  return presentTask(next);
}

async function projectProgress(projectId: string) {
  const tasks = (await allTasks()).filter(
    (t) => t.projectId === projectId && !t.deletedAt && t.parentTaskId == null,
  );
  const tasksTotal = tasks.length;
  const tasksCompleted = tasks.filter((t) => t.status === "completed").length;
  const percent = tasksTotal === 0 ? 0 : Math.round((tasksCompleted / tasksTotal) * 100);
  return { tasksTotal, tasksCompleted, percent };
}

export async function handleLocal(
  method: string,
  pathname: string,
  search: URLSearchParams,
  body: unknown,
): Promise<unknown> {
  const b = (body && typeof body === "object" ? body : {}) as Body;
  const m = method.toUpperCase();

  const hit = (pattern: string) => match(pattern, pathname);

  if (m === "POST" && pathname === "/auth/local") {
    return { user: localGuestUser(), provider: "local" };
  }
  if (m === "GET" && pathname === "/auth/me") {
    return localGuestUser();
  }

  if (m === "GET" && pathname === "/api/settings") return defaultSettings();
  if (m === "PATCH" && pathname === "/api/settings") {
    const cur = await defaultSettings();
    const enabledModules = b.enabledModules
      ? { ...cur.enabledModules, ...(b.enabledModules as object) }
      : cur.enabledModules;
    const uiPrefs =
      b.uiPrefs === undefined
        ? cur.uiPrefs
        : b.uiPrefs === null
          ? null
          : { ...(cur.uiPrefs ?? {}), ...(b.uiPrefs as object) };
    const next: UserSettings = {
      maxFolderDepth: num(b.maxFolderDepth) ?? cur.maxFolderDepth,
      defaultEstimatedMinutes:
        num(b.defaultEstimatedMinutes) ?? cur.defaultEstimatedMinutes,
      taskEstimatePresets:
        b.taskEstimatePresets !== undefined
          ? normalizeTaskEstimatePresets(b.taskEstimatePresets)
          : cur.taskEstimatePresets,
      enabledModules: enabledModules as UserSettings["enabledModules"],
      kanbanPrefs:
        b.kanbanPrefs !== undefined
          ? (b.kanbanPrefs as UserSettings["kanbanPrefs"])
          : cur.kanbanPrefs,
      schedulingPrefs:
        b.schedulingPrefs !== undefined
          ? b.schedulingPrefs === null
            ? null
            : { ...(cur.schedulingPrefs ?? {}), ...(b.schedulingPrefs as object) }
          : cur.schedulingPrefs,
      colorPalette:
        b.colorPalette !== undefined
          ? (b.colorPalette as UserSettings["colorPalette"])
          : cur.colorPalette,
      uiPrefs: uiPrefs as UserSettings["uiPrefs"],
    };
    return saveSettings(next);
  }

  if (m === "GET" && pathname === "/api/folders") {
    let rows = await allFolders();
    const kind = search.get("kind");
    if (kind === "task" || kind === "note" || kind === "learn") rows = rows.filter((f) => f.kind === kind);
    rows.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    return rows;
  }
  if (m === "POST" && pathname === "/api/folders") {
    const name = str(b.name)?.trim();
    if (!name) badRequest("Name is required");
    const parentId = (b.parentId as string | null) ?? null;
    const kind = str(b.kind) ?? "task";
    const folders = await allFolders();
    if (parentId) {
      const parent = folders.find((f) => f.id === parentId);
      if (!parent) badRequest("Parent folder not found");
      if (parent.kind !== kind) badRequest("Parent folder kind mismatch");
    }
    const settings = await defaultSettings();
    const depth = folderDepth(parentId, folders) + 1;
    const maxDepth =
      kind === "learn" ? Math.max(LEARN_MAX_DEPTH, settings.maxFolderDepth) : settings.maxFolderDepth;
    if (depth > maxDepth) {
      badRequest(`Folder nesting exceeds maximum depth of ${maxDepth}`);
    }
    const ts = nowIso();
    const siblings = folders.filter((f) => f.parentId === parentId && f.kind === kind && !f.isInbox);
    const maxOrder = siblings.reduce((n, f) => Math.max(n, f.sortOrder ?? 0), -1);
    const row = {
      id: newId("folder"),
      userId: LOCAL_USER_ID,
      parentId,
      name,
      kind,
      sortOrder: maxOrder + 1,
      isInbox: false,
      meta: (b.meta as string | null | undefined) ?? null,
      createdAt: ts,
      updatedAt: ts,
    };
    await putRow("folders", row);
    return row;
  }
  {
    const p = hit("/api/folders/:id");
    if (p && m === "PATCH") {
      const existing = await getById<FolderRow>("folders", p.id);
      if (!existing) notFound();
      if (existing.isInbox && b.name) badRequest("Cannot rename Inbox");
      if (existing.isInbox && b.parentId !== undefined) badRequest("Cannot move Inbox");
      const folders = await allFolders();
      const nextParentId =
        b.parentId === undefined ? existing.parentId : ((b.parentId as string | null) ?? null);
      if (b.parentId !== undefined && wouldCreateCycle(existing.id, nextParentId, folders)) {
        badRequest("Cannot move a folder into itself or a descendant");
      }
      const next = {
        ...existing,
        name: str(b.name) ?? existing.name,
        parentId: nextParentId,
        sortOrder: num(b.sortOrder) ?? existing.sortOrder,
        meta:
          b.meta === undefined
            ? ((existing as { meta?: string | null }).meta ?? null)
            : ((b.meta as string | null) ?? null),
        updatedAt: nowIso(),
      };
      await putRow("folders", next);
      return next;
    }
    if (p && m === "DELETE") {
      const existing = await getById<FolderRow>("folders", p.id);
      if (!existing) notFound();
      if (existing.isInbox) badRequest("Cannot delete Inbox");
      const folders = await allFolders();
      const toDelete = collectDescendantIds(p.id, folders);
      const ts = nowIso();
      for (const t of await allTasks()) {
        if (t.folderId && toDelete.has(t.folderId)) {
          await putRow("tasks", { ...t, folderId: null, updatedAt: ts });
        }
      }
      for (const n of await getAll<TaskRow & { folderId?: string | null }>("notes")) {
        if (n.folderId && toDelete.has(n.folderId)) {
          await putRow("notes", { ...n, folderId: null, updatedAt: ts });
        }
      }
      for (const id of toDelete) await deleteRow("folders", id);
      return { ok: true, deletedCount: toDelete.size };
    }
  }

  if (m === "GET" && pathname === "/api/tasks") return listTasks(search);
  if (m === "POST" && pathname === "/api/tasks") return createTask(b);
  {
    const p = hit("/api/tasks/:id/subtasks");
    if (p && m === "GET") {
      return (await allTasks())
        .filter((t) => t.parentTaskId === p.id && !t.deletedAt)
        .sort((a, b) => a.sortOrder - b.sortOrder);
    }
  }
  {
    const p = hit("/api/tasks/:id/complete");
    if (p && m === "POST") {
      const existing = await getById<TaskRow>("tasks", p.id);
      if (!existing) notFound();
      const ts = nowIso();
      const next = { ...existing, status: "completed", completedAt: ts, updatedAt: ts };
      await putRow("tasks", next);
      return next;
    }
  }
  {
    const p = hit("/api/tasks/:id/reopen");
    if (p && m === "POST") {
      const existing = await getById<TaskRow>("tasks", p.id);
      if (!existing) notFound();
      const next = {
        ...existing,
        status: "todo",
        completedAt: null,
        updatedAt: nowIso(),
      };
      await putRow("tasks", next);
      return next;
    }
  }
  {
    const p = hit("/api/tasks/:id/archive");
    if (p && m === "POST") {
      const existing = await getById<TaskRow>("tasks", p.id);
      if (!existing) notFound();
      const ts = nowIso();
      const next = { ...existing, archived: true, archivedAt: ts, updatedAt: ts };
      await putRow("tasks", next);
      return next;
    }
  }
  {
    const p = hit("/api/tasks/:id/restore");
    if (p && m === "POST") {
      const existing = await getById<TaskRow>("tasks", p.id);
      if (!existing) notFound();
      const next = { ...existing, deletedAt: null, updatedAt: nowIso() };
      await putRow("tasks", next);
      return next;
    }
  }
  {
    const p = hit("/api/tasks/:id/purge");
    if (p && m === "DELETE") {
      await deleteRow("tasks", p.id);
      return { ok: true };
    }
  }
  {
    const p = hit("/api/tasks/:id/override");
    if (p && m === "POST") {
      const existing = await getById<TaskRow>("tasks", p.id);
      if (!existing) notFound();
      const next = {
        ...existing,
        manualOverride: true,
        manualOverrideReason: str(b.reason) ?? "",
        updatedAt: nowIso(),
      };
      await putRow("tasks", next);
      return next;
    }
  }
  {
    const p = hit("/api/tasks/:id");
    if (p && m === "GET") {
      const row = await getById<TaskRow>("tasks", p.id);
      if (!row) notFound();
      const subtasks = (await allTasks()).filter(
        (t) => t.parentTaskId === p.id && !t.deletedAt,
      );
      return {
        ...row,
        subtasks,
        subtaskProgress: {
          total: subtasks.length,
          completed: subtasks.filter((t) => t.status === "completed").length,
        },
      };
    }
    if (p && m === "PATCH") return patchTask(p.id, b);
    if (p && m === "DELETE") {
      const existing = await getById<TaskRow>("tasks", p.id);
      if (!existing) notFound();
      const ts = nowIso();
      await putRow("tasks", { ...existing, deletedAt: ts, updatedAt: ts });
      return { ok: true };
    }
  }

  if (m === "GET" && pathname === "/api/projects") {
    let rows = await getAll<Record<string, unknown> & { id: string; name: string; archived?: boolean; folderId?: string | null; contextId?: string | null }>("projects");
    const folderId = search.get("folderId");
    const contextId = search.get("contextId");
    const archived = search.get("archived");
    const q = search.get("q")?.toLowerCase();
    if (folderId) rows = rows.filter((p) => p.folderId === folderId);
    if (contextId) rows = rows.filter((p) => p.contextId === contextId);
    if (archived === "1") rows = rows.filter((p) => p.archived);
    else if (archived !== "all") rows = rows.filter((p) => !p.archived);
    if (q) {
      rows = rows.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          String(p.description ?? "").toLowerCase().includes(q),
      );
    }
    const out = [];
    for (const p of rows) {
      out.push({ ...p, progress: await projectProgress(p.id) });
    }
    return out;
  }
  if (m === "POST" && pathname === "/api/projects") {
    const name = str(b.name)?.trim();
    if (!name) badRequest("Name is required");
    const ts = nowIso();
    const row = {
      id: newId("proj"),
      userId: LOCAL_USER_ID,
      folderId: (b.folderId as string | null) ?? null,
      goalId: (b.goalId as string | null) ?? null,
      contextId: (b.contextId as string | null) ?? null,
      name,
      description: (b.description as string | null) ?? null,
      status: str(b.status) ?? "active",
      priority: num(b.priority) ?? 4,
      startDate: (b.startDate as string | null) ?? null,
      targetDate: (b.targetDate as string | null) ?? null,
      shareToken: null,
      archived: false,
      completedAt: null,
      createdAt: ts,
      updatedAt: ts,
    };
    await putRow("projects", row);
    return row;
  }
  {
    const p = hit("/api/projects/:id/timeline");
    if (p && m === "GET") {
      const project = await getById("projects", p.id);
      if (!project) notFound();
      const tasks = (await allTasks()).filter((t) => t.projectId === p.id);
      const ids = new Set(tasks.map((t) => t.id));
      const planningBlocks = (await getAll<{ id: string; taskId: string; startTime: string }>(
        "planningBlocks",
      ))
        .filter((bl) => ids.has(bl.taskId))
        .sort((a, b) => a.startTime.localeCompare(b.startTime));
      return { project, tasks, planningBlocks, access: "owner" };
    }
  }
  {
    const p = hit("/api/projects/:id/franklin/sync");
    if (p && m === "POST") {
      badRequest("Franklin sync needs a signed-in cloud account");
    }
  }
  {
    const p = hit("/api/projects/:id/franklin");
    if (p && m === "GET") {
      const project = await getById("projects", p.id);
      if (!project) notFound();
      const generated = (await allTasks()).filter(
        (t) => t.projectId === p.id && t.source === "generated" && !t.archived,
      );
      const manual = (await allTasks()).filter(
        (t) => t.projectId === p.id && t.source !== "generated" && !t.archived,
      );
      return { project, generated, manual, machineComplete: false };
    }
  }
  {
    const p = hit("/api/projects/:id/archive");
    if (p && m === "POST") {
      const existing = await getById<Record<string, unknown> & { id: string }>("projects", p.id);
      if (!existing) notFound();
      const next = { ...existing, archived: true, updatedAt: nowIso() };
      await putRow("projects", next);
      return next;
    }
  }
  {
    const p = hit("/api/projects/:id/complete");
    if (p && m === "POST") {
      const existing = await getById<Record<string, unknown> & { id: string }>("projects", p.id);
      if (!existing) notFound();
      const ts = nowIso();
      const next = { ...existing, status: "completed", completedAt: ts, updatedAt: ts };
      await putRow("projects", next);
      return next;
    }
  }
  {
    const p = hit("/api/projects/:id");
    if (p && m === "GET") {
      const row = await getById("projects", p.id);
      if (!row) notFound();
      return row;
    }
    if (p && m === "PATCH") {
      const existing = await getById<Record<string, unknown> & { id: string }>("projects", p.id);
      if (!existing) notFound();
      const next = { ...existing, ...b, updatedAt: nowIso() };
      await putRow("projects", next);
      return next;
    }
    if (p && m === "DELETE") {
      await deleteRow("projects", p.id);
      return { ok: true };
    }
  }

  if (m === "GET" && pathname === "/api/contexts") {
    let rows = await getAll<{ id: string; archived?: boolean; sortOrder: number; name: string }>(
      "contexts",
    );
    const archived = search.get("archived");
    if (archived === "1") rows = rows.filter((c) => c.archived);
    else if (archived !== "all") rows = rows.filter((c) => !c.archived);
    rows.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    return rows;
  }
  if (m === "POST" && pathname === "/api/contexts") {
    const name = str(b.name)?.trim();
    if (!name) badRequest("Name is required");
    const ts = nowIso();
    const count = (await getAll("contexts")).length;
    const row = {
      id: newId("ctx"),
      userId: LOCAL_USER_ID,
      name,
      kind: str(b.kind) ?? "custom",
      color: str(b.color) ?? "#5A6B7D",
      sortOrder: num(b.sortOrder) ?? count,
      archived: false,
      createdAt: ts,
      updatedAt: ts,
    };
    await putRow("contexts", row);
    return row;
  }
  {
    const p = hit("/api/contexts/:id");
    if (p && m === "GET") {
      const row = await getById("contexts", p.id);
      if (!row) notFound();
      return row;
    }
    if (p && m === "PATCH") {
      const existing = await getById<Record<string, unknown> & { id: string }>("contexts", p.id);
      if (!existing) notFound();
      const next = { ...existing, ...b, updatedAt: nowIso() };
      await putRow("contexts", next);
      return next;
    }
    if (p && m === "DELETE") {
      await deleteRow("contexts", p.id);
      return { ok: true };
    }
  }

  if (m === "GET" && pathname === "/api/goals") {
    let rows = await getAll<{ id: string; archived?: boolean; contextId?: string | null }>("goals");
    const archived = search.get("archived");
    const contextId = search.get("contextId");
    if (archived === "1") rows = rows.filter((g) => g.archived);
    else if (archived !== "all") rows = rows.filter((g) => !g.archived);
    if (contextId) rows = rows.filter((g) => g.contextId === contextId);
    const projects = await getAll<{ id: string; goalId?: string | null; status?: string }>(
      "projects",
    );
    const tasks = await allTasks();
    return rows.map((g) => {
      const gps = projects.filter((p) => p.goalId === g.id);
      const gtasks = tasks.filter((t) => gps.some((p) => p.id === t.projectId) && !t.deletedAt);
      const tasksTotal = gtasks.length;
      const tasksCompleted = gtasks.filter((t) => t.status === "completed").length;
      const projectsCompleted = gps.filter((p) => p.status === "completed").length;
      return {
        ...g,
        progress: {
          goalId: g.id,
          projectCount: gps.length,
          projectsCompleted,
          tasksTotal,
          tasksCompleted,
          progress: gps.length === 0 ? 0 : Math.round((projectsCompleted / gps.length) * 100),
        },
      };
    });
  }
  if (m === "POST" && pathname === "/api/goals") {
    const name = str(b.name)?.trim();
    if (!name) badRequest("Name is required");
    const ts = nowIso();
    const row = {
      id: newId("goal"),
      userId: LOCAL_USER_ID,
      contextId: (b.contextId as string | null) ?? null,
      name,
      description: (b.description as string | null) ?? null,
      status: str(b.status) ?? "active",
      targetDate: (b.targetDate as string | null) ?? null,
      archived: false,
      completedAt: null,
      createdAt: ts,
      updatedAt: ts,
    };
    await putRow("goals", row);
    return { ...row, progress: { goalId: row.id, projectCount: 0, projectsCompleted: 0, tasksTotal: 0, tasksCompleted: 0, progress: 0 } };
  }
  {
    const p = hit("/api/goals/:id");
    if (p && m === "GET") {
      const row = await getById("goals", p.id);
      if (!row) notFound();
      const projects = (await getAll<{ id: string; goalId?: string | null }>("projects")).filter(
        (x) => x.goalId === p.id,
      );
      return { ...row, projects, progress: { goalId: p.id, projectCount: projects.length, projectsCompleted: 0, tasksTotal: 0, tasksCompleted: 0, progress: 0 } };
    }
    if (p && m === "PATCH") {
      const existing = await getById<Record<string, unknown> & { id: string }>("goals", p.id);
      if (!existing) notFound();
      const next = { ...existing, ...b, updatedAt: nowIso() };
      await putRow("goals", next);
      return { ...next, progress: { goalId: p.id, projectCount: 0, projectsCompleted: 0, tasksTotal: 0, tasksCompleted: 0, progress: 0 } };
    }
    if (p && m === "DELETE") {
      await deleteRow("goals", p.id);
      return { ok: true };
    }
  }

  if (m === "GET" && pathname === "/api/notebooks") {
    let rows = await getAll<{ id: string; archived?: boolean; sortOrder: number; name: string }>(
      "notebooks",
    );
    const archived = search.get("archived");
    if (archived === "1") rows = rows.filter((n) => n.archived);
    else if (archived !== "all") rows = rows.filter((n) => !n.archived);
    rows.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    return rows;
  }
  if (m === "POST" && pathname === "/api/notebooks") {
    const name = str(b.name)?.trim();
    if (!name) badRequest("Name is required");
    const ts = nowIso();
    const notebook = {
      id: newId("nbook"),
      userId: LOCAL_USER_ID,
      name,
      color: str(b.color) ?? "#2F6F5E",
      sortOrder: num(b.sortOrder) ?? 0,
      archived: false,
      createdAt: ts,
      updatedAt: ts,
    };
    const section = {
      id: newId("nsec"),
      userId: LOCAL_USER_ID,
      notebookId: notebook.id,
      name: "Pages",
      color: null,
      sortOrder: 0,
      createdAt: ts,
      updatedAt: ts,
    };
    await putRow("notebooks", notebook);
    await putRow("noteSections", section);
    return { notebook, section };
  }
  {
    const p = hit("/api/notebooks/:id/sections");
    if (p && m === "GET") {
      return (await getAll<{ id: string; notebookId: string; sortOrder: number }>("noteSections"))
        .filter((s) => s.notebookId === p.id)
        .sort((a, b) => a.sortOrder - b.sortOrder);
    }
  }
  {
    const p = hit("/api/notebooks/:id");
    if (p && m === "PATCH") {
      const existing = await getById<Record<string, unknown> & { id: string }>("notebooks", p.id);
      if (!existing) notFound();
      const next = { ...existing, ...b, updatedAt: nowIso() };
      await putRow("notebooks", next);
      return next;
    }
    if (p && m === "DELETE") {
      await deleteRow("notebooks", p.id);
      return { ok: true };
    }
  }

  if (m === "GET" && pathname === "/api/note-sections") {
    let rows = await getAll<{ id: string; notebookId: string; sortOrder: number }>("noteSections");
    const notebookId = search.get("notebookId");
    if (notebookId) rows = rows.filter((s) => s.notebookId === notebookId);
    return rows.sort((a, b) => a.sortOrder - b.sortOrder);
  }
  if (m === "POST" && pathname === "/api/note-sections") {
    const name = str(b.name)?.trim();
    const notebookId = str(b.notebookId);
    if (!name || !notebookId) badRequest("Name and notebook are required");
    const ts = nowIso();
    const row = {
      id: newId("nsec"),
      userId: LOCAL_USER_ID,
      notebookId,
      name,
      color: (b.color as string | null) ?? null,
      sortOrder: num(b.sortOrder) ?? 0,
      createdAt: ts,
      updatedAt: ts,
    };
    await putRow("noteSections", row);
    return row;
  }
  {
    const p = hit("/api/note-sections/:id");
    if (p && m === "PATCH") {
      const existing = await getById<Record<string, unknown> & { id: string }>(
        "noteSections",
        p.id,
      );
      if (!existing) notFound();
      const next = { ...existing, ...b, updatedAt: nowIso() };
      await putRow("noteSections", next);
      return next;
    }
    if (p && m === "DELETE") {
      const sections = await getAll<{ id: string; notebookId: string }>("noteSections");
      const existing = sections.find((s) => s.id === p.id);
      if (!existing) notFound();
      const sibling = sections.find(
        (s) => s.notebookId === existing.notebookId && s.id !== p.id,
      );
      for (const n of await getAll<{ id: string; sectionId?: string | null }>("notes")) {
        if (n.sectionId === p.id) {
          await putRow("notes", {
            ...n,
            sectionId: sibling?.id ?? null,
            updatedAt: nowIso(),
          });
        }
      }
      await deleteRow("noteSections", p.id);
      return { ok: true, movedToSectionId: sibling?.id };
    }
  }

  if (m === "GET" && pathname === "/api/notes") {
    let rows = await getAll<Record<string, unknown> & { id: string; title: string; content?: string; contentFormat?: string; pinned?: boolean; sortOrder?: number; archived?: boolean }>(
      "notes",
    );
    const projectId = search.get("projectId");
    const folderId = search.get("folderId");
    const notebookId = search.get("notebookId");
    const sectionId = search.get("sectionId");
    const q = search.get("q")?.toLowerCase();
    const archived = search.get("archived");
    const pinned = search.get("pinned");
    const fields = search.get("fields");
    if (projectId) rows = rows.filter((n) => n.projectId === projectId);
    if (notebookId) rows = rows.filter((n) => n.notebookId === notebookId);
    if (sectionId) rows = rows.filter((n) => n.sectionId === sectionId);
    if (folderId) {
      const folders = await allFolders();
      const includeDescendants = search.get("includeDescendants") !== "0";
      const ids = includeDescendants
        ? collectDescendantIds(folderId, folders)
        : new Set([folderId]);
      rows = rows.filter((n) => n.folderId && ids.has(String(n.folderId)));
    }
    if (archived === "1") rows = rows.filter((n) => n.archived);
    else if (archived !== "all") rows = rows.filter((n) => !n.archived);
    if (pinned === "1") rows = rows.filter((n) => n.pinned);
    if (q) {
      rows = rows.filter(
        (n) =>
          n.title.toLowerCase().includes(q) ||
          noteSearchText(String(n.content ?? ""), String(n.contentFormat ?? "markdown"))
            .toLowerCase()
            .includes(q),
      );
    }
    rows.sort(
      (a, b) =>
        Number(!!b.pinned) - Number(!!a.pinned) ||
        (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
        a.title.localeCompare(b.title),
    );
    if (fields !== "full") {
      return rows.map((n) => ({
        ...n,
        content: noteSearchText(
          String(n.content ?? ""),
          String(n.contentFormat ?? "markdown"),
        ).slice(0, 160),
      }));
    }
    return rows;
  }
  if (m === "POST" && pathname === "/api/notes") {
    const title = str(b.title)?.trim();
    if (!title) badRequest("Title is required");
    const notebooks = await getAll<{ id: string }>("notebooks");
    const sections = await getAll<{ id: string; notebookId: string }>("noteSections");
    const notebookId =
      str(b.notebookId) ?? notebooks[0]?.id ?? null;
    const sectionId =
      str(b.sectionId) ??
      sections.find((s) => s.notebookId === notebookId)?.id ??
      sections[0]?.id ??
      null;
    const ts = nowIso();
    const row = {
      id: newId("note"),
      userId: LOCAL_USER_ID,
      projectId: (b.projectId as string | null) ?? null,
      folderId: (b.folderId as string | null) ?? null,
      notebookId,
      sectionId,
      title,
      content: str(b.content) ?? "",
      contentFormat: str(b.contentFormat) ?? "markdown",
      color: (b.color as string | null) ?? null,
      pinned: bool(b.pinned) ?? false,
      archived: false,
      sortOrder: num(b.sortOrder) ?? 0,
      pageLevel: num(b.pageLevel) ?? 0,
      createdAt: ts,
      updatedAt: ts,
    };
    await putRow("notes", row);
    await rebuildNoteLinks(row.id, row.title, row.content);
    return row;
  }
  {
    const p = hit("/api/notes/:id/link-task/:taskId");
    if (p && m === "DELETE") {
      const links = await getAll<{ id: string; noteId: string; taskId: string }>(
        "taskNoteLinks",
      );
      for (const l of links.filter((x) => x.noteId === p.id && x.taskId === p.taskId)) {
        await deleteRow("taskNoteLinks", l.id);
      }
      return { ok: true };
    }
  }
  {
    const p = hit("/api/notes/:id/link-task");
    if (p && m === "POST") {
      const taskId = str(b.taskId);
      if (!taskId) badRequest("taskId is required");
      const row = {
        id: newId("tnl"),
        noteId: p.id,
        taskId,
        createdAt: nowIso(),
      };
      await putRow("taskNoteLinks", row);
      return row;
    }
  }
  {
    const p = hit("/api/notes/:id/tags/:tagId");
    if (p && m === "POST") {
      const tag = await getById("noteTags", p.tagId);
      if (!tag) notFound();
      const link = {
        id: newId("ntag"),
        noteId: p.id,
        tagId: p.tagId,
        createdAt: nowIso(),
      };
      await putRow("noteTagLinks", link);
      return { link, tag };
    }
    if (p && m === "DELETE") {
      const links = await getAll<{ id: string; noteId: string; tagId: string }>(
        "noteTagLinks",
      );
      for (const l of links.filter((x) => x.noteId === p.id && x.tagId === p.tagId)) {
        await deleteRow("noteTagLinks", l.id);
      }
      return { ok: true };
    }
  }
  {
    const p = hit("/api/notes/:id");
    if (p && m === "GET") {
      const note = await getById("notes", p.id);
      if (!note) notFound();
      const outgoing = (await getAll<{ id: string; sourceNoteId: string }>("noteLinks")).filter(
        (l) => l.sourceNoteId === p.id,
      );
      const backlinks = (await getAll<{ id: string; targetNoteId?: string | null }>("noteLinks")).filter(
        (l) => l.targetNoteId === p.id,
      );
      const relatedTasks = (
        await getAll<{ id: string; noteId: string }>("taskNoteLinks")
      ).filter((l) => l.noteId === p.id);
      const tagLinks = (await getAll<{ id: string; noteId: string; tagId: string }>("noteTagLinks")).filter(
        (l) => l.noteId === p.id,
      );
      const tags = [];
      for (const l of tagLinks) {
        const tag = await getById("noteTags", l.tagId);
        if (tag) tags.push(tag);
      }
      return { note, outgoing, backlinks, relatedTasks, tags };
    }
    if (p && m === "PATCH") {
      const existing = await getById<Record<string, unknown> & { id: string; title: string; content?: string }>(
        "notes",
        p.id,
      );
      if (!existing) notFound();
      const next = { ...existing, ...b, updatedAt: nowIso() };
      await putRow("notes", next);
      await rebuildNoteLinks(
        next.id,
        String(next.title),
        String(next.content ?? ""),
      );
      return next;
    }
    if (p && m === "DELETE") {
      await deleteRow("notes", p.id);
      return { ok: true };
    }
  }

  if (m === "GET" && pathname === "/api/note-tags") return getAll("noteTags");
  if (m === "POST" && pathname === "/api/note-tags") {
    const name = str(b.name)?.trim();
    if (!name) badRequest("Name is required");
    const row = {
      id: newId("ntag"),
      userId: LOCAL_USER_ID,
      name,
      color: (b.color as string | null) ?? null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    await putRow("noteTags", row);
    return row;
  }
  {
    const p = hit("/api/note-tags/:id");
    if (p && m === "PATCH") {
      const existing = await getById<Record<string, unknown> & { id: string }>("noteTags", p.id);
      if (!existing) notFound();
      const next = { ...existing, ...b, updatedAt: nowIso() };
      await putRow("noteTags", next);
      return next;
    }
    if (p && m === "DELETE") {
      await deleteRow("noteTags", p.id);
      return { ok: true };
    }
  }

  if (m === "GET" && pathname === "/api/calendars") {
    const rows = await getAll<{ id: string; name: string }>("calendars");
    return [...rows].sort((a, b) => a.name.localeCompare(b.name));
  }
  {
    const p = hit("/api/calendars/:id");
    if (p && m === "PATCH") {
      const existing = await getById<Record<string, unknown> & { id: string }>("calendars", p.id);
      if (!existing) notFound();
      const next = {
        ...existing,
        isVisible: bool(b.isVisible) ?? existing.isVisible,
        name: str(b.name) ?? existing.name,
        color: str(b.color) ?? existing.color,
        agentPermission: str(b.agentPermission) ?? existing.agentPermission,
        updatedAt: nowIso(),
      };
      await putRow("calendars", next);
      return next;
    }
  }

  if (m === "GET" && pathname === "/api/events") {
    const start = search.get("start");
    const end = search.get("end");
    const calendarId = search.get("calendarId");
    const trash = search.get("trash") === "1";
    let rows = await getAll<{
      id: string;
      startTime: string;
      endTime: string;
      calendarId: string;
      deletedAt?: string | null;
    }>("events");
    rows = rows.filter((e) => (trash ? e.deletedAt : !e.deletedAt));
    if (calendarId) rows = rows.filter((e) => e.calendarId === calendarId);
    if (start) rows = rows.filter((e) => e.endTime >= start);
    if (end) rows = rows.filter((e) => e.startTime <= end);
    return rows;
  }
  if (m === "POST" && pathname === "/api/events") {
    const title = str(b.title)?.trim();
    const calendarId = str(b.calendarId);
    const startTime = str(b.startTime);
    const endTime = str(b.endTime);
    if (!title || !calendarId || !startTime || !endTime) {
      badRequest("calendarId, title, startTime, and endTime are required");
    }
    const ts = nowIso();
    const row = {
      id: newId("event"),
      userId: LOCAL_USER_ID,
      calendarId,
      title,
      description: (b.description as string | null) ?? null,
      location: (b.location as string | null) ?? null,
      meetingUrl: (b.meetingUrl as string | null) ?? null,
      startTime,
      endTime,
      timezone: (b.timezone as string | null) ?? null,
      allDay: bool(b.allDay) ?? false,
      recurrenceRule: null,
      recurrenceParentId: null,
      status: null,
      externalEventId: null,
      deletedAt: null,
      createdAt: ts,
      updatedAt: ts,
    };
    await putRow("events", row);
    return row;
  }
  {
    const p = hit("/api/events/:id/restore");
    if (p && m === "POST") {
      const existing = await getById<Record<string, unknown> & { id: string }>("events", p.id);
      if (!existing) notFound();
      const next = { ...existing, deletedAt: null, updatedAt: nowIso() };
      await putRow("events", next);
      return next;
    }
  }
  {
    const p = hit("/api/events/:id/purge");
    if (p && m === "DELETE") {
      await deleteRow("events", p.id);
      return { ok: true };
    }
  }
  {
    const p = hit("/api/events/:id");
    if (p && m === "PATCH") {
      const existing = await getById<Record<string, unknown> & { id: string }>("events", p.id);
      if (!existing) notFound();
      const next = { ...existing, ...b, updatedAt: nowIso() };
      await putRow("events", next);
      return next;
    }
    if (p && m === "DELETE") {
      const existing = await getById<Record<string, unknown> & { id: string }>("events", p.id);
      if (!existing) notFound();
      const ts = nowIso();
      await putRow("events", { ...existing, deletedAt: ts, updatedAt: ts });
      return { ok: true };
    }
  }

  if (m === "GET" && pathname === "/api/planning-blocks") {
    const start = search.get("start");
    const end = search.get("end");
    const taskId = search.get("taskId");
    const visible = new Set(
      (await allTasks()).filter((t) => !t.deletedAt).map((t) => t.id),
    );
    let rows = (await getAll<{ id: string; taskId: string; startTime: string; endTime: string }>(
      "planningBlocks",
    )).filter((bl) => visible.has(bl.taskId));
    if (taskId) rows = rows.filter((bl) => bl.taskId === taskId);
    if (start) rows = rows.filter((bl) => bl.endTime >= start);
    if (end) rows = rows.filter((bl) => bl.startTime <= end);
    rows.sort((a, b) => a.startTime.localeCompare(b.startTime));
    return rows;
  }
  if (m === "POST" && pathname === "/api/planning-blocks") {
    const taskId = str(b.taskId);
    const startTime = str(b.startTime);
    const endTime = str(b.endTime);
    if (!taskId || !startTime || !endTime) badRequest("taskId, startTime, and endTime are required");
    const task = await getById<TaskRow>("tasks", taskId);
    if (!task) notFound("Task not found");
    if (!isOpenTaskStatus(task.status) || task.archived) {
      badRequest("Can only schedule open tasks");
    }
    const cal =
      (str(b.calendarId) && (await getById("calendars", str(b.calendarId)!))) ||
      (await planningCalendar());
    if (!cal) badRequest("No planning calendar");
    const ts = nowIso();
    const row = {
      id: newId("pblk"),
      userId: LOCAL_USER_ID,
      taskId,
      calendarId: cal.id,
      startTime,
      endTime,
      externalEventId: null,
      status: "scheduled",
      createdAt: ts,
      updatedAt: ts,
    };
    await putRow("planningBlocks", row);
    return row;
  }
  {
    const p = hit("/api/planning-blocks/:id/complete");
    if (p && m === "POST") {
      const existing = await getById<Record<string, unknown> & { id: string }>(
        "planningBlocks",
        p.id,
      );
      if (!existing) notFound();
      const next = { ...existing, status: "completed", updatedAt: nowIso() };
      await putRow("planningBlocks", next);
      return { ok: true };
    }
  }
  {
    const p = hit("/api/planning-blocks/:id");
    if (p && m === "PATCH") {
      const existing = await getById<Record<string, unknown> & { id: string }>(
        "planningBlocks",
        p.id,
      );
      if (!existing) notFound();
      const next = { ...existing, ...b, updatedAt: nowIso() };
      await putRow("planningBlocks", next);
      return next;
    }
    if (p && m === "DELETE") {
      await deleteRow("planningBlocks", p.id);
      return { ok: true };
    }
  }

  if (m === "GET" && pathname === "/api/reminders") {
    let rows = await getAll<{
      id: string;
      fireAt: string;
      objectType?: string;
    }>("reminders");
    if (search.get("upcoming") === "1") {
      const now = nowIso();
      rows = rows.filter((r) => r.fireAt >= now);
    }
    if (search.get("standalone") === "1") {
      rows = rows.filter((r) => r.objectType === "standalone");
    }
    rows.sort((a, b) => a.fireAt.localeCompare(b.fireAt));
    return rows;
  }
  if (m === "POST" && pathname === "/api/reminders") {
    const fireAt = str(b.fireAt);
    if (!fireAt) badRequest("fireAt is required");
    const ts = nowIso();
    const row = {
      id: newId("rem"),
      userId: LOCAL_USER_ID,
      objectType: str(b.objectType) ?? (str(b.taskId) ? "task" : "standalone"),
      objectId: str(b.objectId) ?? str(b.taskId) ?? "",
      title: str(b.title) ?? "Reminder",
      fireAt,
      minutesBefore: num(b.minutesBefore) ?? 0,
      taskId: (b.taskId as string | null) ?? null,
      planningBlockId: (b.planningBlockId as string | null) ?? null,
      folderId: (b.folderId as string | null) ?? null,
      deliveredAt: null,
      createdAt: ts,
      updatedAt: ts,
    };
    await putRow("reminders", row);
    return row;
  }
  {
    const p = hit("/api/reminders/:id/snooze");
    if (p && m === "POST") {
      const existing = await getById<Record<string, unknown> & { id: string; fireAt: string }>(
        "reminders",
        p.id,
      );
      if (!existing) notFound();
      let fireAt = existing.fireAt;
      if (str(b.until)) fireAt = str(b.until)!;
      else {
        const mins = num(b.minutes) ?? 10;
        fireAt = new Date(Date.now() + mins * 60_000).toISOString();
      }
      const next = { ...existing, fireAt, deliveredAt: null, updatedAt: nowIso() };
      await putRow("reminders", next);
      return next;
    }
  }
  {
    const p = hit("/api/reminders/:id");
    if (p && m === "PATCH") {
      const existing = await getById<Record<string, unknown> & { id: string }>("reminders", p.id);
      if (!existing) notFound();
      const next = { ...existing, ...b, updatedAt: nowIso() };
      await putRow("reminders", next);
      return next;
    }
    if (p && m === "DELETE") {
      await deleteRow("reminders", p.id);
      return { ok: true };
    }
  }

  if (m === "GET" && pathname === "/api/work/status") return work.getWorkStatus();
  if (m === "GET" && pathname === "/api/work/dashboard") {
    const s = await work.getWorkStatus();
    return s.dashboard;
  }
  if (m === "GET" && pathname === "/api/work/goal") {
    const s = await work.getWorkStatus();
    return s.goal;
  }
  if (m === "PATCH" && pathname === "/api/work/goal") return work.updateWorkGoal(b);
  if (m === "POST" && pathname === "/api/work/start") return work.startWork(b);
  if (m === "POST" && pathname === "/api/work/pause") return work.pauseWork();
  if (m === "POST" && pathname === "/api/work/resume") return work.resumeWork(b);
  if (m === "POST" && pathname === "/api/work/stop") return work.stopWork();
  if (m === "POST" && pathname === "/api/work/link-task") {
    return work.linkWorkTask((b.taskId as string | null) ?? null, b.note as string | null | undefined);
  }
  if (m === "GET" && pathname === "/api/work/log") {
    const from = search.get("from");
    const to = search.get("to");
    if (!from || !to) badRequest("from and to are required");
    return work.getWorkLog(from, to);
  }
  if (m === "GET" && pathname === "/api/work/timesheet") {
    const view = (search.get("view") ?? "week") as
      | "day"
      | "week"
      | "pay_period"
      | "custom";
    return work.getTimesheet(view, search.get("start") ?? undefined, search.get("end") ?? undefined);
  }
  if (m === "POST" && pathname === "/api/work/intervals") {
    return work.addInterval({
      startTime: str(b.startTime)!,
      endTime: str(b.endTime)!,
      taskId: (b.taskId as string | null) ?? null,
      note: (b.note as string | null) ?? null,
    });
  }
  {
    const p = hit("/api/work/intervals/:id/history");
    if (p && m === "GET") return work.intervalHistory(p.id);
  }
  {
    const p = hit("/api/work/intervals/:id");
    if (p && m === "PATCH") return work.updateInterval(p.id, b);
    if (p && m === "DELETE") return work.removeInterval(p.id);
  }

  if (m === "GET" && pathname === "/api/search") {
    const q = (search.get("q") ?? "").trim().toLowerCase();
    if (!q) return [];
    const results: SearchResult[] = [...matchHelpSearch(q), ...matchSettingsSearch(q)];
    for (const t of await allTasks()) {
      if (t.deletedAt) continue;
      if (
        t.title.toLowerCase().includes(q) ||
        (t.description ?? "").toLowerCase().includes(q)
      ) {
        results.push({
          type: "task",
          id: t.id,
          title: t.title,
          subtitle: t.status ?? null,
          href: `/tasks?q=${encodeURIComponent(t.title)}`,
        });
      }
    }
    for (const n of await getAll<{ id: string; title: string; content?: string }>("notes")) {
      if (
        n.title.toLowerCase().includes(q) ||
        String(n.content ?? "").toLowerCase().includes(q)
      ) {
        results.push({
          type: "note",
          id: n.id,
          title: n.title,
          subtitle: "Note",
          href: `/notes/${n.id}`,
        });
      }
    }
    for (const p of await getAll<{ id: string; name: string; status?: string }>("projects")) {
      if (p.name.toLowerCase().includes(q)) {
        results.push({
          type: "project",
          id: p.id,
          title: p.name,
          subtitle: p.status ?? null,
          href: `/projects/${p.id}`,
        });
      }
    }
    return results;
  }

  if (m === "GET" && pathname === "/api/knowledge/graph") {
    const notes = await getAll<{ id: string; title: string; content?: string; contentFormat?: string; updatedAt?: string }>(
      "notes",
    );
    const links = await getAll<{
      id: string;
      sourceNoteId: string;
      targetNoteId: string | null;
      targetTitle: string;
    }>("noteLinks");
    return {
      nodes: notes.map((n) => ({
        id: n.id,
        title: n.title,
        blurb: String(n.content ?? "").slice(0, 80),
        contentFormat: n.contentFormat ?? "markdown",
        updatedAt: n.updatedAt ?? nowIso(),
      })),
      edges: links.map((l) => ({
        id: l.id,
        sourceNoteId: l.sourceNoteId,
        targetNoteId: l.targetNoteId,
        targetTitle: l.targetTitle,
        resolved: Boolean(l.targetNoteId),
      })),
      unresolved: links
        .filter((l) => !l.targetNoteId)
        .map((l) => ({
          id: l.id,
          sourceNoteId: l.sourceNoteId,
          sourceTitle: notes.find((n) => n.id === l.sourceNoteId)?.title ?? "",
          targetTitle: l.targetTitle,
        })),
      focusId: search.get("focus") ?? null,
      stats: {
        notes: notes.length,
        links: links.length,
        resolved: links.filter((l) => l.targetNoteId).length,
        unresolved: links.filter((l) => !l.targetNoteId).length,
      },
    };
  }
  if (m === "GET" && pathname === "/api/knowledge/suggest") {
    const q = (search.get("q") ?? "").toLowerCase();
    return (await getAll<{ id: string; title: string }>("notes"))
      .filter((n) => !q || n.title.toLowerCase().includes(q))
      .slice(0, 20)
      .map((n) => ({ id: n.id, title: n.title }));
  }
  if (m === "POST" && pathname === "/api/knowledge/define") {
    const term = str(b.term)?.trim();
    if (!term) badRequest("term is required");
    const notes = await getAll<{ id: string; title: string }>("notes");
    const existing = notes.find((n) => n.title.toLowerCase() === term.toLowerCase());
    if (existing) return { note: existing, created: false, wiki: `[[${existing.title}]]` };
    const ts = nowIso();
    const notebooks = await getAll<{ id: string }>("notebooks");
    const sections = await getAll<{ id: string; notebookId: string }>("noteSections");
    const row = {
      id: newId("note"),
      userId: LOCAL_USER_ID,
      projectId: null,
      folderId: (b.folderId as string | null) ?? null,
      notebookId: notebooks[0]?.id ?? null,
      sectionId: sections[0]?.id ?? null,
      title: term,
      content: str(b.definition) ?? `# ${term}\n`,
      contentFormat: "markdown",
      color: null,
      pinned: false,
      archived: false,
      sortOrder: 0,
      createdAt: ts,
      updatedAt: ts,
    };
    await putRow("notes", row);
    return { note: row, created: true, wiki: `[[${term}]]` };
  }
  if (m === "POST" && pathname === "/api/knowledge/relate") {
    const fromNoteId = str(b.fromNoteId);
    const toTitle = str(b.toTitle)?.trim();
    if (!fromNoteId || !toTitle) badRequest("fromNoteId and toTitle are required");
    const from = await getById<{ id: string; content?: string; title: string }>("notes", fromNoteId);
    if (!from) notFound();
    const insertion = `[[${toTitle}]]`;
    const next = {
      ...from,
      content: `${from.content ?? ""}\n\nSee ${insertion}`,
      updatedAt: nowIso(),
    };
    await putRow("notes", next);
    await rebuildNoteLinks(from.id, from.title, String(next.content));
    const target =
      (await getAll<{ id: string; title: string }>("notes")).find(
        (n) => n.title.toLowerCase() === toTitle.toLowerCase(),
      ) ?? next;
    return { target, created: false, wiki: insertion, insertion };
  }

  if (m === "GET" && pathname === "/api/flashcards/stats") {
    const cards = await getAll<{ id: string; dueAt?: string }>("flashcards");
    const now = nowIso();
    return {
      due: cards.filter((c) => !c.dueAt || c.dueAt <= now).length,
      total: cards.length,
      decks: (await getAll("flashcardDecks")).length,
    };
  }
  if (m === "GET" && pathname === "/api/flashcards/decks") {
    const decks = await getAll<{ id: string }>("flashcardDecks");
    const cards = await getAll<{ id: string; deckId: string; dueAt?: string }>("flashcards");
    const now = nowIso();
    return decks.map((d) => {
      const mine = cards.filter((c) => c.deckId === d.id);
      return {
        ...d,
        cardCount: mine.length,
        dueCount: mine.filter((c) => !c.dueAt || c.dueAt <= now).length,
      };
    });
  }
  if (m === "POST" && pathname === "/api/flashcards/decks") {
    const name = str(b.name)?.trim();
    if (!name) badRequest("Name is required");
    const ts = nowIso();
    const row = {
      id: newId("deck"),
      userId: LOCAL_USER_ID,
      name,
      language: str(b.language) ?? "en",
      createdAt: ts,
      updatedAt: ts,
    };
    await putRow("flashcardDecks", row);
    return row;
  }
  {
    const p = hit("/api/flashcards/decks/:id");
    if (p && m === "PATCH") {
      const existing = await getById<Record<string, unknown> & { id: string }>(
        "flashcardDecks",
        p.id,
      );
      if (!existing) notFound();
      const next = { ...existing, ...b, updatedAt: nowIso() };
      await putRow("flashcardDecks", next);
      return next;
    }
    if (p && m === "DELETE") {
      await deleteRow("flashcardDecks", p.id);
      return { ok: true };
    }
  }
  if (m === "GET" && pathname === "/api/flashcards/cards") {
    let rows = await getAll<{ id: string; deckId?: string; noteId?: string }>("flashcards");
    const deckId = search.get("deckId");
    const noteId = search.get("noteId");
    if (deckId) rows = rows.filter((c) => c.deckId === deckId);
    if (noteId) rows = rows.filter((c) => c.noteId === noteId);
    if (search.get("due") === "1") {
      const now = nowIso();
      rows = rows.filter((c) => !("dueAt" in c) || !c.dueAt || String(c.dueAt) <= now);
    }
    return rows;
  }
  if (m === "GET" && pathname === "/api/flashcards/due") {
    const now = nowIso();
    const deckId = search.get("deckId");
    const limit = Number(search.get("limit") ?? 20);
    const decks = await getAll<{ id: string; name: string }>("flashcardDecks");
    let cards = (await getAll<Record<string, unknown> & { id: string; deckId: string; dueAt?: string; front?: string; back?: string }>(
      "flashcards",
    )).filter((c) => !c.dueAt || c.dueAt <= now);
    if (deckId) cards = cards.filter((c) => c.deckId === deckId);
    return cards.slice(0, limit).map((c) => ({
      ...c,
      displayFront: c.front,
      displayBack: c.back,
      deckName: decks.find((d) => d.id === c.deckId)?.name ?? "",
      effectiveLanguage: "en",
    }));
  }
  if (m === "POST" && pathname === "/api/flashcards/cards") {
    const ts = nowIso();
    const row = {
      id: newId("card"),
      userId: LOCAL_USER_ID,
      deckId: str(b.deckId),
      noteId: (b.noteId as string | null) ?? null,
      front: str(b.front) ?? "",
      back: str(b.back) ?? "",
      easeFactor: 2500,
      intervalDays: 0,
      repetitions: 0,
      dueAt: ts,
      lastReviewedAt: null,
      createdAt: ts,
      updatedAt: ts,
    };
    await putRow("flashcards", row);
    return row;
  }
  if (m === "POST" && pathname === "/api/flashcards/tts") {
    badRequest("Cloud TTS needs a signed-in account. Browser speech still works.");
  }
  {
    const p = hit("/api/flashcards/cards/:id/review");
    if (p && m === "POST") {
      const existing = await getById<Record<string, unknown> & { id: string; easeFactor?: number; intervalDays?: number; repetitions?: number }>(
        "flashcards",
        p.id,
      );
      if (!existing) notFound();
      const grade = str(b.grade) ?? "good";
      const sm2 = applySm2(
        {
          easeFactor: existing.easeFactor ?? 2500,
          intervalDays: existing.intervalDays ?? 0,
          repetitions: existing.repetitions ?? 0,
        },
        grade,
      );
      const next = { ...existing, ...sm2, updatedAt: nowIso() };
      await putRow("flashcards", next);
      return next;
    }
  }
  {
    const p = hit("/api/flashcards/cards/:id");
    if (p && m === "PATCH") {
      const existing = await getById<Record<string, unknown> & { id: string }>(
        "flashcards",
        p.id,
      );
      if (!existing) notFound();
      const next = { ...existing, ...b, updatedAt: nowIso() };
      await putRow("flashcards", next);
      return next;
    }
    if (p && m === "DELETE") {
      await deleteRow("flashcards", p.id);
      return { ok: true };
    }
  }

  if (m === "GET" && pathname === "/api/time/summary") return [];
  if (m === "GET" && pathname === "/api/time/entries") return [];
  if (m === "GET" && pathname === "/api/time/running") {
    return (await allTasks()).filter((t) => t.timerStartedAt);
  }
  if (m === "POST" && pathname === "/api/time/start") {
    const taskId = str(b.taskId);
    if (!taskId) badRequest("taskId is required");
    const t = await getById<TaskRow>("tasks", taskId);
    if (!t) notFound();
    const next = { ...t, timerStartedAt: nowIso(), updatedAt: nowIso() };
    await putRow("tasks", next);
    return next;
  }
  if (m === "POST" && pathname === "/api/time/stop") {
    const running = (await allTasks()).find((t) => t.timerStartedAt);
    if (!running) badRequest("No running timer");
    const ts = nowIso();
    const minutes = Math.max(
      1,
      Math.round((Date.parse(ts) - Date.parse(running.timerStartedAt!)) / 60_000),
    );
    const entry = {
      id: newId("tme"),
      userId: LOCAL_USER_ID,
      taskId: running.id,
      minutes,
      note: (b.note as string | null) ?? null,
      startedAt: running.timerStartedAt,
      endedAt: ts,
      createdAt: ts,
      updatedAt: ts,
    };
    await putRow("timeEntries", entry);
    const task = {
      ...running,
      timerStartedAt: null,
      actualMinutes: (running.actualMinutes ?? 0) + minutes,
      updatedAt: ts,
    };
    await putRow("tasks", task);
    return { task, entry };
  }
  if (m === "GET" && pathname === "/api/time/report") {
    return { groupBy: search.get("groupBy") ?? "day", totalMinutes: 0, rows: [] };
  }
  {
    const p = hit("/api/time/entries/:id");
    if (p && m === "PATCH") {
      const existing = await getById<Record<string, unknown> & { id: string }>(
        "timeEntries",
        p.id,
      );
      if (!existing) notFound();
      const next = { ...existing, ...b, updatedAt: nowIso() };
      await putRow("timeEntries", next);
      return { ...next, taskTitle: "", projectId: null, projectName: null };
    }
    if (p && m === "DELETE") {
      await deleteRow("timeEntries", p.id);
      return { ok: true };
    }
  }

  if (m === "GET" && pathname === "/api/dependencies") {
    let rows = await getAll<{ id: string; projectId?: string }>("taskDependencies");
    const projectId = search.get("projectId");
    if (projectId) rows = rows.filter((d) => d.projectId === projectId);
    return rows;
  }
  if (m === "POST" && pathname === "/api/dependencies") {
    const row = {
      id: newId("dep"),
      userId: LOCAL_USER_ID,
      predecessorId: str(b.predecessorId),
      successorId: str(b.successorId),
      createdAt: nowIso(),
    };
    await putRow("taskDependencies", row);
    return row;
  }
  {
    const p = hit("/api/dependencies/:id");
    if (p && m === "DELETE") {
      await deleteRow("taskDependencies", p.id);
      return { ok: true };
    }
  }

  if (m === "GET" && pathname === "/api/analytics/summary") {
    const tasks = await allTasks();
    const open = tasks.filter((t) => !t.deletedAt && isOpenTaskStatus(t.status));
    return {
      tasksOpen: open.length,
      tasksCompleted: tasks.filter((t) => t.status === "completed").length,
      tasksCompletedThisWeek: 0,
      projectsActive: (await getAll<{ id: string; archived?: boolean }>("projects")).filter((p) => !p.archived)
        .length,
      goalsActive: (await getAll<{ id: string; archived?: boolean }>("goals")).filter((g) => !g.archived)
        .length,
      plannedMinutesThisWeek: 0,
      actualMinutesThisWeek: 0,
      estimatedMinutesOpen: open.reduce((s, t) => s + (t.estimatedMinutes ?? 0), 0),
      completionRate: 0,
      streakDays: 0,
      byStatus: {},
      completionsByDay: [],
      plannedVsActualByDay: [],
    };
  }

  if (m === "GET" && pathname === "/api/ai-scheduling/suggestions") {
    return { suggestions: [], count: 0, heuristic: true };
  }
  if (m === "GET" && pathname === "/api/ai-scheduling/prefs") {
    return (await defaultSettings()).schedulingPrefs ?? {};
  }
  if (m === "POST" && pathname === "/api/ai-scheduling/apply") {
    return { created: [], count: 0, blockIds: [], undo: { blockIds: [] } };
  }
  if (m === "POST" && pathname === "/api/ai-scheduling/undo") {
    return { ok: true, deleted: 0, blockIds: [] };
  }

  if (m === "GET" && pathname === "/api/collaboration/users") {
    return [localGuestUser()];
  }
  {
    const p = hit("/api/collaboration/projects/:id/members");
    if (p && m === "GET") {
      return {
        projectId: p.id,
        ownerUserId: LOCAL_USER_ID,
        shareToken: null,
        access: "owner",
        members: [],
      };
    }
  }
  {
    const p = hit("/api/collaboration/projects/:id/share");
    if (p && m === "POST") {
      badRequest("Sharing needs a signed-in cloud account");
    }
  }
  {
    const p = hit("/api/collaboration/projects/:id/unshare");
    if (p && m === "POST") return { ok: true };
  }

  if (m === "GET" && pathname === "/api/integrations/google/status") {
    return { linked: false, calendarLinked: false, email: null };
  }
  if (m === "POST" && pathname === "/api/integrations/google/sync") {
    badRequest("Google Calendar sync needs a signed-in cloud account");
  }

  if (m === "GET" && pathname === "/api/notifications/pending") {
    const now = nowIso();
    const due = (
      await getAll<{
        id: string;
        title?: string;
        fireAt: string;
        deliveredAt?: string | null;
        taskId?: string | null;
      }>("reminders")
    ).filter((r) => !r.deliveredAt && r.fireAt <= now);
    return due.map((r) => ({
      id: r.id,
      title: r.title ?? "Reminder",
      body: null,
      href: r.taskId ? "/tasks" : "/reminders",
    }));
  }
  {
    const p = hit("/api/notifications/:id/ack");
    if (p && m === "POST") {
      const rem = await getById<Record<string, unknown> & { id: string }>("reminders", p.id);
      if (rem) {
        await putRow("reminders", { ...rem, deliveredAt: nowIso(), updatedAt: nowIso() });
      }
      return { ok: true };
    }
  }

  if (m === "GET" && pathname === "/api/push/vapid-public-key") {
    return { publicKey: null };
  }
  if (m === "POST" && pathname === "/api/devices") {
    return { ok: true };
  }

  throw new LocalHttpError(`Local mode does not implement ${m} ${pathname}`, 404);
}
