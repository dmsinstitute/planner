import { Hono } from "hono";
import { and, asc, eq, sql } from "drizzle-orm";
import {
  CreateFolderInputSchema,
  CreateTaskInputSchema,
  DEFAULT_ESTIMATED_MINUTES,
  isOpenTaskStatus,
  LEARN_MAX_DEPTH,
  OverrideFranklinTaskInputSchema,
  SmartListIdSchema,
  UpdateFolderInputSchema,
  UpdateTaskInputSchema,
} from "@dms/shared";
import { db } from "../db/client.js";
import {
  folders,
  notes,
  planningBlocks,
  projects,
  reminders,
  tasks,
  users,
} from "../db/schema.js";
import {
  hasSchedulableRemaining,
  remainingPlanningMinutes,
  taskBudgetMinutes,
  usedPlanningMinutesByTask,
} from "../lib/planning-budget.js";
import { removeLeftoverScheduledBlocks } from "../lib/remove-planning-block.js";
import {
  collectDescendantIds,
  depthUnderParent,
  foldersById,
  getMaxFolderDepth,
  loadUserFolders,
  maxDepthAfterMove,
  wouldCreateCycle,
} from "../lib/folders.js";
import {
  accessibleProjectIds,
  canAccessProject,
} from "../lib/project-access.js";
import { endOfDay, id, nowIso, startOfDay } from "../util.js";

export const foldersRoute = new Hono();
export const tasksRoute = new Hono();

foldersRoute.get("/", (c) => {
  const user = c.get("user");
  const kind = c.req.query("kind");
  let rows = db
    .select()
    .from(folders)
    .where(eq(folders.userId, user.id))
    .orderBy(asc(folders.sortOrder), asc(folders.name))
    .all();
  if (kind === "task" || kind === "note" || kind === "learn") {
    rows = rows.filter((f) => f.kind === kind);
  }
  return c.json(rows);
});

