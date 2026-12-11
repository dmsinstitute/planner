import { Hono } from "hono";
import { and, eq, sql } from "drizzle-orm";
import {
  CreateTaskInputSchema,
  CreateEventInputSchema,
  CreatePlanningBlockInputSchema,
  CreateProjectInputSchema,
  CreateNoteInputSchema,
  CreateReminderInputSchema,
  isOpenTaskStatus,
  UpdateTaskInputSchema,
  WorkTimesheetViewSchema,
} from "@dms/shared";
import { db } from "../db/client.js";
import {
  calendarEvents,
  calendars,
  folders,
  notes,
  planningBlocks,
  projects,
  reminders,
  tasks,
} from "../db/schema.js";
import { id, nowIso } from "../util.js";
import { removeLeftoverScheduledBlocks } from "../lib/remove-planning-block.js";
import { kickReminderScheduler } from "../services/reminder-scheduler.js";
import { rebuildLinks } from "../services/note-links.js";
import { ensureDefaultNotebook } from "../services/notebooks.js";
import { MCP_TOOLS, SERVER_INSTRUCTIONS } from "../mcp-tools.js";
import {
  getTimesheet,
  getWorkStatus,
  pauseWork,
  resumeWork,
  startWork,
  stopWork,
} from "../services/work.js";

/**
 * Thin MCP-style HTTP layer over the same data API.
 * Tools mirror the product MCP surface for agents.
 */
export const mcpRoute = new Hono();

mcpRoute.get("/tools", (c) => c.json({ tools: MCP_TOOLS }));
mcpRoute.get("/instructions", (c) =>
  c.json({ instructions: SERVER_INSTRUCTIONS }),
);

