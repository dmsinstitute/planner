import { Hono } from "hono";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  CreatePlanningBlockInputSchema,
  DEFAULT_TIMELINE_SCROLL_HOUR,
  SchedulingPrefsSchema,
  isOpenTaskStatus,
  type ScheduleSuggestion,
  type SchedulingPrefs,
} from "@dms/shared";
import { db } from "../db/client.js";
import { calendars, planningBlocks, tasks, users } from "../db/schema.js";
import { findFreeSlots, workdayWindow } from "../services/free-time.js";
import { id, nowIso } from "../util.js";

export const aiSchedulingRoute = new Hono();

const DEFAULT_PREFS: Required<SchedulingPrefs> = {
  workdayStartHour: 9,
  workdayEndHour: 18,
  daysAhead: 7,
  defaultEstimateMinutes: 60,
  timelineScrollHour: DEFAULT_TIMELINE_SCROLL_HOUR,
};

function loadSchedulingPrefs(userId: string): Required<SchedulingPrefs> {
  const row = db.select().from(users).where(eq(users.id, userId)).get();
  if (!row?.schedulingPrefs) return { ...DEFAULT_PREFS };
  try {
    const parsed = SchedulingPrefsSchema.safeParse(
      JSON.parse(row.schedulingPrefs),
    );
    if (!parsed.success) return { ...DEFAULT_PREFS };
    return {
      workdayStartHour:
        parsed.data.workdayStartHour ?? DEFAULT_PREFS.workdayStartHour,
      workdayEndHour:
        parsed.data.workdayEndHour ?? DEFAULT_PREFS.workdayEndHour,
      daysAhead: parsed.data.daysAhead ?? DEFAULT_PREFS.daysAhead,
      defaultEstimateMinutes:
        parsed.data.defaultEstimateMinutes ??
        DEFAULT_PREFS.defaultEstimateMinutes,
      timelineScrollHour:
        parsed.data.timelineScrollHour ?? DEFAULT_PREFS.timelineScrollHour,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function formatSlotDay(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

aiSchedulingRoute.get("/prefs", (c) => {
  const user = c.get("user");
  return c.json(loadSchedulingPrefs(user.id));
});

aiSchedulingRoute.get("/suggestions", (c) => {
  const user = c.get("user");
  const prefs = loadSchedulingPrefs(user.id);
  const days = Math.min(
    21,
    Math.max(
      1,
      Number(c.req.query("days") ?? prefs.daysAhead) || prefs.daysAhead,
    ),
  );
  const limit = Math.min(20, Math.max(1, Number(c.req.query("limit") ?? 10)));
  const startHour = prefs.workdayStartHour;
  const endHour = prefs.workdayEndHour;

  const scheduledIds = new Set(
    db
      .select()
      .from(planningBlocks)
      .where(eq(planningBlocks.userId, user.id))
      .all()
      .filter((b) => b.status === "scheduled")
      .map((b) => b.taskId),
  );

  const candidates = db
    .select()
    .from(tasks)
    .where(eq(tasks.userId, user.id))
    .all()
    .filter(
      (t) =>
        !t.archived &&
        isOpenTaskStatus(t.status) &&
        !scheduledIds.has(t.id),
    )
    .sort((a, b) => {
      const pa = a.priority - b.priority;
      if (pa !== 0) return pa;
      const da = a.dueAt ?? "9999";
      const db_ = b.dueAt ?? "9999";
      return da.localeCompare(db_);
    });

  const suggestions: ScheduleSuggestion[] = [];
  const occupied: { start: string; end: string }[] = [];
  const now = new Date();

  for (const task of candidates) {
    if (suggestions.length >= limit) break;
    const duration = task.estimatedMinutes ?? prefs.defaultEstimateMinutes;
    let chosen: { start: string; end: string } | null = null;
    let dayOffset = 0;
    let reason = "Next free work-hour slot";

    for (let d = 0; d < days && !chosen; d++) {
      const day = new Date(now);
      day.setDate(day.getDate() + d);
      let { start, end } = workdayWindow(day, startHour, endHour);
      if (d === 0 && now > start) start = now;
      if (end <= start) continue;

      if (task.earliestStart) {
        const earliest = new Date(task.earliestStart);
        if (earliest > end) continue;
        if (earliest > start) start = earliest;
      }

      const slots = findFreeSlots(
        user.id,
        start,
        end,
        duration,
        1,
        occupied,
      );
      if (slots[0]) {
        chosen = slots[0];
        dayOffset = d;
      }
    }

    if (!chosen) continue;
    occupied.push(chosen);

    const parts: string[] = [];
    parts.push(
      `First open ${duration}m gap in work hours (${startHour}:00–${endHour}:00)`,
    );
    if (dayOffset === 0) parts.push("today");
    else if (dayOffset === 1) parts.push("tomorrow");
    else parts.push(`in ${dayOffset} days`);
    parts.push(`at ${formatSlotDay(chosen.start)}`);
    if (task.dueAt) {
      parts.push(`before due ${new Date(task.dueAt).toLocaleDateString()}`);
    }
    parts.push(`priority P${task.priority}`);
    if (!task.estimatedMinutes) {
      parts.push(`default estimate ${prefs.defaultEstimateMinutes}m`);
    }
    reason = parts.join(" · ");

    suggestions.push({
      taskId: task.id,
      title: task.title,
      estimatedMinutes: duration,
      startTime: chosen.start,
      endTime: chosen.end,
      reason,
    });
  }

  return c.json({
    suggestions,
    count: suggestions.length,
    prefs,
    heuristic: true,
  });
});

aiSchedulingRoute.post("/apply", async (c) => {
  const user = c.get("user");
  const body = z
    .object({
      suggestions: z
        .array(
          z.object({
            taskId: z.string(),
            startTime: z.string(),
            endTime: z.string(),
            calendarId: z.string().optional(),
          }),
        )
        .min(1),
    })
    .parse(await c.req.json());

  let cal =
    body.suggestions[0]?.calendarId
      ? db
          .select()
          .from(calendars)
          .where(
            and(
              eq(calendars.id, body.suggestions[0].calendarId!),
              eq(calendars.userId, user.id),
            ),
          )
          .get()
      : undefined;
  if (!cal) {
    cal = db
      .select()
      .from(calendars)
      .where(and(eq(calendars.userId, user.id), eq(calendars.isPlanning, true)))
      .get();
  }
  if (!cal) return c.json({ error: "No planning calendar" }, 400);

  const created = [];
  const ts = nowIso();
  for (const s of body.suggestions) {
    const task = db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, s.taskId), eq(tasks.userId, user.id)))
      .get();
    if (!task || !isOpenTaskStatus(task.status) || task.archived) continue;

    const input = CreatePlanningBlockInputSchema.parse({
      taskId: s.taskId,
      calendarId: cal.id,
      startTime: s.startTime,
      endTime: s.endTime,
    });
    const row = {
      id: id("pblock"),
      userId: user.id,
      taskId: input.taskId,
      calendarId: cal.id,
      startTime: input.startTime,
      endTime: input.endTime,
      externalEventId: null as string | null,
      status: "scheduled" as const,
      createdAt: ts,
      updatedAt: ts,
    };
    db.insert(planningBlocks).values(row).run();
    created.push(row);
  }

  const blockIds = created.map((r) => r.id);
  return c.json({
    created,
    count: created.length,
    blockIds,
    /** Client can pass these to POST /undo */
    undo: { blockIds },
  });
});

aiSchedulingRoute.post("/undo", async (c) => {
  const user = c.get("user");
  const body = z
    .object({ blockIds: z.array(z.string()).min(1) })
    .parse(await c.req.json());

  const owned = db
    .select()
    .from(planningBlocks)
    .where(
      and(
        eq(planningBlocks.userId, user.id),
        inArray(planningBlocks.id, body.blockIds),
      ),
    )
    .all();

  const deletedIds: string[] = [];
  for (const block of owned) {
    db.delete(planningBlocks).where(eq(planningBlocks.id, block.id)).run();
    deletedIds.push(block.id);
  }

  return c.json({
    ok: true,
    deleted: deletedIds.length,
    blockIds: deletedIds,
  });
});