foldersRoute.post("/", async (c) => {
  const user = c.get("user");
  const body = CreateFolderInputSchema.parse(await c.req.json());
  const parentId = body.parentId ?? null;
  const kind = body.kind ?? "task";
  const all = loadUserFolders(user.id);
  const byId = foldersById(all);

  if (parentId) {
    const parent = byId.get(parentId);
    if (!parent || parent.userId !== user.id) {
      return c.json({ error: "Parent folder not found" }, 400);
    }
    if (parent.kind !== kind) {
      return c.json({ error: "Parent folder kind mismatch" }, 400);
    }
  }

  const depth = depthUnderParent(parentId, byId);
  const maxDepth =
    kind === "learn"
      ? Math.max(LEARN_MAX_DEPTH, getMaxFolderDepth(user.id))
      : getMaxFolderDepth(user.id);
  if (depth > maxDepth) {
    return c.json(
      {
        error: `Folder nesting exceeds maximum depth of ${maxDepth}`,
        maxFolderDepth: maxDepth,
        attemptedDepth: depth,
      },
      400,
    );
  }

  const ts = nowIso();
  const siblings = all.filter(
    (f) => f.parentId === parentId && f.kind === kind && !f.isInbox,
  );
  const maxOrder = siblings.reduce(
    (m, f) => Math.max(m, f.sortOrder ?? 0),
    -1,
  );
  const row = {
    id: id("folder"),
    userId: user.id,
    parentId,
    name: body.name,
    kind,
    sortOrder: maxOrder + 1,
    isInbox: false,
    meta: body.meta ?? null,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(folders).values(row).run();
  return c.json(row, 201);
});

foldersRoute.patch("/:folderId", async (c) => {
  const user = c.get("user");
  const folderId = c.req.param("folderId");
  const body = UpdateFolderInputSchema.parse(await c.req.json());
  const existing = db
    .select()
    .from(folders)
    .where(and(eq(folders.id, folderId), eq(folders.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  if (existing.isInbox && body.name) {
    return c.json({ error: "Cannot rename Inbox" }, 400);
  }
  if (existing.isInbox && body.parentId !== undefined) {
    return c.json({ error: "Cannot move Inbox" }, 400);
  }

  const all = loadUserFolders(user.id);
  const byId = foldersById(all);
  const nextParentId =
    body.parentId === undefined ? existing.parentId : body.parentId;

  if (nextParentId) {
    const parent = byId.get(nextParentId);
    if (!parent) {
      return c.json({ error: "Parent folder not found" }, 400);
    }
    if (parent.kind !== existing.kind) {
      return c.json({ error: "Parent folder kind mismatch" }, 400);
    }
  }

  if (
    body.parentId !== undefined &&
    wouldCreateCycle(folderId, nextParentId, byId)
  ) {
    return c.json(
      { error: "Cannot move a folder into itself or a descendant" },
      400,
    );
  }

  if (body.parentId !== undefined && nextParentId !== existing.parentId) {
    const maxDepth =
      existing.kind === "learn"
        ? Math.max(LEARN_MAX_DEPTH, getMaxFolderDepth(user.id))
        : getMaxFolderDepth(user.id);
    const resulting = maxDepthAfterMove(folderId, nextParentId, all, byId);
    if (resulting > maxDepth) {
      return c.json(
        {
          error: `Moving this folder would exceed maximum nesting depth of ${maxDepth}`,
          maxFolderDepth: maxDepth,
          attemptedDepth: resulting,
        },
        400,
      );
    }
  }

  const updated = {
    ...existing,
    name: body.name ?? existing.name,
    parentId: nextParentId,
    sortOrder: body.sortOrder ?? existing.sortOrder,
    meta: body.meta === undefined ? existing.meta : body.meta,
    updatedAt: nowIso(),
  };
  db.update(folders)
    .set({
      name: updated.name,
      meta: updated.meta,
      parentId: updated.parentId,
      sortOrder: updated.sortOrder,
      updatedAt: updated.updatedAt,
    })
    .where(eq(folders.id, folderId))
    .run();
  return c.json(updated);
});

foldersRoute.delete("/:folderId", (c) => {
  const user = c.get("user");
  const folderId = c.req.param("folderId");
  const existing = db
    .select()
    .from(folders)
    .where(and(eq(folders.id, folderId), eq(folders.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  if (existing.isInbox) return c.json({ error: "Cannot delete Inbox" }, 400);

  const all = loadUserFolders(user.id);
  const toDelete = collectDescendantIds(folderId, all);
  const ts = nowIso();
  for (const delId of toDelete) {
    db.update(tasks)
      .set({ folderId: null, updatedAt: ts })
      .where(eq(tasks.folderId, delId))
      .run();
    db.update(notes)
      .set({ folderId: null, updatedAt: ts })
      .where(eq(notes.folderId, delId))
      .run();
    db.update(reminders)
      .set({ folderId: null, updatedAt: ts })
      .where(eq(reminders.folderId, delId))
      .run();
    db.update(projects)
      .set({ folderId: null, updatedAt: ts })
      .where(eq(projects.folderId, delId))
      .run();
  }
  for (const delId of toDelete) {
    db.delete(folders).where(eq(folders.id, delId)).run();
  }
  return c.json({ ok: true, deletedCount: toDelete.size });
});

tasksRoute.get("/", (c) => {
  const user = c.get("user");
  const list = c.req.query("list");
  const folderId = c.req.query("folderId");
  const projectId = c.req.query("projectId");
  const contextId = c.req.query("contextId");
  const parentTaskId = c.req.query("parentTaskId");
  const includeDescendants =
    c.req.query("includeDescendants") === "1" ||
    c.req.query("includeDescendants") === "true";
  const q = c.req.query("q");
  const status = c.req.query("status");
  const trash = c.req.query("trash") === "1";
  const includeSubtasks = c.req.query("includeSubtasks") === "1";

  const sharedProjectIds = accessibleProjectIds(user.id);

  // Own tasks (any project / inbox) + tasks on projects the user can access
  let rows = db
    .select()
    .from(tasks)
    .orderBy(asc(tasks.sortOrder), asc(tasks.createdAt))
    .all()
    .filter(
      (t) =>
        t.userId === user.id ||
        (t.projectId != null && sharedProjectIds.has(t.projectId)),
    );
  rows = rows.filter((t) =>
    trash
      ? t.userId === user.id && t.deletedAt != null
      : t.deletedAt == null,
  );

  // Filter by parentTaskId: explicit param, or default to root-only
  if (parentTaskId) {
    rows = rows.filter((t) => t.parentTaskId === parentTaskId);
  } else if (!includeSubtasks) {
    // Default: only show root tasks (no parent)
    rows = rows.filter((t) => t.parentTaskId == null);
  }

  if (q) {
    const needle = q.toLowerCase();
    rows = rows.filter(
      (t) =>
        t.title.toLowerCase().includes(needle) ||
        (t.description ?? "").toLowerCase().includes(needle),
    );
  }

  if (contextId) {
    const projectRows = db
      .select({ id: projects.id, contextId: projects.contextId })
      .from(projects)
      .all();
    const projectContext = new Map(
      projectRows.map((p) => [p.id, p.contextId ?? null]),
    );
    if (contextId === "none" || contextId === "null") {
      rows = rows.filter((t) => {
        if (!t.projectId) return true;
        return !projectContext.get(t.projectId);
      });
    } else {
      // Area filter: tasks on projects in this area + unassigned (no project)
      rows = rows.filter((t) => {
        if (!t.projectId) return true;
        return projectContext.get(t.projectId) === contextId;
      });
    }
  }

  if (projectId) {
    if (!canAccessProject(user.id, projectId)) {
      return c.json({ error: "Not found" }, 404);
    }
    rows = rows.filter(
      (t) => t.projectId === projectId && !t.archived && isOpenTaskStatus(t.status),
    );
  }

  if (folderId) {
    let allowed = new Set<string>([folderId]);
    if (includeDescendants) {
      const all = loadUserFolders(user.id);
      allowed = collectDescendantIds(folderId, all);
    }
    rows = rows.filter(
      (t) =>
        t.folderId != null &&
        allowed.has(t.folderId) &&
        !t.archived &&
        isOpenTaskStatus(t.status),
    );
  }

  if (status) {
    rows = rows.filter((t) => t.status === status);
  }

  const defaultMinutes =
    db
      .select({ defaultEstimatedMinutes: users.defaultEstimatedMinutes })
      .from(users)
      .where(eq(users.id, user.id))
      .get()?.defaultEstimatedMinutes ?? DEFAULT_ESTIMATED_MINUTES;
  const usedByTask = usedPlanningMinutesByTask(
    db
      .select({
        taskId: planningBlocks.taskId,
        startTime: planningBlocks.startTime,
        endTime: planningBlocks.endTime,
        status: planningBlocks.status,
      })
      .from(planningBlocks)
      .where(eq(planningBlocks.userId, user.id))
      .all(),
  );

  if (list) {
    const parsed = SmartListIdSchema.safeParse(list);
    if (parsed.success) {
      const todayStart = startOfDay().toISOString();
      const todayEnd = endOfDay().toISOString();
      const inbox = db
        .select()
        .from(folders)
        .where(and(eq(folders.userId, user.id), eq(folders.isInbox, true)))
        .get();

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

  // Compute subtask progress for parent tasks
  const allChildren = db
    .select()
    .from(tasks)
    .where(eq(tasks.userId, user.id))
    .all()
    .filter((t) => t.parentTaskId != null && t.deletedAt == null);
  const childByParent = new Map<string, typeof allChildren>();
  for (const child of allChildren) {
    const list = childByParent.get(child.parentTaskId!) ?? [];
    list.push(child);
    childByParent.set(child.parentTaskId!, list);
  }
  const enriched = rows.map((t) => {
    const children = childByParent.get(t.id);
    const budget = taskBudgetMinutes(t.estimatedMinutes, defaultMinutes);
    const scheduledMinutes = usedByTask.get(t.id) ?? 0;
    const remainingMinutes = remainingPlanningMinutes(budget, scheduledMinutes);
    return {
      ...t,
      scheduledMinutes,
      remainingMinutes,
      ...(children && children.length > 0
        ? {
            subtaskProgress: {
              total: children.length,
              completed: children.filter((c) => c.status === "completed")
                .length,
            },
          }
        : {}),
    };
  });

  return c.json(enriched);
});

tasksRoute.post("/", async (c) => {
  const user = c.get("user");
  const body = CreateTaskInputSchema.parse(await c.req.json());
  const ts = nowIso();

  // Validate parentTaskId: must exist, belong to user, and not be nested
  const parentId = body.parentTaskId ?? null;
  let parentTask: typeof tasks.$inferSelect | undefined;
  if (parentId) {
    parentTask = db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, parentId), eq(tasks.userId, user.id)))
      .get();
    if (!parentTask) {
      return c.json({ error: "Parent task not found" }, 400);
    }
    if (parentTask.parentTaskId) {
      return c.json(
        { error: "Subtasks cannot have their own subtasks (max 1 level)" },
        400,
      );
    }
  }

  // Inherit folder/project from parent if not explicitly set
  let folderId = body.folderId ?? null;
  let projectId = body.projectId ?? null;
  if (parentTask) {
    if (!folderId) folderId = parentTask.folderId;
    if (!projectId) projectId = parentTask.projectId;
  }
  if (!folderId && !projectId && !parentId) {
    const inbox = db
      .select()
      .from(folders)
      .where(and(eq(folders.userId, user.id), eq(folders.isInbox, true)))
      .get();
    folderId = inbox?.id ?? null;
  }

  const maxOrder =
    db
      .select({ m: sql<number>`coalesce(max(${tasks.sortOrder}), 0)` })
      .from(tasks)
      .where(eq(tasks.userId, user.id))
      .get()?.m ?? 0;

  const description = body.description ?? body.notes ?? null;

  const row = {
    id: id("task"),
    userId: user.id,
    projectId,
    folderId,
    parentTaskId: parentId,
    title: body.title,
    description,
    status: body.status ?? ("todo" as const),
    priority: body.priority ?? 4,
    estimatedMinutes: body.estimatedMinutes ?? null,
    actualMinutes: body.actualMinutes ?? 0,
    timerStartedAt: null as string | null,
    assigneeUserId: body.assigneeUserId ?? null,
    dueAt: body.dueAt ?? null,
    earliestStart: body.earliestStart ?? null,
    reminderMinutesBefore: body.reminderMinutesBefore ?? null,
    sortOrder: maxOrder + 1,
    archived: false,
    completedAt: null,
    archivedAt: null,
    deletedAt: null as string | null,
    source: "manual" as const,
    gateId: null as string | null,
    blocker: null as string | null,
    nextAction: null as string | null,
    acceptance: null as string | null,
    evidence: null as string | null,
    closedBy: null as string | null,
    manualOverride: false,
    manualOverrideReason: null as string | null,
    franklinState: null as string | null,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(tasks).values(row).run();
  return c.json(row, 201);
});

tasksRoute.get("/:taskId", (c) => {
  const user = c.get("user");
  const taskId = c.req.param("taskId");
  const row = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)))
    .get();
  if (!row) return c.json({ error: "Not found" }, 404);

  // Attach subtasks and progress
  const subtasks = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.parentTaskId, taskId), eq(tasks.userId, user.id)))
    .orderBy(asc(tasks.sortOrder), asc(tasks.createdAt))
    .all()
    .filter((t) => t.deletedAt == null);
  const subtaskProgress = {
    total: subtasks.length,
    completed: subtasks.filter((t) => t.status === "completed").length,
  };

  return c.json({ ...row, subtasks, subtaskProgress });
});

tasksRoute.get("/:taskId/subtasks", (c) => {
  const user = c.get("user");
  const taskId = c.req.param("taskId");
  const parent = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)))
    .get();
  if (!parent) return c.json({ error: "Not found" }, 404);
  const subtasks = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.parentTaskId, taskId), eq(tasks.userId, user.id)))
    .orderBy(asc(tasks.sortOrder), asc(tasks.createdAt))
    .all()
    .filter((t) => t.deletedAt == null);
  return c.json(subtasks);
});

