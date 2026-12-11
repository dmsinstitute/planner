import { Hono } from "hono";
import { and, asc, eq } from "drizzle-orm";
import {
  CreatePlanningBlockInputSchema,
  DEFAULT_ESTIMATED_MINUTES,
  isOpenTaskStatus,
  UpdatePlanningBlockInputSchema,
} from "@dms/shared";
import { db } from "../db/client.js";
import {
  calendars,
  planningBlocks,
  reminders,
  tasks,
  users,
} from "../db/schema.js";
import {
  remainingPlanningMinutes,
  shouldCompleteTaskAfterSegment,
  taskBudgetMinutes,
  usedPlanningMinutesByTask,
} from "../lib/planning-budget.js";
import { removePlanningBlockById } from "../lib/remove-planning-block.js";
import {
  deletePlanningBlockFromGoogle,
  providerForCalendar,
  purgePlanningCalendarEvents,
  pushPlanningBlockToGoogle,
} from "../services/google-sync.js";
import { id, nowIso } from "../util.js";
import { kickReminderScheduler } from "../services/reminder-scheduler.js";

export const planningBlocksRoute = new Hono();

planningBlocksRoute.get("/", (c) => {
  const user = c.get("user");
  // Drop any mirrored Planning calendar events that would double-render with blocks.
  purgePlanningCalendarEvents(user.id);  const start = c.req.query("start");
  const end = c.req.query("end");
  const taskId = c.req.query("taskId");

  let rows = db
    .select()
    .from(planningBlocks)
    .where(eq(planningBlocks.userId, user.id))
    .orderBy(asc(planningBlocks.startTime))
    .all();
  const visibleTaskIds = new Set(
    db
      .select({ id: tasks.id, deletedAt: tasks.deletedAt })
      .from(tasks)
      .where(eq(tasks.userId, user.id))
      .all()
      .filter((task) => task.deletedAt == null)
      .map((task) => task.id),
  );
  rows = rows.filter((block) => visibleTaskIds.has(block.taskId));

  if (taskId) rows = rows.filter((b) => b.taskId === taskId);
  if (start) rows = rows.filter((b) => b.endTime >= start);
  if (end) rows = rows.filter((b) => b.startTime <= end);

  return c.json(rows);
});

planningBlocksRoute.post("/", async (c) => {
  const user = c.get("user");
  const body = CreatePlanningBlockInputSchema.parse(await c.req.json());

  const task = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, body.taskId), eq(tasks.userId, user.id)))
    .get();
  if (!task) return c.json({ error: "Task not found" }, 404);
  if (!isOpenTaskStatus(task.status) || task.archived) {
    return c.json({ error: "Can only schedule open tasks" }, 400);
  }

  let cal = db
    .select()
    .from(calendars)
    .where(and(eq(calendars.id, body.calendarId), eq(calendars.userId, user.id)))
    .get();
  if (!cal) return c.json({ error: "Calendar not found" }, 404);

  // Prefer Planning calendar when available
  if (!cal.isPlanning) {
    const planning = db
      .select()
      .from(calendars)
      .where(and(eq(calendars.userId, user.id), eq(calendars.isPlanning, true)))
      .get();
    if (planning) cal = planning;
  }

  const ts = nowIso();
  const row = {
    id: id("pblock"),
    userId: user.id,
    taskId: body.taskId,
    calendarId: cal.id,
    startTime: body.startTime,
    endTime: body.endTime,
    externalEventId: null as string | null,
    status: "scheduled" as const,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(planningBlocks).values(row).run();

  // Push to Google when calendar is google + token present
  const pushed = await pushPlanningBlockToGoogle(row.id);
  if (pushed.externalEventId) {
    row.externalEventId = pushed.externalEventId;
  } else if (cal.provider === "local") {
    try {
      const provider = await providerForCalendar(cal);
      const created = await provider.createEvent(
        cal.externalCalendarId ?? cal.id,
        {
          title: `[Plan] ${task.title}`,
          description: `Planning block for task ${task.id}`,
          startTime: body.startTime,
          endTime: body.endTime,
          allDay: false,
        },
      );
      row.externalEventId = created.externalId;
      db.update(planningBlocks)
        .set({ externalEventId: created.externalId, updatedAt: nowIso() })
        .where(eq(planningBlocks.id, row.id))
        .run();
    } catch {
      row.externalEventId = `local_${Date.now()}`;
      db.update(planningBlocks)
        .set({ externalEventId: row.externalEventId, updatedAt: nowIso() })
        .where(eq(planningBlocks.id, row.id))
        .run();
    }
  }

  const minutesBefore =
    body.reminderMinutesBefore ?? task.reminderMinutesBefore ?? 15;
  if (minutesBefore != null && minutesBefore >= 0) {
    const fireAt = new Date(body.startTime);
    fireAt.setMinutes(fireAt.getMinutes() - minutesBefore);
    db.insert(reminders)
      .values({
        id: id("rem"),
        userId: user.id,
        objectType: "planning_block",
        objectId: row.id,
        taskId: task.id,
        planningBlockId: row.id,
        triggerType: "offset",
        fireAt: fireAt.toISOString(),
        minutesBefore,
        snoozedUntil: null,
        deliveredAt: null,
        createdAt: ts,
        updatedAt: ts,
      })
      .run();
    kickReminderScheduler();
  }

  return c.json(row, 201);
});

