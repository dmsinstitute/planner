import {
  durationSeconds,
  enumerateDateKeys,
  formatRangeLabel,
  localDateKey,
  parseLocalDateKey,
  payPeriodRange,
  remainingSeconds,
  secondsOnLocalDate,
  weekRangeContaining,
  workEventTitle,
  dayRange,
  type WorkDashboard,
  type WorkDayLog,
  type WorkIntervalView,
  type WorkStatus,
  type WorkTimesheet,
  type WorkTimesheetView,
  type WorkTimerStatus,
} from "@dms/shared";
import { LOCAL_USER_ID } from "../session";
import { badRequest, notFound } from "./error";
import { deleteRow, getAll, getById, putRow } from "./idb";
import { newId, nowIso } from "./ids";
import { ensureWorkGoal } from "./seed";
import type { TaskRow } from "./helpers";

type GoalRow = {
  id: string;
  userId: string;
  dailyMinutes: number;
  weeklyMinutes: number;
  payPeriodDays: number;
  payPeriodAnchor: string;
  calendarId: string | null;
  createdAt: string;
  updatedAt: string;
};

type SessionRow = {
  id: string;
  userId: string;
  date: string;
  taskId: string | null;
  note: string | null;
  status: "active" | "paused" | "stopped";
  startedAt: string;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type IntervalRow = {
  id: string;
  userId: string;
  workSessionId: string;
  startTime: string;
  endTime: string | null;
  durationSeconds: number;
  calendarEventId: string | null;
  manuallyEdited: boolean;
  createdAt: string;
  updatedAt: string;
};

async function sessions(): Promise<SessionRow[]> {
  return getAll<SessionRow>("workSessions");
}

async function intervals(): Promise<IntervalRow[]> {
  return getAll<IntervalRow>("workIntervals");
}

function tzName(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}

async function taskTitle(taskId: string | null): Promise<string | null> {
  if (!taskId) return null;
  const t = await getById<TaskRow>("tasks", taskId);
  return t?.title ?? null;
}

function currentOpen(list: SessionRow[]): SessionRow | undefined {
  return [...list]
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .find((s) => s.status === "active" || s.status === "paused");
}

function openInterval(list: IntervalRow[], sessionId: string): IntervalRow | undefined {
  return list.find((iv) => iv.workSessionId === sessionId && !iv.endTime);
}

function closedForSession(list: IntervalRow[], sessionId: string): IntervalRow[] {
  return list
    .filter((iv) => iv.workSessionId === sessionId && iv.endTime)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}

async function createEventForInterval(
  interval: IntervalRow,
  session: SessionRow,
): Promise<string | null> {
  if (!interval.endTime) return null;
  if (durationSeconds(interval.startTime, interval.endTime) < 1) return null;
  const goal = (await ensureWorkGoal()) as GoalRow;
  if (!goal.calendarId) return null;
  const ts = nowIso();
  const eventId = newId("event");
  await putRow("events", {
    id: eventId,
    userId: LOCAL_USER_ID,
    calendarId: goal.calendarId,
    title: workEventTitle(await taskTitle(session.taskId)),
    description: session.note,
    location: null,
    meetingUrl: null,
    startTime: interval.startTime,
    endTime: interval.endTime,
    timezone: tzName(),
    allDay: false,
    recurrenceRule: null,
    recurrenceParentId: null,
    status: null,
    externalEventId: null,
    deletedAt: null,
    createdAt: ts,
    updatedAt: ts,
  });
  return eventId;
}

async function closeOpenInterval(
  session: SessionRow,
  endedAt: string,
): Promise<void> {
  const ivs = await intervals();
  const open = openInterval(ivs, session.id);
  if (!open) return;
  const ts = nowIso();
  const dur = durationSeconds(open.startTime, endedAt);
  const closed: IntervalRow = {
    ...open,
    endTime: endedAt,
    durationSeconds: dur,
    updatedAt: ts,
  };
  const eventId = await createEventForInterval(closed, session);
  if (eventId) closed.calendarEventId = eventId;
  await putRow("workIntervals", closed);
  await recalcTaskActual(session.taskId);
}

async function startOpenInterval(sessionId: string, ts: string): Promise<void> {
  await putRow("workIntervals", {
    id: newId("wint"),
    userId: LOCAL_USER_ID,
    workSessionId: sessionId,
    startTime: ts,
    endTime: null,
    durationSeconds: 0,
    calendarEventId: null,
    manuallyEdited: false,
    createdAt: ts,
    updatedAt: ts,
  });
}

async function recalcTaskActual(taskId: string | null) {
  if (!taskId) return;
  const t = await getById<TaskRow>("tasks", taskId);
  if (!t) return;
  const sess = (await sessions()).filter((s) => s.taskId === taskId);
  const ids = new Set(sess.map((s) => s.id));
  const workSecs = (await intervals())
    .filter((iv) => ids.has(iv.workSessionId) && iv.endTime)
    .reduce((s, iv) => s + (iv.durationSeconds ?? 0), 0);
  const entryMins = (await getAll<{ minutes?: number; endedAt?: string | null; taskId?: string; id: string }>(
    "timeEntries",
  ))
    .filter((e) => e.taskId === taskId && e.endedAt)
    .reduce((s, e) => s + (e.minutes ?? 0), 0);
  await putRow("tasks", {
    ...t,
    actualMinutes: entryMins + Math.round(workSecs / 60),
    updatedAt: nowIso(),
  });
}

function secondsInRange(
  ivs: IntervalRow[],
  rangeStart: Date,
  rangeEnd: Date,
  now: Date,
): number {
  const startIso = rangeStart.toISOString();
  const endIso = rangeEnd.toISOString();
  let total = 0;
  for (const iv of ivs) {
    const ivEnd = iv.endTime ?? now.toISOString();
    if (ivEnd < startIso || iv.startTime > endIso) continue;
    const a = Math.max(new Date(iv.startTime).getTime(), rangeStart.getTime());
    const b = Math.min(new Date(ivEnd).getTime(), rangeEnd.getTime());
    if (b > a) total += Math.round((b - a) / 1000);
  }
  return total;
}

async function buildDashboard(now = new Date()): Promise<WorkDashboard> {
  const goal = (await ensureWorkGoal()) as GoalRow;
  const ivs = await intervals();
  const today = dayRange(now);
  const week = weekRangeContaining(now);
  const todaySeconds = secondsInRange(ivs, today.start, today.end, now);
  const weekSeconds = secondsInRange(ivs, week.start, week.end, now);
  return {
    todaySeconds,
    weekSeconds,
    dailyGoalMinutes: goal.dailyMinutes,
    weeklyGoalMinutes: goal.weeklyMinutes,
    todayMet: todaySeconds >= goal.dailyMinutes * 60 && goal.dailyMinutes > 0,
    remainingTodaySeconds: remainingSeconds(todaySeconds, goal.dailyMinutes),
    remainingWeekSeconds: remainingSeconds(weekSeconds, goal.weeklyMinutes),
  };
}

function enrich(
  iv: IntervalRow,
  session: SessionRow | undefined,
  title: string | null,
): WorkIntervalView {
  return {
    ...iv,
    taskId: session?.taskId ?? null,
    taskTitle: title,
    note: session?.note ?? null,
    sessionId: iv.workSessionId,
  };
}

export async function getWorkStatus(): Promise<WorkStatus> {
  const goal = (await ensureWorkGoal()) as GoalRow;
  const sessList = await sessions();
  const ivs = await intervals();
  const session = currentOpen(sessList) ?? null;
  const runningInterval = session
    ? (openInterval(ivs, session.id) ?? null)
    : null;
  let status: WorkTimerStatus = "idle";
  if (session?.status === "active" && runningInterval) status = "running";
  else if (session?.status === "paused") status = "paused";
  else if (session?.status === "active") status = "paused";
  const closedSessionSeconds = session
    ? closedForSession(ivs, session.id).reduce(
        (s, iv) => s + (iv.durationSeconds ?? 0),
        0,
      )
    : 0;
  return {
    status,
    goal: goal as WorkStatus["goal"],
    session,
    runningInterval,
    closedSessionSeconds,
    taskId: session?.taskId ?? null,
    taskTitle: session ? await taskTitle(session.taskId) : null,
    note: session?.note ?? null,
    serverNow: nowIso(),
    dashboard: await buildDashboard(),
  };
}

export async function startWork(opts?: {
  taskId?: string | null;
  note?: string | null;
}): Promise<WorkStatus> {
  await ensureWorkGoal();
  const ts = nowIso();
  const sessList = await sessions();
  const ivs = await intervals();
  const open = currentOpen(sessList);
  if (open?.status === "active" && openInterval(ivs, open.id)) {
    if (opts?.taskId !== undefined) await linkWorkTask(opts.taskId);
    return getWorkStatus();
  }
  if (open?.status === "paused" || (open && !openInterval(ivs, open.id))) {
    const next = {
      ...open,
      taskId: opts?.taskId === undefined ? open.taskId : opts.taskId,
      note: opts?.note === undefined ? open.note : opts.note,
      status: "active" as const,
      updatedAt: ts,
    };
    await putRow("workSessions", next);
    await startOpenInterval(open.id, ts);
    return getWorkStatus();
  }
  const session: SessionRow = {
    id: newId("wses"),
    userId: LOCAL_USER_ID,
    date: localDateKey(),
    taskId: opts?.taskId ?? null,
    note: opts?.note ?? null,
    status: "active",
    startedAt: ts,
    endedAt: null,
    createdAt: ts,
    updatedAt: ts,
  };
  await putRow("workSessions", session);
  await startOpenInterval(session.id, ts);
  return getWorkStatus();
}

export async function pauseWork(): Promise<WorkStatus> {
  const open = currentOpen(await sessions());
  if (!open) badRequest("No active work session");
  const ts = nowIso();
  await closeOpenInterval(open, ts);
  await putRow("workSessions", { ...open, status: "paused", updatedAt: ts });
  return getWorkStatus();
}

export async function resumeWork(opts?: {
  taskId?: string | null;
}): Promise<WorkStatus> {
  const open = currentOpen(await sessions());
  if (!open) return startWork(opts);
  const ivs = await intervals();
  if (openInterval(ivs, open.id)) return getWorkStatus();
  const ts = nowIso();
  await putRow("workSessions", {
    ...open,
    status: "active",
    taskId: opts?.taskId === undefined ? open.taskId : opts.taskId,
    updatedAt: ts,
  });
  await startOpenInterval(open.id, ts);
  return getWorkStatus();
}

export async function stopWork(): Promise<WorkStatus> {
  const open = currentOpen(await sessions());
  if (!open) badRequest("No active work session");
  const ts = nowIso();
  await closeOpenInterval(open, ts);
  await putRow("workSessions", {
    ...open,
    status: "stopped",
    endedAt: ts,
    updatedAt: ts,
  });
  return getWorkStatus();
}

export async function linkWorkTask(
  taskId: string | null,
  note?: string | null,
): Promise<WorkStatus> {
  const open = currentOpen(await sessions());
  if (!open) badRequest("No active work session");
  if (taskId) {
    const t = await getById<TaskRow>("tasks", taskId);
    if (!t) notFound("Task not found");
  }
  const ts = nowIso();
  const nextNote = note === undefined ? open.note : note;
  await putRow("workSessions", {
    ...open,
    taskId,
    note: nextNote,
    updatedAt: ts,
  });
  await recalcTaskActual(open.taskId);
  await recalcTaskActual(taskId);
  return getWorkStatus();
}

export async function getWorkLog(
  fromKey: string,
  toKey: string,
): Promise<{ days: WorkDayLog[] }> {
  const start = parseLocalDateKey(fromKey);
  const endDate = parseLocalDateKey(toKey);
  endDate.setHours(23, 59, 59, 999);
  const sessList = await sessions();
  const sessMap = new Map(sessList.map((s) => [s.id, s]));
  const ivs = await intervals();
  const now = nowIso();
  const keys = enumerateDateKeys(start, parseLocalDateKey(toKey));
  const days: WorkDayLog[] = [];
  for (const date of keys) {
    let total = 0;
    const unique: WorkIntervalView[] = [];
    const seen = new Set<string>();
    for (const iv of ivs) {
      const ivEnd = iv.endTime ?? now;
      const secs = secondsOnLocalDate(iv.startTime, ivEnd, date);
      if (secs <= 0) continue;
      total += secs;
      if (!seen.has(iv.id)) {
        seen.add(iv.id);
        const session = sessMap.get(iv.workSessionId);
        unique.push(
          enrich(iv, session, await taskTitle(session?.taskId ?? null)),
        );
      }
    }
    days.push({ date, totalSeconds: total, intervals: unique });
  }
  return { days };
}

export async function getTimesheet(
  view: WorkTimesheetView,
  startKey?: string,
  endKey?: string,
): Promise<WorkTimesheet> {
  const goal = (await ensureWorkGoal()) as GoalRow;
  const now = new Date();
  let start: Date;
  let end: Date;
  if (view === "day") {
    const d = startKey ? parseLocalDateKey(startKey) : now;
    const r = dayRange(d);
    start = r.start;
    end = r.end;
  } else if (view === "week") {
    const d = startKey ? parseLocalDateKey(startKey) : now;
    const r = weekRangeContaining(d);
    start = r.start;
    end = r.end;
  } else if (view === "pay_period") {
    const d = startKey ? parseLocalDateKey(startKey) : now;
    const r = payPeriodRange(d, goal.payPeriodAnchor, goal.payPeriodDays);
    start = r.start;
    end = r.end;
  } else if (!startKey || !endKey) {
    const r = weekRangeContaining(now);
    start = r.start;
    end = r.end;
  } else {
    start = parseLocalDateKey(startKey);
    end = parseLocalDateKey(endKey);
    end.setHours(23, 59, 59, 999);
  }
  const from = localDateKey(start);
  const to = localDateKey(end);
  const { days: log } = await getWorkLog(from, to);
  const days = log.map((day) => ({
    date: day.date,
    totalSeconds: day.totalSeconds,
    intervals: day.intervals
      .filter((iv) => iv.endTime)
      .map((iv) => ({
        id: iv.id,
        startTime: iv.startTime,
        endTime: iv.endTime as string,
        durationSeconds: iv.durationSeconds,
        taskTitle: iv.taskTitle,
      })),
  }));
  const totalSeconds = days.reduce((s, d) => s + d.totalSeconds, 0);
  return {
    view,
    start: from,
    end: to,
    label: from === to ? from : formatRangeLabel(from, to),
    totalSeconds,
    days,
  };
}

export async function updateWorkGoal(body: {
  dailyMinutes?: number;
  weeklyMinutes?: number;
  payPeriodDays?: number;
  payPeriodAnchor?: string;
}) {
  const goal = (await ensureWorkGoal()) as GoalRow;
  const next = {
    ...goal,
    dailyMinutes: body.dailyMinutes ?? goal.dailyMinutes,
    weeklyMinutes: body.weeklyMinutes ?? goal.weeklyMinutes,
    payPeriodDays: body.payPeriodDays ?? goal.payPeriodDays,
    payPeriodAnchor: body.payPeriodAnchor ?? goal.payPeriodAnchor,
    updatedAt: nowIso(),
  };
  await putRow("workGoals", next);
  return next;
}

export async function addInterval(body: {
  startTime: string;
  endTime: string;
  taskId?: string | null;
  note?: string | null;
}): Promise<WorkIntervalView> {
  const ts = nowIso();
  const session: SessionRow = {
    id: newId("wses"),
    userId: LOCAL_USER_ID,
    date: localDateKey(new Date(body.startTime)),
    taskId: body.taskId ?? null,
    note: body.note ?? null,
    status: "stopped",
    startedAt: body.startTime,
    endedAt: body.endTime,
    createdAt: ts,
    updatedAt: ts,
  };
  await putRow("workSessions", session);
  const iv: IntervalRow = {
    id: newId("wint"),
    userId: LOCAL_USER_ID,
    workSessionId: session.id,
    startTime: body.startTime,
    endTime: body.endTime,
    durationSeconds: durationSeconds(body.startTime, body.endTime),
    calendarEventId: null,
    manuallyEdited: true,
    createdAt: ts,
    updatedAt: ts,
  };
  const eventId = await createEventForInterval(iv, session);
  if (eventId) iv.calendarEventId = eventId;
  await putRow("workIntervals", iv);
  await recalcTaskActual(session.taskId);
  return enrich(iv, session, await taskTitle(session.taskId));
}

export async function updateInterval(
  id: string,
  body: {
    startTime?: string;
    endTime?: string;
    taskId?: string | null;
    note?: string | null;
  },
): Promise<WorkIntervalView> {
  const iv = await getById<IntervalRow>("workIntervals", id);
  if (!iv) notFound("Interval not found");
  const session = await getById<SessionRow>("workSessions", iv.workSessionId);
  if (!session) notFound("Session not found");
  const ts = nowIso();
  const nextIv: IntervalRow = {
    ...iv,
    startTime: body.startTime ?? iv.startTime,
    endTime: body.endTime === undefined ? iv.endTime : body.endTime,
    manuallyEdited: true,
    updatedAt: ts,
  };
  if (nextIv.endTime) {
    nextIv.durationSeconds = durationSeconds(nextIv.startTime, nextIv.endTime);
  }
  const nextSession: SessionRow = {
    ...session,
    taskId: body.taskId === undefined ? session.taskId : body.taskId,
    note: body.note === undefined ? session.note : body.note,
    updatedAt: ts,
  };
  await putRow("workSessions", nextSession);
  await putRow("workIntervals", nextIv);
  if (nextIv.calendarEventId && nextIv.endTime) {
    const ev = await getById<Record<string, unknown> & { id: string }>(
      "events",
      nextIv.calendarEventId,
    );
    if (ev && !ev.deletedAt) {
      await putRow("events", {
        ...ev,
        title: workEventTitle(await taskTitle(nextSession.taskId)),
        description: nextSession.note,
        startTime: nextIv.startTime,
        endTime: nextIv.endTime,
        updatedAt: ts,
      });
    }
  }
  await recalcTaskActual(session.taskId);
  await recalcTaskActual(nextSession.taskId);
  return enrich(nextIv, nextSession, await taskTitle(nextSession.taskId));
}

export async function removeInterval(id: string): Promise<{ ok: boolean }> {
  const iv = await getById<IntervalRow>("workIntervals", id);
  if (!iv) notFound("Interval not found");
  const session = await getById<SessionRow>("workSessions", iv.workSessionId);
  if (iv.calendarEventId) {
    const ev = await getById<Record<string, unknown> & { id: string }>(
      "events",
      iv.calendarEventId,
    );
    if (ev) {
      const ts = nowIso();
      await putRow("events", { ...ev, deletedAt: ts, updatedAt: ts });
    }
  }
  await deleteRow("workIntervals", id);
  const leftover = (await intervals()).filter((x) => x.workSessionId === iv.workSessionId);
  if (leftover.length === 0 && session) {
    await deleteRow("workSessions", session.id);
  }
  await recalcTaskActual(session?.taskId ?? null);
  return { ok: true };
}

export async function intervalHistory(id: string) {
  return (await getAll<{ id: string; intervalId: string }>("workIntervalEdits")).filter(
    (e) => e.intervalId === id,
  );
}