tasksRoute.patch("/:taskId", async (c) => {
  const user = c.get("user");
  const taskId = c.req.param("taskId");
  const body = UpdateTaskInputSchema.parse(await c.req.json());
  const existing = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  const ts = nowIso();
  let completedAt = existing.completedAt;
  let archivedAt = existing.archivedAt;
  let archived = existing.archived;
  let status = body.status ?? existing.status;

  if (body.status === "completed" && existing.status !== "completed") {
    if (existing.source === "generated" && !existing.manualOverride) {
      return c.json(
        {
          error:
            "Generated Franklin tasks cannot be completed by hand. Sync from Franklin, or record a manual override with a reason.",
        },
        400,
      );
    }
    completedAt = ts;
  }
  const completingWholeTask =
    body.status === "completed" && existing.status !== "completed";
  if (
    body.status &&
    isOpenTaskStatus(body.status) &&
    !isOpenTaskStatus(existing.status)
  ) {
    completedAt = null;
  }
  if (body.archived === true) {
    archived = true;
    archivedAt = ts;
  }
  if (body.archived === false) {
    archived = false;
    archivedAt = null;
  }

  const description =
    body.description !== undefined
      ? body.description
      : body.notes !== undefined
        ? body.notes
        : existing.description;

  // Validate parentTaskId on update
  let nextParentTaskId =
    body.parentTaskId === undefined
      ? existing.parentTaskId
      : body.parentTaskId;
  if (
    body.parentTaskId !== undefined &&
    body.parentTaskId !== existing.parentTaskId
  ) {
    if (body.parentTaskId) {
      if (body.parentTaskId === taskId) {
        return c.json({ error: "A task cannot be its own parent" }, 400);
      }
      const parentCandidate = db
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.id, body.parentTaskId),
            eq(tasks.userId, user.id),
          ),
        )
        .get();
      if (!parentCandidate) {
        return c.json({ error: "Parent task not found" }, 400);
      }
      if (parentCandidate.parentTaskId) {
        return c.json(
          { error: "Subtasks cannot have their own subtasks (max 1 level)" },
          400,
        );
      }
      // Prevent making a parent task into a child if it has children
      const hasChildren = db
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.parentTaskId, taskId),
            eq(tasks.userId, user.id),
          ),
        )
        .all()
        .some((t) => t.deletedAt == null);
      if (hasChildren) {
        return c.json(
          {
            error:
              "Cannot make this task a subtask because it has its own subtasks",
          },
          400,
        );
      }
      nextParentTaskId = body.parentTaskId;
    } else {
      nextParentTaskId = null;
    }
  }

  const updated = {
    ...existing,
    title: body.title ?? existing.title,
    description,
    folderId: body.folderId === undefined ? existing.folderId : body.folderId,
    projectId:
      body.projectId === undefined ? existing.projectId : body.projectId,
    parentTaskId: nextParentTaskId,
    priority: body.priority ?? existing.priority,
    estimatedMinutes:
      body.estimatedMinutes === undefined
        ? existing.estimatedMinutes
        : body.estimatedMinutes,
    actualMinutes:
      body.actualMinutes === undefined
        ? (existing.actualMinutes ?? 0)
        : (body.actualMinutes ?? 0),
    timerStartedAt:
      body.timerStartedAt === undefined
        ? existing.timerStartedAt
        : body.timerStartedAt,
    assigneeUserId:
      body.assigneeUserId === undefined
        ? existing.assigneeUserId
        : body.assigneeUserId,
    dueAt: body.dueAt === undefined ? existing.dueAt : body.dueAt,
    earliestStart:
      body.earliestStart === undefined
        ? existing.earliestStart
        : body.earliestStart,
    reminderMinutesBefore:
      body.reminderMinutesBefore === undefined
        ? existing.reminderMinutesBefore
        : body.reminderMinutesBefore,
    sortOrder: body.sortOrder ?? existing.sortOrder,
    status,
    archived,
    completedAt,
    archivedAt,
    updatedAt: ts,
  };

  db.update(tasks)
    .set({
      title: updated.title,
      description: updated.description,
      folderId: updated.folderId,
      projectId: updated.projectId,
      parentTaskId: updated.parentTaskId,
      priority: updated.priority,
      estimatedMinutes: updated.estimatedMinutes,
      actualMinutes: updated.actualMinutes,
      timerStartedAt: updated.timerStartedAt,
      assigneeUserId: updated.assigneeUserId,
      dueAt: updated.dueAt,
      earliestStart: updated.earliestStart,
      reminderMinutesBefore: updated.reminderMinutesBefore,
      sortOrder: updated.sortOrder,
      status: updated.status,
      archived: updated.archived,
      completedAt: updated.completedAt,
      archivedAt: updated.archivedAt,
      updatedAt: updated.updatedAt,
    })
    .where(eq(tasks.id, taskId))
    .run();

  if (completingWholeTask) {
    await removeLeftoverScheduledBlocks(taskId);
  }

  return c.json(updated);
});

