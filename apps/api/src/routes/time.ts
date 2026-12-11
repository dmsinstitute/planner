import { Hono } from "hono";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.js";
import { projects, tasks, timeEntries } from "../db/schema.js";
import { id, nowIso } from "../util.js";

export const timeRoute = new Hono();

function elapsedMinutes(startedAt: string, endedAt = nowIso()): number {
  const ms = new Date(endedAt).getTime() - new Date(startedAt).getTime();
  return Math.max(1, Math.round(ms / 60_000));
}

function enrichEntry(
  entry: typeof timeEntries.$inferSelect,
  taskMap: Map<string, typeof tasks.$inferSelect>,
  projectMap: Map<string, typeof projects.$inferSelect>,
) {
  const task = taskMap.get(entry.taskId);
  const project = task?.projectId ? projectMap.get(task.projectId) : undefined;
  return {
    ...entry,
    taskTitle: task?.title ?? "Unknown task",
    projectId: task?.projectId ?? null,
    projectName: project?.name ?? null,
  };
}

function loadMaps(userId: string) {
  const taskRows = db
    .select()
    .from(tasks)
    .where(eq(tasks.userId, userId))
    .all();
  const projectRows = db
    .select()
    .from(projects)
    .where(eq(projects.userId, userId))
    .all();
  return {
    taskMap: new Map(taskRows.map((t) => [t.id, t])),
    projectMap: new Map(projectRows.map((p) => [p.id, p])),
  };
}

/** Recalculate task.actualMinutes from all closed (ended) entries. */
function recalculateTaskActualMinutes(taskId: string, userId: string) {
  const closed = db
    .select()
    .from(timeEntries)
    .where(and(eq(timeEntries.userId, userId), eq(timeEntries.taskId, taskId)))
    .all()
    .filter((e) => e.endedAt != null);
  const total = closed.reduce((s, e) => s + (e.minutes ?? 0), 0);
  const ts = nowIso();
  db.update(tasks)
    .set({ actualMinutes: total, updatedAt: ts })
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
    .run();
  return total;
}

timeRoute.get("/entries", (c) => {
  const user = c.get("user");
  const taskId = c.req.query("taskId");
  let rows = db
    .select()
    .from(timeEntries)
    .where(eq(timeEntries.userId, user.id))
    .orderBy(desc(timeEntries.startedAt))
    .all();
  if (taskId) rows = rows.filter((r) => r.taskId === taskId);
  const { taskMap, projectMap } = loadMaps(user.id);
  return c.json(
    rows.slice(0, 200).map((e) => enrichEntry(e, taskMap, projectMap)),
  );
});

timeRoute.get("/running", (c) => {
  const user = c.get("user");
  const running = db
    .select()
    .from(tasks)
    .where(
      and(eq(tasks.userId, user.id), isNotNull(tasks.timerStartedAt)),
    )
    .all()
    .filter((t) => !!t.timerStartedAt && !t.archived && !t.deletedAt);
  return c.json(running);
});

timeRoute.get("/summary", (c) => {
  const user = c.get("user");
  const open = db
    .select()
    .from(tasks)
    .where(eq(tasks.userId, user.id))
    .all()
    .filter((t) => !t.archived && !t.deletedAt);
  const rows = open.map((t) => ({
    taskId: t.id,
    title: t.title,
    status: t.status,
    estimatedMinutes: t.estimatedMinutes,
    actualMinutes: t.actualMinutes ?? 0,
    timerStartedAt: t.timerStartedAt,
    runningMinutes: t.timerStartedAt
      ? elapsedMinutes(t.timerStartedAt)
      : 0,
  }));
  return c.json(rows);
});