planningBlocksRoute.patch("/:blockId", async (c) => {
  const user = c.get("user");
  const blockId = c.req.param("blockId");
  const body = UpdatePlanningBlockInputSchema.parse(await c.req.json());
  const existing = db
    .select()
    .from(planningBlocks)
    .where(
      and(eq(planningBlocks.id, blockId), eq(planningBlocks.userId, user.id)),
    )
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  const updated = {
    ...existing,
    calendarId: body.calendarId ?? existing.calendarId,
    startTime: body.startTime ?? existing.startTime,
    endTime: body.endTime ?? existing.endTime,
    status: body.status ?? existing.status,
    updatedAt: nowIso(),
  };

  db.update(planningBlocks)
    .set({
      calendarId: updated.calendarId,
      startTime: updated.startTime,
      endTime: updated.endTime,
      status: updated.status,
      updatedAt: updated.updatedAt,
    })
    .where(eq(planningBlocks.id, blockId))
    .run();

  await pushPlanningBlockToGoogle(blockId);
  const refreshed = db
    .select()
    .from(planningBlocks)
    .where(eq(planningBlocks.id, blockId))
    .get();
  if (refreshed) {
    updated.externalEventId = refreshed.externalEventId;
  }

  // Update linked reminder fire time if start moved
  if (body.startTime || body.reminderMinutesBefore !== undefined) {
    const rem = db
      .select()
      .from(reminders)
      .where(eq(reminders.planningBlockId, blockId))
      .get();
    if (rem) {
      const minutesBefore =
        body.reminderMinutesBefore ?? rem.minutesBefore;
      const fireAt = new Date(updated.startTime);
      fireAt.setMinutes(fireAt.getMinutes() - minutesBefore);
      db.update(reminders)
        .set({
          fireAt: fireAt.toISOString(),
          minutesBefore,
          // Reschedule to the future → allow the reminder to fire again.
          deliveredAt:
            fireAt.toISOString() > nowIso() ? null : rem.deliveredAt,
          updatedAt: nowIso(),
        })
        .where(eq(reminders.id, rem.id))
        .run();
    } else if (body.reminderMinutesBefore != null) {
      const fireAt = new Date(updated.startTime);
      fireAt.setMinutes(fireAt.getMinutes() - body.reminderMinutesBefore);
      db.insert(reminders)
        .values({
          id: id("rem"),
          userId: user.id,
          objectType: "planning_block",
          objectId: blockId,
          taskId: existing.taskId,
          planningBlockId: blockId,
          triggerType: "offset",
          fireAt: fireAt.toISOString(),
          minutesBefore: body.reminderMinutesBefore,
          snoozedUntil: null,
          deliveredAt: null,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        })
        .run();
    }
    kickReminderScheduler();
  }

  return c.json(updated);
});

planningBlocksRoute.delete("/:blockId", async (c) => {
  const user = c.get("user");
  const blockId = c.req.param("blockId");
  const existing = db
    .select()
    .from(planningBlocks)
    .where(
      and(eq(planningBlocks.id, blockId), eq(planningBlocks.userId, user.id)),
    )
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  await removePlanningBlockById(blockId);
  return c.json({ ok: true });
});

/** Complete this segment. Complete the task only when no remaining time or siblings. */
planningBlocksRoute.post("/:blockId/complete", async (c) => {
  const user = c.get("user");
  const blockId = c.req.param("blockId");
  const existing = db
    .select()
    .from(planningBlocks)
    .where(
      and(eq(planningBlocks.id, blockId), eq(planningBlocks.userId, user.id)),
    )
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  const ts = nowIso();

  db.update(planningBlocks)
    .set({
      status: "completed",
      updatedAt: ts,
    })
    .where(eq(planningBlocks.id, blockId))
    .run();

  const task = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, existing.taskId), eq(tasks.userId, user.id)))
    .get();
  const siblings = db
    .select()
    .from(planningBlocks)
    .where(eq(planningBlocks.taskId, existing.taskId))
    .all();
  const defaultMinutes =
    db
      .select({ defaultEstimatedMinutes: users.defaultEstimatedMinutes })
      .from(users)
      .where(eq(users.id, user.id))
      .get()?.defaultEstimatedMinutes ?? DEFAULT_ESTIMATED_MINUTES;
  const used = usedPlanningMinutesByTask(siblings).get(existing.taskId) ?? 0;
  const remaining = remainingPlanningMinutes(
    taskBudgetMinutes(task?.estimatedMinutes, defaultMinutes),
    used,
  );
  const otherScheduledCount = siblings.filter(
    (block) => block.id !== blockId && block.status === "scheduled",
  ).length;
  const taskCompleted =
    Boolean(task) &&
    isOpenTaskStatus(task!.status) &&
    !task!.archived &&
    shouldCompleteTaskAfterSegment({
      remainingMinutes: remaining,
      otherScheduledCount,
    });

  if (taskCompleted) {
    db.update(tasks)
      .set({
        status: "completed",
        completedAt: ts,
        updatedAt: ts,
      })
      .where(eq(tasks.id, existing.taskId))
      .run();
  }

  // Delete Google event on complete (cancel if delete fails)
  const deleted = await deletePlanningBlockFromGoogle(blockId);
  if (!deleted && existing.externalEventId) {
    await deletePlanningBlockFromGoogle(blockId, { cancelOnly: true });
  }

  return c.json({
    ok: true,
    taskId: existing.taskId,
    status: taskCompleted ? "completed" : (task?.status ?? "scheduled"),
    taskCompleted,
  });
});