tasksRoute.post("/:taskId/complete", async (c) => {
  const user = c.get("user");
  const taskId = c.req.param("taskId");
  const existing = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  if (existing.source === "generated" && !existing.manualOverride) {
    return c.json(
      {
        error:
          "Generated Franklin tasks cannot be completed by hand. Sync from Franklin, or record a manual override with a reason.",
      },
      400,
    );
  }
  const ts = nowIso();
  db.update(tasks)
    .set({
      status: "completed",
      completedAt: ts,
      closedBy: existing.source === "generated" ? user.id : existing.closedBy,
      updatedAt: ts,
    })
    .where(eq(tasks.id, taskId))
    .run();
  await removeLeftoverScheduledBlocks(taskId);
  return c.json({
    ...existing,
    status: "completed",
    completedAt: ts,
    closedBy: existing.source === "generated" ? user.id : existing.closedBy,
    updatedAt: ts,
  });
});

tasksRoute.post("/:taskId/override", async (c) => {
  const user = c.get("user");
  const taskId = c.req.param("taskId");
  const body = OverrideFranklinTaskInputSchema.parse(await c.req.json());
  const existing = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  if (existing.source !== "generated") {
    return c.json(
      { error: "Only generated Franklin tasks support manual override" },
      400,
    );
  }
  const ts = nowIso();
  db.update(tasks)
    .set({
      manualOverride: true,
      manualOverrideReason: body.reason.trim(),
      updatedAt: ts,
    })
    .where(eq(tasks.id, taskId))
    .run();
  return c.json({
    ...existing,
    manualOverride: true,
    manualOverrideReason: body.reason.trim(),
    updatedAt: ts,
  });
});

