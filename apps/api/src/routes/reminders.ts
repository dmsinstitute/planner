import { Hono } from "hono";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  CreateReminderInputSchema,
  SnoozeReminderInputSchema,
  UpdateReminderInputSchema,
} from "@dms/shared";
import { db } from "../db/client.js";
import {
  calendarEvents,
  folders,
  planningBlocks,
  projects,
  reminders,
  tasks,
} from "../db/schema.js";
import { id, nowIso } from "../util.js";
import { kickReminderScheduler } from "../services/reminder-scheduler.js";

export const remindersRoute = new Hono();

type ReminderRow = typeof reminders.$inferSelect;
type TargetKind = "task" | "event" | "project" | "reminder";

function withSubjects(userId: string, rows: ReminderRow[]) {
  const taskIds = new Set<string>();
  const blockIds = new Set<string>();
  const eventIds = new Set<string>();
  const projectIds = new Set<string>();

  for (const rem of rows) {
    if (rem.objectType === "calendar_event") {
      eventIds.add(rem.objectId);
      continue;
    }
    if (rem.objectType === "project") {
      projectIds.add(rem.objectId);
      continue;
    }
    const taskId =
      rem.taskId || (rem.objectType === "task" ? rem.objectId : null);
    const blockId =
      rem.planningBlockId ||
      (rem.objectType === "planning_block" ? rem.objectId : null);
    if (taskId) taskIds.add(taskId);
    else if (blockId) blockIds.add(blockId);
  }

  const taskTitle = new Map<string, string>();
  const blockTaskId = new Map<string, string>();
  const eventTitle = new Map<string, string>();
  const projectName = new Map<string, string>();

  if (blockIds.size > 0) {
    const found = db
      .select({ id: planningBlocks.id, taskId: planningBlocks.taskId })
      .from(planningBlocks)
      .where(
        and(
          eq(planningBlocks.userId, userId),
          inArray(planningBlocks.id, [...blockIds]),
        ),
      )
      .all();
    for (const block of found) {
      blockTaskId.set(block.id, block.taskId);
      taskIds.add(block.taskId);
    }
  }

  if (taskIds.size > 0) {
    const found = db
      .select({ id: tasks.id, title: tasks.title })
      .from(tasks)
      .where(and(eq(tasks.userId, userId), inArray(tasks.id, [...taskIds])))
      .all();
    for (const task of found) taskTitle.set(task.id, task.title);
  }

  if (eventIds.size > 0) {
    const found = db
      .select({ id: calendarEvents.id, title: calendarEvents.title })
      .from(calendarEvents)
      .where(
        and(
          eq(calendarEvents.userId, userId),
          inArray(calendarEvents.id, [...eventIds]),
        ),
      )
      .all();
    for (const ev of found) eventTitle.set(ev.id, ev.title);
  }

  if (projectIds.size > 0) {
    const found = db
      .select({ id: projects.id, name: projects.name })
      .from(projects)
      .where(
        and(eq(projects.userId, userId), inArray(projects.id, [...projectIds])),
      )
      .all();
    for (const project of found) projectName.set(project.id, project.name);
  }

  return rows.map((rem) => {
    const standalone = rem.title?.trim() || "";
    let targetKind: TargetKind = "reminder";
    let targetTitle = standalone || "Reminder";

    if (rem.objectType === "calendar_event") {
      targetKind = "event";
      targetTitle = eventTitle.get(rem.objectId) || standalone || "Event";
    } else if (rem.objectType === "project") {
      targetKind = "project";
      targetTitle = projectName.get(rem.objectId) || standalone || "Project";
    } else {
      const taskId =
        rem.taskId || (rem.objectType === "task" ? rem.objectId : null);
      const blockId =
        rem.planningBlockId ||
        (rem.objectType === "planning_block" ? rem.objectId : null);
      if (taskId) {
        targetKind = "task";
        targetTitle = taskTitle.get(taskId) || standalone || "Task";
      } else if (blockId) {
        targetKind = "task";
        const linkedTaskId = blockTaskId.get(blockId);
        targetTitle =
          (linkedTaskId ? taskTitle.get(linkedTaskId) : undefined) ||
          standalone ||
          "Scheduled task";
      }
    }

    return { ...rem, targetTitle, targetKind };
  });
}

function resolveFolderId(userId: string, folderId: string | null | undefined) {
  if (folderId == null) return folderId;
  const folder = db
    .select()
    .from(folders)
    .where(and(eq(folders.id, folderId), eq(folders.userId, userId)))
    .get();
  return folder && !folder.isInbox ? folder.id : null;
}

function withSubject(userId: string, rem: ReminderRow) {
  return withSubjects(userId, [rem])[0]!;
}

remindersRoute.get("/", (c) => {
  const user = c.get("user");
  const upcoming = c.req.query("upcoming") === "1";
  const standalone = c.req.query("standalone") === "1";
  let rows = db
    .select()
    .from(reminders)
    .where(eq(reminders.userId, user.id))
    .orderBy(asc(reminders.fireAt))
    .all();
  if (standalone) {
    rows = rows.filter((r) => r.objectType === "standalone");
  }
  if (upcoming) {
    const nowMs = Date.now();
    rows = rows.filter((r) => {
      const raw = r.snoozedUntil?.trim() || r.fireAt;
      const when = Date.parse(raw);
      return Number.isFinite(when) && when >= nowMs;
    });
  }
  return c.json(withSubjects(user.id, rows));
});

