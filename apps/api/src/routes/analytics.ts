import { Hono } from "hono";
import { eq } from "drizzle-orm";
import type { AnalyticsSummary } from "@dms/shared";
import { isOpenTaskStatus } from "@dms/shared";
import { db } from "../db/client.js";
import { goals, planningBlocks, projects, tasks, timeEntries } from "../db/schema.js";
import { endOfDay, startOfDay } from "../util.js";

export const analyticsRoute = new Hono();

function startOfWeek(d = new Date()): Date {
  const x = startOfDay(d);
  const day = x.getDay();
  const diff = day === 0 ? -6 : 1 - day; // Monday start
  x.setDate(x.getDate() + diff);
  return x;
}

function dateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function parseRange(fromQ?: string, toQ?: string): { start: Date; end: Date } {
  if (fromQ && toQ) {
    const start = startOfDay(new Date(fromQ));
    const end = endOfDay(new Date(toQ));
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && start <= end) {
      return { start, end };
    }
  }
  if (fromQ && !toQ) {
    const start = startOfDay(new Date(fromQ));
    if (!Number.isNaN(start.getTime())) {
      return { start, end: endOfDay(new Date()) };
    }
  }
  const weekStart = startOfWeek();
  const weekEnd = endOfDay(new Date(weekStart.getTime() + 6 * 86400000));
  return { start: weekStart, end: weekEnd };
}

function eachDay(start: Date, end: Date): string[] {
  const keys: string[] = [];
  const cur = startOfDay(start);
  const last = startOfDay(end);
  while (cur <= last) {
    keys.push(dateKey(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return keys;
}

/** Consecutive days ending today (or yesterday) with ≥1 completion. */
function computeStreak(completedDates: Set<string>): number {
  const today = dateKey(startOfDay(new Date()));
  const yesterdayDate = startOfDay(new Date());
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = dateKey(yesterdayDate);

  let cursor: string;
  if (completedDates.has(today)) {
    cursor = today;
  } else if (completedDates.has(yesterday)) {
    cursor = yesterday;
  } else {
    return 0;
  }

  let streak = 0;
  let d = new Date(cursor + "T12:00:00");
  while (completedDates.has(dateKey(d))) {
    streak += 1;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

analyticsRoute.get("/summary", (c) => {
  const user = c.get("user");
  const { start, end } = parseRange(c.req.query("from"), c.req.query("to"));
  const rangeStartIso = start.toISOString();
  const rangeEndIso = end.toISOString();
  const dayKeys = eachDay(start, end);

  const allTasks = db
    .select()
    .from(tasks)
    .where(eq(tasks.userId, user.id))
    .all();
  const allProjects = db
    .select()
    .from(projects)
    .where(eq(projects.userId, user.id))
    .all();
  const allGoals = db
    .select()
    .from(goals)
    .where(eq(goals.userId, user.id))
    .all();

  const open = allTasks.filter((t) => !t.archived && isOpenTaskStatus(t.status));
  const completed = allTasks.filter(
    (t) => !t.archived && t.status === "completed",
  );
  const completedInRange = completed.filter(
    (t) =>
      t.completedAt &&
      t.completedAt >= rangeStartIso &&
      t.completedAt <= rangeEndIso,
  );

  const byStatus: Record<string, number> = {};
  for (const t of allTasks.filter((x) => !x.archived)) {
    byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
  }

  const blocks = db
    .select()
    .from(planningBlocks)
    .where(eq(planningBlocks.userId, user.id))
    .all()
    .filter(
      (b) =>
        b.status === "scheduled" &&
        b.endTime >= rangeStartIso &&
        b.startTime <= rangeEndIso,
    );

  let plannedMinutesThisWeek = 0;
  const plannedByDay = new Map<string, number>();
  for (const key of dayKeys) plannedByDay.set(key, 0);

  for (const b of blocks) {
    const mins = Math.max(
      0,
      Math.round(
        (new Date(b.endTime).getTime() - new Date(b.startTime).getTime()) /
          60_000,
      ),
    );
    plannedMinutesThisWeek += mins;
    // Attribute to start day within range
    const day = b.startTime.slice(0, 10);
    if (plannedByDay.has(day)) {
      plannedByDay.set(day, (plannedByDay.get(day) ?? 0) + mins);
    }
  }

  const entries = db
    .select()
    .from(timeEntries)
    .where(eq(timeEntries.userId, user.id))
    .all()
    .filter((e) => e.startedAt >= rangeStartIso && e.startedAt <= rangeEndIso);
  const actualMinutesThisWeek = entries.reduce((s, e) => s + e.minutes, 0);

  const actualByDay = new Map<string, number>();
  for (const key of dayKeys) actualByDay.set(key, 0);
  for (const e of entries) {
    const day = e.startedAt.slice(0, 10);
    if (actualByDay.has(day)) {
      actualByDay.set(day, (actualByDay.get(day) ?? 0) + e.minutes);
    }
  }

  const estimatedMinutesOpen = open.reduce(
    (s, t) => s + (t.estimatedMinutes ?? 0),
    0,
  );

  const totalDecided = open.length + completed.length;
  const completionRate =
    totalDecided === 0 ? 0 : completed.length / totalDecided;

  const completionsByDay = dayKeys.map((key) => ({
    date: key,
    count: completedInRange.filter(
      (t) => t.completedAt && t.completedAt.slice(0, 10) === key,
    ).length,
  }));

  const plannedVsActualByDay = dayKeys.map((key) => ({
    date: key,
    plannedMinutes: plannedByDay.get(key) ?? 0,
    actualMinutes: actualByDay.get(key) ?? 0,
  }));

  const completionDateSet = new Set(
    completed
      .filter((t) => t.completedAt)
      .map((t) => t.completedAt!.slice(0, 10)),
  );
  const streakDays = computeStreak(completionDateSet);

  const summary: AnalyticsSummary = {
    tasksOpen: open.length,
    tasksCompleted: completed.length,
    tasksCompletedThisWeek: completedInRange.length,
    projectsActive: allProjects.filter(
      (p) => !p.archived && p.status === "active",
    ).length,
    goalsActive: allGoals.filter((g) => !g.archived && g.status === "active")
      .length,
    plannedMinutesThisWeek,
    actualMinutesThisWeek,
    estimatedMinutesOpen,
    completionRate,
    streakDays,
    rangeStart: rangeStartIso,
    rangeEnd: rangeEndIso,
    byStatus,
    completionsByDay,
    plannedVsActualByDay,
  };

  return c.json(summary);
});