tasksRoute.post("/:taskId/reopen", (c) => {
  const user = c.get("user");
  const taskId = c.req.param("taskId");
  const existing = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  const ts = nowIso();
  db.update(tasks)
    .set({
      status: "todo",
      completedAt: null,
      archived: false,
      archivedAt: null,
      updatedAt: ts,
    })
    .where(eq(tasks.id, taskId))
    .run();
  return c.json({
    ...existing,
    status: "todo",
    completedAt: null,
    archived: false,
    archivedAt: null,
    updatedAt: ts,
  });
});

tasksRoute.post("/:taskId/archive", (c) => {
  const user = c.get("user");
  const taskId = c.req.param("taskId");
  const existing = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  const ts = nowIso();
  db.update(tasks)
    .set({
      archived: true,
      archivedAt: ts,
      completedAt: existing.completedAt ?? ts,
      updatedAt: ts,
    })
    .where(eq(tasks.id, taskId))
    .run();
  return c.json({
    ...existing,
    archived: true,
    archivedAt: ts,
    completedAt: existing.completedAt ?? ts,
    updatedAt: ts,
  });
});

tasksRoute.delete("/:taskId", (c) => {
  const user = c.get("user");
  const taskId = c.req.param("taskId");
  const existing = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  const ts = nowIso();
  db.update(tasks)
    .set({ deletedAt: ts, timerStartedAt: null, updatedAt: ts })
    .where(eq(tasks.id, taskId))
    .run();
  // Cascade soft-delete subtasks
  db.update(tasks)
    .set({ deletedAt: ts, timerStartedAt: null, updatedAt: ts })
    .where(
      and(eq(tasks.parentTaskId, taskId), eq(tasks.userId, user.id)),
    )
    .run();
  return c.json({ ok: true });
});

tasksRoute.post("/:taskId/restore", (c) => {
  const user = c.get("user");
  const taskId = c.req.param("taskId");
  const existing = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)))
    .get();
  if (!existing?.deletedAt) return c.json({ error: "Not found" }, 404);
  const ts = nowIso();
  db.update(tasks)
    .set({ deletedAt: null, updatedAt: ts })
    .where(eq(tasks.id, taskId))
    .run();
  return c.json({ ...existing, deletedAt: null, updatedAt: ts });
});

tasksRoute.delete("/:taskId/purge", (c) => {
  const user = c.get("user");
  const taskId = c.req.param("taskId");
  const existing = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)))
    .get();
  if (!existing?.deletedAt) return c.json({ error: "Not found" }, 404);
  db.delete(tasks).where(eq(tasks.id, taskId)).run();
  return c.json({ ok: true });
});