remindersRoute.post("/", async (c) => {
  const user = c.get("user");
  const body = CreateReminderInputSchema.parse(await c.req.json());

  let objectType = body.objectType;
  let objectId = body.objectId;
  const taskId = body.taskId ?? null;
  const planningBlockId = body.planningBlockId ?? null;
  const title = body.title?.trim() || null;

  if (!objectType || !objectId) {
    if (planningBlockId) {
      objectType = "planning_block";
      objectId = planningBlockId;
    } else if (taskId) {
      objectType = "task";
      objectId = taskId;
    } else if (title) {
      objectType = "standalone";
      objectId = id("standalone");
    }
  }

  if (objectType === "standalone" && !title) {
    return c.json({ error: "title required for standalone reminders" }, 400);
  }

  if (!objectType || !objectId) {
    return c.json(
      {
        error:
          "Provide a title (standalone) or objectType/objectId / taskId / planningBlockId",
      },
      400,
    );
  }

  const ts = nowIso();
  const row = {
    id: id("rem"),
    userId: user.id,
    objectType,
    objectId,
    title,
    taskId: taskId ?? (objectType === "task" ? objectId : null),
    planningBlockId:
      planningBlockId ??
      (objectType === "planning_block" ? objectId : null),
    folderId:
      objectType === "standalone"
        ? (resolveFolderId(user.id, body.folderId) ?? null)
        : null,
    triggerType: body.triggerType ?? "exact",
    fireAt: body.fireAt,
    minutesBefore: body.minutesBefore ?? 0,
    snoozedUntil: null,
    deliveredAt: null,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(reminders).values(row).run();
  kickReminderScheduler();
  return c.json(withSubject(user.id, row), 201);
});

remindersRoute.patch("/:reminderId", async (c) => {
  const user = c.get("user");
  const reminderId = c.req.param("reminderId");
  const body = UpdateReminderInputSchema.parse(await c.req.json());
  const existing = db
    .select()
    .from(reminders)
    .where(and(eq(reminders.id, reminderId), eq(reminders.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  const ts = nowIso();
  const patch: Record<string, unknown> = { updatedAt: ts };
  if (body.title !== undefined) patch.title = body.title.trim();
  if (body.fireAt !== undefined) {
    patch.fireAt = body.fireAt;
    if (body.fireAt > nowIso()) patch.deliveredAt = null;
  }
  if (body.minutesBefore !== undefined) patch.minutesBefore = body.minutesBefore;
  if (body.deliveredAt !== undefined) patch.deliveredAt = body.deliveredAt;
  if (body.folderId !== undefined) {
    patch.folderId = resolveFolderId(user.id, body.folderId) ?? null;
  }

  db.update(reminders).set(patch).where(eq(reminders.id, reminderId)).run();
  if (body.fireAt !== undefined || body.deliveredAt !== undefined) {
    kickReminderScheduler();
  }
  const updated = db
    .select()
    .from(reminders)
    .where(eq(reminders.id, reminderId))
    .get();
  return c.json(updated ? withSubject(user.id, updated) : updated);
});

remindersRoute.post("/:reminderId/snooze", async (c) => {
  const user = c.get("user");
  const reminderId = c.req.param("reminderId");
  const body = SnoozeReminderInputSchema.parse(await c.req.json().catch(() => ({})));
  const existing = db
    .select()
    .from(reminders)
    .where(and(eq(reminders.id, reminderId), eq(reminders.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  let until: Date;
  if (body.until) {
    until = new Date(body.until);
  } else if (body.minutes) {
    until = new Date(Date.now() + body.minutes * 60_000);
  } else if (body.preset) {
    const now = new Date();
    switch (body.preset) {
      case "5m":
        until = new Date(now.getTime() + 5 * 60_000);
        break;
      case "10m":
        until = new Date(now.getTime() + 10 * 60_000);
        break;
      case "30m":
        until = new Date(now.getTime() + 30 * 60_000);
        break;
      case "1h":
        until = new Date(now.getTime() + 60 * 60_000);
        break;
      case "tomorrow": {
        until = new Date(now);
        until.setDate(until.getDate() + 1);
        until.setHours(9, 0, 0, 0);
        break;
      }
      default:
        until = new Date(now.getTime() + 10 * 60_000);
    }
  } else {
    until = new Date(Date.now() + 10 * 60_000);
  }

  const snoozedUntil = until.toISOString();
  const ts = nowIso();
  db.update(reminders)
    .set({
      snoozedUntil,
      fireAt: snoozedUntil,
      deliveredAt: null,
      updatedAt: ts,
    })
    .where(eq(reminders.id, reminderId))
    .run();

  kickReminderScheduler();

  const updated = db
    .select()
    .from(reminders)
    .where(eq(reminders.id, reminderId))
    .get();
  return c.json(updated ? withSubject(user.id, updated) : updated);
});

remindersRoute.delete("/:reminderId", (c) => {
  const user = c.get("user");
  const reminderId = c.req.param("reminderId");
  const existing = db
    .select()
    .from(reminders)
    .where(and(eq(reminders.id, reminderId), eq(reminders.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  db.delete(reminders).where(eq(reminders.id, reminderId)).run();
  return c.json({ ok: true });
});