mcpRoute.post("/call", async (c) => {
  const user = c.get("user");
  const body = (await c.req.json()) as {
    tool: string;
    arguments?: Record<string, unknown>;
  };
  const args = body.arguments ?? {};

  switch (body.tool) {
    case "get_planner_instructions": {
      return c.json({ result: { instructions: SERVER_INSTRUCTIONS } });
    }
    case "list_projects": {
      const rows = db
        .select()
        .from(projects)
        .where(eq(projects.userId, user.id))
        .all()
        .filter((p) => !p.archived);
      return c.json({ result: rows });
    }
    case "get_project": {
      const row = db
        .select()
        .from(projects)
        .where(
          and(
            eq(projects.id, String(args.id)),
            eq(projects.userId, user.id),
          ),
        )
        .get();
      return c.json({ result: row ?? null });
    }
    case "create_project": {
      const input = CreateProjectInputSchema.parse(args);
      const ts = nowIso();
      const row = {
        id: id("proj"),
        userId: user.id,
        folderId: input.folderId ?? null,
        name: input.name,
        description: input.description ?? null,
        status: input.status ?? ("active" as const),
        priority: input.priority ?? 4,
        startDate: input.startDate ?? null,
        targetDate: input.targetDate ?? null,
        archived: false,
        completedAt: null,
        createdAt: ts,
        updatedAt: ts,
      };
      db.insert(projects).values(row).run();
      return c.json({ result: row });
    }
    case "list_tasks": {
      const rows = db
        .select()
        .from(tasks)
        .where(eq(tasks.userId, user.id))
        .all()
        .filter((t) => !t.archived && isOpenTaskStatus(t.status) && t.parentTaskId == null);
      return c.json({ result: rows });
    }
    case "list_subtasks": {
      const parentTaskId = String(args.parentTaskId ?? "");
      const rows = db
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.userId, user.id),
            eq(tasks.parentTaskId, parentTaskId),
          ),
        )
        .all()
        .filter((t) => !t.archived && t.deletedAt == null);
      return c.json({ result: rows });
    }
    case "get_task": {
      const row = db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, String(args.id)), eq(tasks.userId, user.id)))
        .get();
      return c.json({ result: row ?? null });
    }
    case "create_task": {
      const input = CreateTaskInputSchema.parse(args);
      const ts = nowIso();
      let folderId = input.folderId ?? null;
      if (!folderId && !input.projectId) {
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
      const row = {
        id: id("task"),
        userId: user.id,
        projectId: input.projectId ?? null,
        folderId,
        parentTaskId: input.parentTaskId ?? null,
        title: input.title,
        description: input.description ?? input.notes ?? null,
        status: "todo" as const,
        priority: input.priority ?? 4,
        estimatedMinutes: input.estimatedMinutes ?? null,
        dueAt: input.dueAt ?? null,
        earliestStart: input.earliestStart ?? null,
        reminderMinutesBefore: input.reminderMinutesBefore ?? null,
        sortOrder: maxOrder + 1,
        archived: false,
        completedAt: null,
        archivedAt: null,
        createdAt: ts,
        updatedAt: ts,
      };
      db.insert(tasks).values(row).run();
      return c.json({ result: row });
    }
    case "update_task": {
      const taskId = String(args.id);
      const input = UpdateTaskInputSchema.parse(args);
      const existing = db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)))
        .get();
      if (!existing) return c.json({ error: "Not found" }, 404);
      const ts = nowIso();
      const updated = {
        ...existing,
        title: input.title ?? existing.title,
        description:
          input.description !== undefined
            ? input.description
            : existing.description,
        projectId:
          input.projectId === undefined ? existing.projectId : input.projectId,
        folderId:
          input.folderId === undefined ? existing.folderId : input.folderId,
        priority: input.priority ?? existing.priority,
        estimatedMinutes:
          input.estimatedMinutes === undefined
            ? existing.estimatedMinutes
            : input.estimatedMinutes,
        dueAt: input.dueAt === undefined ? existing.dueAt : input.dueAt,
        status: input.status ?? existing.status,
        updatedAt: ts,
      };
      db.update(tasks)
        .set({
          title: updated.title,
          description: updated.description,
          projectId: updated.projectId,
          folderId: updated.folderId,
          priority: updated.priority,
          estimatedMinutes: updated.estimatedMinutes,
          dueAt: updated.dueAt,
          status: updated.status,
          updatedAt: ts,
        })
        .where(eq(tasks.id, taskId))
        .run();
      return c.json({ result: updated });
    }
    case "complete_task": {
      const taskId = String(args.id);
      const existing = db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)))
        .get();
      if (!existing) return c.json({ error: "Not found" }, 404);
      const ts = nowIso();
      db.update(tasks)
        .set({ status: "completed", completedAt: ts, updatedAt: ts })
        .where(eq(tasks.id, taskId))
        .run();
      await removeLeftoverScheduledBlocks(taskId);
      return c.json({
        result: { ...existing, status: "completed", completedAt: ts },
      });
    }
    case "list_notes": {
      const rows = db
        .select()
        .from(notes)
        .where(eq(notes.userId, user.id))
        .all()
        .filter((n) => !n.archived);
      return c.json({ result: rows });
    }
    case "create_note": {
      const input = CreateNoteInputSchema.parse(args);
      const defaults = ensureDefaultNotebook(user.id);
      const ts = nowIso();
      const row = {
        id: id("note"),
        userId: user.id,
        projectId: input.projectId ?? null,
        folderId: input.folderId ?? null,
        notebookId: input.notebookId ?? defaults.notebook.id,
        sectionId: input.sectionId ?? defaults.section.id,
        title: input.title,
        content: input.content ?? "",
        contentFormat: input.contentFormat ?? ("markdown" as const),
        color: input.color ?? null,
        pinned: input.pinned ?? false,
        sortOrder: input.sortOrder ?? 0,
        archived: false,
        createdAt: ts,
        updatedAt: ts,
      };
      db.insert(notes).values(row).run();
      rebuildLinks(user.id, row.id, row.content);
      return c.json({ result: row });
    }
    case "update_note": {
      const noteId = String(args.id);
      const existing = db
        .select()
        .from(notes)
        .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)))
        .get();
      if (!existing) return c.json({ error: "Not found" }, 404);
      const ts = nowIso();
      const content =
        typeof args.content === "string" ? args.content : existing.content;
      const title =
        typeof args.title === "string" ? args.title : existing.title;
      db.update(notes)
        .set({ title, content, updatedAt: ts })
        .where(eq(notes.id, noteId))
        .run();
      rebuildLinks(user.id, noteId, content);
      return c.json({ result: { ...existing, title, content, updatedAt: ts } });
    }
    case "list_events": {
      const start = String(args.start ?? "");
      const end = String(args.end ?? "");
      let rows = db
        .select()
        .from(calendarEvents)
        .where(eq(calendarEvents.userId, user.id))
        .all();
      if (start) rows = rows.filter((e) => e.endTime >= start);
      if (end) rows = rows.filter((e) => e.startTime <= end);
      return c.json({ result: rows });
    }
    case "create_event": {
      const input = CreateEventInputSchema.parse(args);
      const cal = db
        .select()
        .from(calendars)
        .where(
          and(
            eq(calendars.id, input.calendarId),
            eq(calendars.userId, user.id),
          ),
        )
        .get();
      if (!cal) return c.json({ error: "Calendar not found" }, 404);
      if (cal.agentPermission !== "write") {
        return c.json({ error: "Agent write not permitted on this calendar" }, 403);
      }
      const ts = nowIso();
      const row = {
        id: id("evt"),
        userId: user.id,
        calendarId: input.calendarId,
        title: input.title,
        description: input.description ?? null,
        location: input.location ?? null,
        meetingUrl: input.meetingUrl ?? null,
        startTime: input.startTime,
        endTime: input.endTime,
        timezone: input.timezone ?? null,
        allDay: input.allDay ?? false,
        recurrenceRule: null,
        recurrenceParentId: null,
        status: null,
        externalEventId: null,
        externalUpdatedAt: null,
        syncHash: null,
        createdAt: ts,
        updatedAt: ts,
      };
      db.insert(calendarEvents).values(row).run();
      return c.json({ result: row });
    }
    case "update_event": {
      const eventId = String(args.id);
      const existing = db
        .select()
        .from(calendarEvents)
        .where(
          and(
            eq(calendarEvents.id, eventId),
            eq(calendarEvents.userId, user.id),
          ),
        )
        .get();
      if (!existing) return c.json({ error: "Not found" }, 404);
      const cal = db
        .select()
        .from(calendars)
        .where(eq(calendars.id, existing.calendarId))
        .get();
      if (cal?.agentPermission !== "write") {
        return c.json({ error: "Agent write not permitted" }, 403);
      }
      const ts = nowIso();
      const title =
        typeof args.title === "string" ? args.title : existing.title;
      const startTime =
        typeof args.startTime === "string"
          ? args.startTime
          : existing.startTime;
      const endTime =
        typeof args.endTime === "string" ? args.endTime : existing.endTime;
      db.update(calendarEvents)
        .set({ title, startTime, endTime, updatedAt: ts })
        .where(eq(calendarEvents.id, eventId))
        .run();
      return c.json({
        result: { ...existing, title, startTime, endTime, updatedAt: ts },
      });
    }
    case "find_free_time": {
      const start = new Date(String(args.start));
      const end = new Date(String(args.end));
      const durationMin = Number(args.durationMinutes ?? 60);
      const events = db
        .select()
        .from(calendarEvents)
        .where(eq(calendarEvents.userId, user.id))
        .all()
        .filter((e) => e.endTime >= start.toISOString() && e.startTime <= end.toISOString());
      const blocks = db
        .select()
        .from(planningBlocks)
        .where(eq(planningBlocks.userId, user.id))
        .all()
        .filter((b) => b.endTime >= start.toISOString() && b.startTime <= end.toISOString());
      const busy = [...events, ...blocks]
        .map((x) => ({
          start: new Date(x.startTime).getTime(),
          end: new Date(x.endTime).getTime(),
        }))
        .sort((a, b) => a.start - b.start);

      const slots: Array<{ start: string; end: string }> = [];
      let cursor = start.getTime();
      const endMs = end.getTime();
      const need = durationMin * 60_000;
      for (const b of busy) {
        if (b.start - cursor >= need) {
          slots.push({
            start: new Date(cursor).toISOString(),
            end: new Date(cursor + need).toISOString(),
          });
          if (slots.length >= 5) break;
        }
        cursor = Math.max(cursor, b.end);
      }
      if (slots.length < 5 && endMs - cursor >= need) {
        slots.push({
          start: new Date(cursor).toISOString(),
          end: new Date(cursor + need).toISOString(),
        });
      }
      return c.json({ result: slots });
    }
    case "schedule_task": {
      const taskId = String(args.taskId ?? "");
      const startTime = String(args.startTime ?? "");
      const endTime = String(args.endTime ?? "");
      if (!taskId || !startTime || !endTime) {
        return c.json(
          { error: "taskId, startTime, and endTime are required" },
          400,
        );
      }
      const task = db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)))
        .get();
      if (!task) return c.json({ error: "Task not found" }, 404);
      let cal =
        typeof args.calendarId === "string" && args.calendarId
          ? db
              .select()
              .from(calendars)
              .where(
                and(
                  eq(calendars.id, args.calendarId),
                  eq(calendars.userId, user.id),
                ),
              )
              .get()
          : undefined;
      if (!cal) {
        cal = db
          .select()
          .from(calendars)
          .where(
            and(eq(calendars.userId, user.id), eq(calendars.isPlanning, true)),
          )
          .get();
      }
      if (!cal) return c.json({ error: "Calendar not found" }, 404);
      if (cal.agentPermission !== "write") {
        return c.json({ error: "Agent cannot write this calendar" }, 403);
      }
      const input = CreatePlanningBlockInputSchema.parse({
        taskId,
        calendarId: cal.id,
        startTime,
        endTime,
        reminderMinutesBefore: args.reminderMinutesBefore,
      });
      const ts = nowIso();
      const row = {
        id: id("pblock"),
        userId: user.id,
        taskId: input.taskId,
        calendarId: cal.id,
        startTime: input.startTime,
        endTime: input.endTime,
        externalEventId: null,
        status: "scheduled" as const,
        createdAt: ts,
        updatedAt: ts,
      };
      db.insert(planningBlocks).values(row).run();
      return c.json({ result: row });
    }
    case "move_task": {
      const blockId = String(args.id ?? args.blockId);
      const existing = db
        .select()
        .from(planningBlocks)
        .where(
          and(
            eq(planningBlocks.id, blockId),
            eq(planningBlocks.userId, user.id),
          ),
        )
        .get();
      if (!existing) return c.json({ error: "Not found" }, 404);
      const cal = db
        .select()
        .from(calendars)
        .where(eq(calendars.id, existing.calendarId))
        .get();
      if (cal?.agentPermission !== "write") {
        return c.json({ error: "Agent cannot write this calendar" }, 403);
      }
      const ts = nowIso();
      const startTime = String(args.startTime ?? existing.startTime);
      const endTime = String(args.endTime ?? existing.endTime);
      db.update(planningBlocks)
        .set({ startTime, endTime, updatedAt: ts })
        .where(eq(planningBlocks.id, blockId))
        .run();
      return c.json({
        result: { ...existing, startTime, endTime, updatedAt: ts },
      });
    }
    case "unschedule_task": {
      const blockId = String(args.id ?? args.blockId);
      const existing = db
        .select()
        .from(planningBlocks)
        .where(
          and(
            eq(planningBlocks.id, blockId),
            eq(planningBlocks.userId, user.id),
          ),
        )
        .get();
      if (!existing) return c.json({ error: "Not found" }, 404);
      const cal = db
        .select()
        .from(calendars)
        .where(eq(calendars.id, existing.calendarId))
        .get();
      if (cal?.agentPermission !== "write") {
        return c.json({ error: "Agent cannot write this calendar" }, 403);
      }
      db.delete(reminders)
        .where(eq(reminders.planningBlockId, blockId))
        .run();
      db.delete(planningBlocks).where(eq(planningBlocks.id, blockId)).run();
      return c.json({ result: { ok: true } });
    }
    case "create_reminder": {
      const input = CreateReminderInputSchema.parse(args);
      const ts = nowIso();
      const title = input.title?.trim() || null;
      let objectType = input.objectType;
      let objectId = input.objectId;
      if (!objectType || !objectId) {
        if (input.planningBlockId) {
          objectType = "planning_block";
          objectId = input.planningBlockId;
        } else if (input.taskId) {
          objectType = "task";
          objectId = input.taskId;
        } else if (title) {
          objectType = "standalone";
          objectId = id("standalone");
        } else {
          objectType = "task";
          objectId = "";
        }
      }
      const row = {
        id: id("rem"),
        userId: user.id,
        objectType,
        objectId,
        title,
        taskId: input.taskId ?? null,
        planningBlockId: input.planningBlockId ?? null,
        triggerType: input.triggerType ?? "exact",
        fireAt: input.fireAt,
        minutesBefore: input.minutesBefore ?? 0,
        snoozedUntil: null,
        deliveredAt: null,
        createdAt: ts,
        updatedAt: ts,
      };
      db.insert(reminders).values(row).run();
      kickReminderScheduler();
      return c.json({ result: row });
    }
    case "work_status": {
      return c.json({ result: getWorkStatus(user.id) });
    }
    case "start_work": {
      const result = await startWork(user.id, {
        taskId: args.taskId ? String(args.taskId) : null,
        note: args.note != null ? String(args.note) : null,
      });
      return c.json({ result });
    }
    case "pause_work": {
      try {
        return c.json({ result: await pauseWork(user.id) });
      } catch (err) {
        return c.json(
          { error: err instanceof Error ? err.message : "Could not pause" },
          400,
        );
      }
    }
    case "resume_work": {
      return c.json({ result: await resumeWork(user.id) });
    }
    case "stop_work": {
      try {
        return c.json({ result: await stopWork(user.id) });
      } catch (err) {
        return c.json(
          { error: err instanceof Error ? err.message : "Could not stop" },
          400,
        );
      }
    }
    case "work_timesheet": {
      const view = WorkTimesheetViewSchema.catch("week").parse(
        args.view ?? "week",
      );
      const start = args.start ? String(args.start) : undefined;
      const end = args.end ? String(args.end) : undefined;
      return c.json({ result: getTimesheet(user.id, view, start, end) });
    }
    default:
      return c.json({ error: `Unknown tool: ${body.tool}` }, 400);
  }
});