timeRoute.get("/report", (c) => {
  const user = c.get("user");
  const groupBy = z
    .enum(["day", "week", "project"])
    .catch("day")
    .parse(c.req.query("groupBy") ?? "day");

  const entries = db
    .select()
    .from(timeEntries)
    .where(eq(timeEntries.userId, user.id))
    .all()
    .filter((e) => e.endedAt != null);

  const { taskMap, projectMap } = loadMaps(user.id);
  const buckets = new Map<string, { key: string; label: string; minutes: number }>();

  for (const e of entries) {
    const task = taskMap.get(e.taskId);
    let key: string;
    let label: string;

    if (groupBy === "project") {
      const projectId = task?.projectId ?? null;
      const project = projectId ? projectMap.get(projectId) : undefined;
      key = projectId ?? "__none__";
      label = project?.name ?? "No project";
    } else if (groupBy === "week") {
      const d = new Date(e.startedAt);
      const day = d.getDay();
      const diff = day === 0 ? -6 : 1 - day;
      const monday = new Date(d);
      monday.setHours(0, 0, 0, 0);
      monday.setDate(monday.getDate() + diff);
      key = monday.toISOString().slice(0, 10);
      const sunday = new Date(monday);
      sunday.setDate(sunday.getDate() + 6);
      label = `${monday.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${sunday.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
    } else {
      key = e.startedAt.slice(0, 10);
      label = new Date(key + "T12:00:00").toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
      });
    }

    const existing = buckets.get(key);
    if (existing) {
      existing.minutes += e.minutes;
    } else {
      buckets.set(key, { key, label, minutes: e.minutes });
    }
  }

  const rows = [...buckets.values()].sort((a, b) =>
    a.key < b.key ? 1 : a.key > b.key ? -1 : 0,
  );
  const totalMinutes = rows.reduce((s, r) => s + r.minutes, 0);
  return c.json({ groupBy, totalMinutes, rows });
});

timeRoute.patch("/entries/:entryId", async (c) => {
  const user = c.get("user");
  const entryId = c.req.param("entryId");
  const body = z
    .object({
      minutes: z.number().int().nonnegative().optional(),
      note: z.string().nullable().optional(),
      startedAt: z.string().optional(),
      endedAt: z.string().nullable().optional(),
    })
    .parse(await c.req.json());

  const existing = db
    .select()
    .from(timeEntries)
    .where(and(eq(timeEntries.id, entryId), eq(timeEntries.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  const ts = nowIso();
  let minutes = body.minutes ?? existing.minutes;
  const startedAt = body.startedAt ?? existing.startedAt;
  const endedAt =
    body.endedAt === undefined ? existing.endedAt : body.endedAt;

  if (
    body.minutes === undefined &&
    (body.startedAt !== undefined || body.endedAt !== undefined) &&
    startedAt &&
    endedAt
  ) {
    minutes = elapsedMinutes(startedAt, endedAt);
  }

  const updated = {
    ...existing,
    minutes,
    note: body.note === undefined ? existing.note : body.note,
    startedAt,
    endedAt,
    updatedAt: ts,
  };

  db.update(timeEntries)
    .set({
      minutes: updated.minutes,
      note: updated.note,
      startedAt: updated.startedAt,
      endedAt: updated.endedAt,
      updatedAt: updated.updatedAt,
    })
    .where(eq(timeEntries.id, entryId))
    .run();

  recalculateTaskActualMinutes(existing.taskId, user.id);

  const { taskMap, projectMap } = loadMaps(user.id);
  return c.json(enrichEntry(updated, taskMap, projectMap));
});

timeRoute.delete("/entries/:entryId", (c) => {
  const user = c.get("user");
  const entryId = c.req.param("entryId");
  const existing = db
    .select()
    .from(timeEntries)
    .where(and(eq(timeEntries.id, entryId), eq(timeEntries.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  const task = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, existing.taskId), eq(tasks.userId, user.id)))
    .get();

  db.delete(timeEntries).where(eq(timeEntries.id, entryId)).run();

  if (task) {
    const next = Math.max(0, (task.actualMinutes ?? 0) - (existing.minutes ?? 0));
    const ts = nowIso();
    db.update(tasks)
      .set({ actualMinutes: next, updatedAt: ts })
      .where(eq(tasks.id, task.id))
      .run();
  }

  return c.json({ ok: true });
});

timeRoute.post("/start", async (c) => {
  const user = c.get("user");
  const body = z.object({ taskId: z.string().min(1) }).parse(await c.req.json());
  const task = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, body.taskId), eq(tasks.userId, user.id)))
    .get();
  if (!task) return c.json({ error: "Task not found" }, 404);
  if (task.archived) return c.json({ error: "Task is archived" }, 400);

  const ts = nowIso();

  // Stop any other running timers for this user
  const others = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.userId, user.id), isNotNull(tasks.timerStartedAt)))
    .all()
    .filter((t) => t.id !== task.id && t.timerStartedAt);

  for (const other of others) {
    if (!other.timerStartedAt) continue;
    const mins = elapsedMinutes(other.timerStartedAt, ts);
    const entry = {
      id: id("time"),
      userId: user.id,
      taskId: other.id,
      startedAt: other.timerStartedAt,
      endedAt: ts,
      minutes: mins,
      note: null as string | null,
      createdAt: ts,
      updatedAt: ts,
    };
    db.insert(timeEntries).values(entry).run();
    db.update(tasks)
      .set({
        actualMinutes: (other.actualMinutes ?? 0) + mins,
        timerStartedAt: null,
        updatedAt: ts,
      })
      .where(eq(tasks.id, other.id))
      .run();
  }

  if (task.timerStartedAt) {
    return c.json({
      ...task,
      timerStartedAt: task.timerStartedAt,
      alreadyRunning: true,
    });
  }

  db.update(tasks)
    .set({ timerStartedAt: ts, updatedAt: ts })
    .where(eq(tasks.id, task.id))
    .run();

  return c.json({ ...task, timerStartedAt: ts, updatedAt: ts });
});

timeRoute.post("/stop", async (c) => {
  const user = c.get("user");
  const body = z
    .object({
      taskId: z.string().min(1).optional(),
      note: z.string().nullable().optional(),
    })
    .parse(await c.req.json().catch(() => ({})));

  const running = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.userId, user.id), isNotNull(tasks.timerStartedAt)))
    .all()
    .filter((t) => !!t.timerStartedAt);

  const target = body.taskId
    ? running.find((t) => t.id === body.taskId)
    : running[0];

  if (!target || !target.timerStartedAt) {
    return c.json({ error: "No running timer" }, 400);
  }

  const ts = nowIso();
  const mins = elapsedMinutes(target.timerStartedAt, ts);
  const entry = {
    id: id("time"),
    userId: user.id,
    taskId: target.id,
    startedAt: target.timerStartedAt,
    endedAt: ts,
    minutes: mins,
    note: body.note ?? null,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(timeEntries).values(entry).run();
  const actualMinutes = (target.actualMinutes ?? 0) + mins;
  db.update(tasks)
    .set({
      actualMinutes,
      timerStartedAt: null,
      updatedAt: ts,
    })
    .where(eq(tasks.id, target.id))
    .run();

  return c.json({
    task: { ...target, actualMinutes, timerStartedAt: null, updatedAt: ts },
    entry,
  });
});
