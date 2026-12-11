import { and, desc, eq } from "drizzle-orm";
import {
  DEFAULT_PAY_PERIOD_DAYS,
  DEFAULT_WORK_DAILY_MINUTES,
  DEFAULT_WORK_WEEKLY_MINUTES,
  WORK_CALENDAR_COLOR,
  WORK_CALENDAR_NAME,
  addLocalDays,
  dayRange,
  durationSeconds,
  enumerateDateKeys,
  formatRangeLabel,
  localDateKey,
  mondayAnchorFor,
  parseLocalDateKey,
  payPeriodRange,
  remainingSeconds,
  secondsOnLocalDate,
  weekRangeContaining,
  workEventTitle,
  type CreateManualWorkIntervalInput,
  type UpdateWorkGoalInput,
  type UpdateWorkIntervalInput,
  type WorkDashboard,
  type WorkDayLog,
  type WorkIntervalView,
  type WorkSession,
  type WorkSessionStatus,
  type WorkStatus,
  type WorkTimesheet,
  type WorkTimesheetDay,
  type WorkTimesheetView,
  type WorkTimerStatus,
} from "@dms/shared";
import { db } from "../db/client.js";
import {
  calendarEvents,
  calendars,
  tasks,
  timeEntries,
  workGoals,
  workIntervalEdits,
  workIntervals,
  workSessions,
} from "../db/schema.js";
import { providerForCalendar } from "./google-sync.js";
import { id, nowIso } from "../util.js";

type SessionRow = typeof workSessions.$inferSelect;
type IntervalRow = typeof workIntervals.$inferSelect;
type GoalRow = typeof workGoals.$inferSelect;

function sessionStatus(raw: string): WorkSessionStatus {
  if (raw === "paused" || raw === "stopped") return raw;
  return "active";
}

function toWorkSession(row: SessionRow): WorkSession {
  return { ...row, status: sessionStatus(row.status) };
}

function tzName(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}

export function ensureWorkGoal(userId: string): GoalRow {
  const existing = db
    .select()
    .from(workGoals)
    .where(eq(workGoals.userId, userId))
    .get();
  const ts = nowIso();
  if (existing) {
    const calendarId = ensureWorkCalendar(userId, existing.calendarId);
    if (calendarId !== existing.calendarId) {
      db.update(workGoals)
        .set({ calendarId, updatedAt: ts })
        .where(eq(workGoals.id, existing.id))
        .run();
      return { ...existing, calendarId, updatedAt: ts };
    }
    return existing;
  }
  const calendarId = ensureWorkCalendar(userId, null);
  const row = {
    id: id("wgoal"),
    userId,
    dailyMinutes: DEFAULT_WORK_DAILY_MINUTES,
    weeklyMinutes: DEFAULT_WORK_WEEKLY_MINUTES,
    payPeriodDays: DEFAULT_PAY_PERIOD_DAYS,
    payPeriodAnchor: mondayAnchorFor(),
    calendarId,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(workGoals).values(row).run();
  return row;
}

function ensureWorkCalendar(userId: string, knownId: string | null): string {
  if (knownId) {
    const cal = db
      .select()
      .from(calendars)
      .where(and(eq(calendars.id, knownId), eq(calendars.userId, userId)))
      .get();
    if (cal && !cal.isPlanning) return cal.id;
  }
  const named = db
    .select()
    .from(calendars)
    .where(and(eq(calendars.userId, userId), eq(calendars.name, WORK_CALENDAR_NAME)))
    .all()
    .find((c) => !c.isPlanning);
  if (named) return named.id;

  const ts = nowIso();
  const row = {
    id: id("cal"),
    userId,
    externalAccountId: null as string | null,
    provider: "local" as const,
    name: WORK_CALENDAR_NAME,
    color: WORK_CALENDAR_COLOR,
    externalCalendarId: null as string | null,
    isPrimary: false,
    isPlanning: false,
    isVisible: true,
    humanPermission: "write" as const,
    agentPermission: "none" as const,
    syncToken: null as string | null,
    lastFullSyncAt: null as string | null,
    googleChannelId: null as string | null,
    googleResourceId: null as string | null,
    googleChannelToken: null as string | null,
    googleChannelExpiration: null as string | null,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(calendars).values(row).run();
  return row.id;
}

function currentOpenSession(userId: string): SessionRow | undefined {
  return db
    .select()
    .from(workSessions)
    .where(eq(workSessions.userId, userId))
    .orderBy(desc(workSessions.startedAt))
    .all()
    .find((s) => s.status === "active" || s.status === "paused");
}

function openIntervalForSession(
  userId: string,
  sessionId: string,
): IntervalRow | undefined {
  return db
    .select()
    .from(workIntervals)
    .where(
      and(
        eq(workIntervals.userId, userId),
        eq(workIntervals.workSessionId, sessionId),
      ),
    )
    .all()
    .find((iv) => !iv.endTime);
}

function closedIntervalsForSession(
  userId: string,
  sessionId: string,
): IntervalRow[] {
  return db
    .select()
    .from(workIntervals)
    .where(
      and(
        eq(workIntervals.userId, userId),
        eq(workIntervals.workSessionId, sessionId),
      ),
    )
    .all()
    .filter((iv) => !!iv.endTime)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}

function taskTitle(userId: string, taskId: string | null): string | null {
  if (!taskId) return null;
  const t = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
    .get();
  return t?.title ?? null;
}

function recordEdit(
  userId: string,
  intervalId: string,
  field: string,
  oldValue: string | null,
  newValue: string | null,
) {
  if (oldValue === newValue) return;
  const ts = nowIso();
  db.insert(workIntervalEdits)
    .values({
      id: id("wedit"),
      userId,
      intervalId,
      field,
      oldValue,
      newValue,
      createdAt: ts,
    })
    .run();
}

async function createCalendarEventForInterval(
  userId: string,
  interval: IntervalRow,
  session: SessionRow,
): Promise<string | null> {
  if (!interval.endTime) return null;
  if (durationSeconds(interval.startTime, interval.endTime) < 1) return null;
  const goal = ensureWorkGoal(userId);
  const calendarId = goal.calendarId;
  if (!calendarId) return null;
  const cal = db
    .select()
    .from(calendars)
    .where(and(eq(calendars.id, calendarId), eq(calendars.userId, userId)))
    .get();
  if (!cal) return null;

  const title = workEventTitle(taskTitle(userId, session.taskId));
  const ts = nowIso();
  let externalEventId: string | null = null;
  try {
    const provider = await providerForCalendar(cal);
    const created = await provider.createEvent(cal.externalCalendarId ?? cal.id, {
      title,
      description: session.note,
      startTime: interval.startTime,
      endTime: interval.endTime,
      allDay: false,
      location: null,
    });
    externalEventId = created.externalId;
  } catch {
    /* local copy is enough */
  }

  const eventId = id("event");
  db.insert(calendarEvents)
    .values({
      id: eventId,
      userId,
      calendarId: cal.id,
      title,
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
      externalEventId,
      externalUpdatedAt: null,
      syncHash: null,
      deletedAt: null,
      createdAt: ts,
      updatedAt: ts,
    })
    .run();
  return eventId;
}

async function updateCalendarEventForInterval(
  userId: string,
  interval: IntervalRow,
  session: SessionRow,
) {
  if (!interval.calendarEventId || !interval.endTime) return;
  const event = db
    .select()
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.id, interval.calendarEventId),
        eq(calendarEvents.userId, userId),
      ),
    )
    .get();
  if (!event || event.deletedAt) return;
  const title = workEventTitle(taskTitle(userId, session.taskId));
  const ts = nowIso();
  db.update(calendarEvents)
    .set({
      title,
      description: session.note,
      startTime: interval.startTime,
      endTime: interval.endTime,
      updatedAt: ts,
    })
    .where(eq(calendarEvents.id, event.id))
    .run();
  const cal = db
    .select()
    .from(calendars)
    .where(eq(calendars.id, event.calendarId))
    .get();
  if (cal?.provider === "google" && event.externalEventId) {
    try {
      const provider = await providerForCalendar(cal);
      await provider.updateEvent(
        cal.externalCalendarId ?? cal.id,
        event.externalEventId,
        {
          title,
          description: session.note,
          startTime: interval.startTime,
          endTime: interval.endTime,
          allDay: false,
          location: event.location,
        },
      );
    } catch (err) {
      console.error("Work calendar event update failed", err);
    }
  }
}

async function softDeleteCalendarEvent(userId: string, eventId: string | null) {
  if (!eventId) return;
  const existing = db
    .select()
    .from(calendarEvents)
    .where(and(eq(calendarEvents.id, eventId), eq(calendarEvents.userId, userId)))
    .get();
  if (!existing || existing.deletedAt) return;
  const ts = nowIso();
  db.update(calendarEvents)
    .set({ deletedAt: ts, updatedAt: ts })
    .where(eq(calendarEvents.id, eventId))
    .run();
}

async function closeOpenInterval(
  userId: string,
  session: SessionRow,
  endedAt: string,
): Promise<IntervalRow[]> {
  const open = openIntervalForSession(userId, session.id);
  if (!open) return [];

  const startMs = new Date(open.startTime).getTime();
  const endMs = new Date(endedAt).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    const dur = Math.max(0, durationSeconds(open.startTime, endedAt));
    const ts = nowIso();
    db.update(workIntervals)
      .set({
        endTime: endedAt,
        durationSeconds: dur,
        updatedAt: ts,
      })
      .where(eq(workIntervals.id, open.id))
      .run();
    const closed = {
      ...open,
      endTime: endedAt,
      durationSeconds: dur,
      updatedAt: ts,
    };
    const eventId = await createCalendarEventForInterval(userId, closed, session);
    if (eventId) {
      db.update(workIntervals)
        .set({ calendarEventId: eventId, updatedAt: ts })
        .where(eq(workIntervals.id, open.id))
        .run();
      closed.calendarEventId = eventId;
    }
    await recalcTaskActual(userId, session.taskId);
    return [closed];
  }

  const pieces: { start: string; end: string }[] = [];
  let cursor = new Date(startMs);
  const endDate = new Date(endMs);
  while (localDateKey(cursor) < localDateKey(endDate)) {
    const nextMidnight = new Date(
      cursor.getFullYear(),
      cursor.getMonth(),
      cursor.getDate() + 1,
      0,
      0,
      0,
      0,
    );
    pieces.push({
      start: cursor.toISOString(),
      end: nextMidnight.toISOString(),
    });
    cursor = nextMidnight;
  }
  pieces.push({ start: cursor.toISOString(), end: endedAt });

  const first = pieces[0]!;
  const rest = pieces.slice(1);
  const ts = nowIso();
  const firstDur = durationSeconds(first.start, first.end);
  db.update(workIntervals)
    .set({
      startTime: first.start,
      endTime: first.end,
      durationSeconds: firstDur,
      updatedAt: ts,
    })
    .where(eq(workIntervals.id, open.id))
    .run();
  const firstClosed: IntervalRow = {
    ...open,
    startTime: first.start,
    endTime: first.end,
    durationSeconds: firstDur,
    updatedAt: ts,
  };
  const firstEvent = await createCalendarEventForInterval(
    userId,
    firstClosed,
    session,
  );
  if (firstEvent) {
    db.update(workIntervals)
      .set({ calendarEventId: firstEvent, updatedAt: ts })
      .where(eq(workIntervals.id, open.id))
      .run();
    firstClosed.calendarEventId = firstEvent;
  }

  const closed: IntervalRow[] = [firstClosed];
  for (const piece of rest) {
    const dur = durationSeconds(piece.start, piece.end);
    if (dur < 1) continue;
    const row: IntervalRow = {
      id: id("wint"),
      userId,
      workSessionId: session.id,
      startTime: piece.start,
      endTime: piece.end,
      durationSeconds: dur,
      calendarEventId: null,
      manuallyEdited: false,
      createdAt: ts,
      updatedAt: ts,
    };
    db.insert(workIntervals).values(row).run();
    const eventId = await createCalendarEventForInterval(userId, row, session);
    if (eventId) {
      db.update(workIntervals)
        .set({ calendarEventId: eventId, updatedAt: ts })
        .where(eq(workIntervals.id, row.id))
        .run();
      row.calendarEventId = eventId;
    }
    closed.push(row);
  }

  await recalcTaskActual(userId, session.taskId);
  return closed;
}

function startOpenInterval(userId: string, sessionId: string, ts: string) {
  const row = {
    id: id("wint"),
    userId,
    workSessionId: sessionId,
    startTime: ts,
    endTime: null as string | null,
    durationSeconds: 0,
    calendarEventId: null as string | null,
    manuallyEdited: false,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(workIntervals).values(row).run();
  return row;
}

function intervalsOverlappingRange(
  userId: string,
  rangeStartIso: string,
  rangeEndIso: string,
): IntervalRow[] {
  return db
    .select()
    .from(workIntervals)
    .where(eq(workIntervals.userId, userId))
    .all()
    .filter((iv) => {
      const end = iv.endTime ?? nowIso();
      return iv.startTime < rangeEndIso && end > rangeStartIso;
    });
}

function sessionMap(userId: string): Map<string, SessionRow> {
  const rows = db
    .select()
    .from(workSessions)
    .where(eq(workSessions.userId, userId))
    .all();
  return new Map(rows.map((s) => [s.id, s]));
}

function secondsInRange(
  userId: string,
  rangeStart: Date,
  rangeEnd: Date,
  now = new Date(),
): number {
  const startIso = rangeStart.toISOString();
  const endIso = rangeEnd.toISOString();
  let total = 0;
  for (const iv of intervalsOverlappingRange(userId, startIso, endIso)) {
    const ivEnd = iv.endTime ?? now.toISOString();
    const a = Math.max(new Date(iv.startTime).getTime(), rangeStart.getTime());
    const b = Math.min(new Date(ivEnd).getTime(), rangeEnd.getTime());
    if (b > a) total += Math.round((b - a) / 1000);
  }
  return total;
}

export function buildDashboard(userId: string, now = new Date()): WorkDashboard {
  const goal = ensureWorkGoal(userId);
  const today = dayRange(now);
  const week = weekRangeContaining(now);
  const todaySeconds = secondsInRange(userId, today.start, today.end, now);
  const weekSeconds = secondsInRange(userId, week.start, week.end, now);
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

function closedSessionSeconds(userId: string, sessionId: string): number {
  return closedIntervalsForSession(userId, sessionId).reduce(
    (s, iv) => s + (iv.durationSeconds ?? 0),
    0,
  );
}

export function getWorkStatus(userId: string): WorkStatus {
  const goal = ensureWorkGoal(userId);
  const session = currentOpenSession(userId) ?? null;
  const runningInterval = session
    ? (openIntervalForSession(userId, session.id) ?? null)
    : null;
  let status: WorkTimerStatus = "idle";
  if (session?.status === "active" && runningInterval) status = "running";
  else if (session?.status === "paused") status = "paused";
  else if (session?.status === "active") status = "paused";

  return {
    status,
    goal,
    session: session ? toWorkSession(session) : null,
    runningInterval,
    closedSessionSeconds: session
      ? closedSessionSeconds(userId, session.id)
      : 0,
    taskId: session?.taskId ?? null,
    taskTitle: session ? taskTitle(userId, session.taskId) : null,
    note: session?.note ?? null,
    serverNow: nowIso(),
    dashboard: buildDashboard(userId),
  };
}

export async function startWork(
  userId: string,
  opts?: { taskId?: string | null; note?: string | null },
): Promise<WorkStatus> {
  ensureWorkGoal(userId);
  const ts = nowIso();
  const open = currentOpenSession(userId);
  if (open?.status === "active" && openIntervalForSession(userId, open.id)) {
    if (opts?.taskId !== undefined) {
      await linkWorkTask(userId, opts.taskId);
    }
    return getWorkStatus(userId);
  }
  if (
    open?.status === "paused" ||
    (open && !openIntervalForSession(userId, open.id))
  ) {
    db.update(workSessions)
      .set({
        taskId: opts?.taskId === undefined ? open.taskId : opts.taskId,
        note: opts?.note === undefined ? open.note : opts.note,
        status: "active",
        updatedAt: ts,
      })
      .where(eq(workSessions.id, open.id))
      .run();
    startOpenInterval(userId, open.id, ts);
    return getWorkStatus(userId);
  }

  const session = {
    id: id("wses"),
    userId,
    date: localDateKey(),
    taskId: opts?.taskId ?? null,
    note: opts?.note ?? null,
    status: "active" as const,
    startedAt: ts,
    endedAt: null as string | null,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(workSessions).values(session).run();
  startOpenInterval(userId, session.id, ts);
  return getWorkStatus(userId);
}

export async function pauseWork(userId: string): Promise<WorkStatus> {
  const session = currentOpenSession(userId);
  if (!session) {
    const err = new Error("No active work session");
    (err as Error & { status: number }).status = 400;
    throw err;
  }
  const ts = nowIso();
  await closeOpenInterval(userId, session, ts);
  db.update(workSessions)
    .set({ status: "paused", updatedAt: ts })
    .where(eq(workSessions.id, session.id))
    .run();
  return getWorkStatus(userId);
}

export async function resumeWork(
  userId: string,
  opts?: { taskId?: string | null },
): Promise<WorkStatus> {
  const session = currentOpenSession(userId);
  if (!session) {
    return startWork(userId, opts);
  }
  if (openIntervalForSession(userId, session.id)) {
    return getWorkStatus(userId);
  }
  const ts = nowIso();
  db.update(workSessions)
    .set({
      status: "active",
      taskId: opts?.taskId === undefined ? session.taskId : opts.taskId,
      updatedAt: ts,
    })
    .where(eq(workSessions.id, session.id))
    .run();
  startOpenInterval(userId, session.id, ts);
  return getWorkStatus(userId);
}

export async function stopWork(userId: string): Promise<WorkStatus> {
  const session = currentOpenSession(userId);
  if (!session) {
    const err = new Error("No active work session");
    (err as Error & { status: number }).status = 400;
    throw err;
  }
  const ts = nowIso();
  await closeOpenInterval(userId, session, ts);
  db.update(workSessions)
    .set({ status: "stopped", endedAt: ts, updatedAt: ts })
    .where(eq(workSessions.id, session.id))
    .run();
  return getWorkStatus(userId);
}

export async function linkWorkTask(
  userId: string,
  taskId: string | null,
  note?: string | null,
): Promise<WorkStatus> {
  const session = currentOpenSession(userId);
  if (!session) {
    const err = new Error("No active work session");
    (err as Error & { status: number }).status = 400;
    throw err;
  }
  if (taskId) {
    const t = db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
      .get();
    if (!t) {
      const err = new Error("Task not found");
      (err as Error & { status: number }).status = 404;
      throw err;
    }
  }
  const ts = nowIso();
  const nextNote = note === undefined ? session.note : note;
  db.update(workSessions)
    .set({ taskId, note: nextNote, updatedAt: ts })
    .where(eq(workSessions.id, session.id))
    .run();
  const updated = { ...session, taskId, note: nextNote, updatedAt: ts };
  for (const iv of closedIntervalsForSession(userId, session.id)) {
    await updateCalendarEventForInterval(userId, iv, updated);
  }
  await recalcTaskActual(userId, session.taskId);
  await recalcTaskActual(userId, taskId);
  return getWorkStatus(userId);
}

async function recalcTaskActual(userId: string, taskId: string | null) {
  if (!taskId) return;
  const entryMins = db
    .select()
    .from(timeEntries)
    .where(and(eq(timeEntries.userId, userId), eq(timeEntries.taskId, taskId)))
    .all()
    .filter((e) => e.endedAt != null)
    .reduce((s, e) => s + (e.minutes ?? 0), 0);
  const sessionIds = new Set(
    db
      .select()
      .from(workSessions)
      .where(
        and(eq(workSessions.userId, userId), eq(workSessions.taskId, taskId)),
      )
      .all()
      .map((s) => s.id),
  );
  const workSecs = db
    .select()
    .from(workIntervals)
    .where(eq(workIntervals.userId, userId))
    .all()
    .filter((iv) => sessionIds.has(iv.workSessionId) && iv.endTime)
    .reduce((s, iv) => s + (iv.durationSeconds ?? 0), 0);
  const minutes = entryMins + Math.round(workSecs / 60);
  db.update(tasks)
    .set({ actualMinutes: minutes, updatedAt: nowIso() })
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
    .run();
}

function enrichInterval(
  iv: IntervalRow,
  sessions: Map<string, SessionRow>,
  userId: string,
): WorkIntervalView {
  const session = sessions.get(iv.workSessionId);
  return {
    ...iv,
    taskId: session?.taskId ?? null,
    taskTitle: session ? taskTitle(userId, session.taskId) : null,
    note: session?.note ?? null,
    sessionId: iv.workSessionId,
  };
}

function endOfLocalDayFromKey(key: string): Date {
  const d = parseLocalDateKey(key);
  d.setHours(23, 59, 59, 999);
  return d;
}

export function getWorkLog(
  userId: string,
  fromKey: string,
  toKey: string,
): WorkDayLog[] {
  const start = parseLocalDateKey(fromKey);
  const end = endOfLocalDayFromKey(toKey);
  const sessions = sessionMap(userId);
  const intervals = intervalsOverlappingRange(
    userId,
    start.toISOString(),
    end.toISOString(),
  ).sort((a, b) => a.startTime.localeCompare(b.startTime));

  const keys = enumerateDateKeys(start, parseLocalDateKey(toKey));
  const now = nowIso();
  return keys.map((date) => {
    let total = 0;
    const unique: WorkIntervalView[] = [];
    const seen = new Set<string>();
    for (const iv of intervals) {
      const ivEnd = iv.endTime ?? now;
      const secs = secondsOnLocalDate(iv.startTime, ivEnd, date);
      if (secs <= 0) continue;
      total += secs;
      if (!seen.has(iv.id)) {
        seen.add(iv.id);
        unique.push(enrichInterval(iv, sessions, userId));
      }
    }
    return { date, totalSeconds: total, intervals: unique };
  });
}

export function getTimesheet(
  userId: string,
  view: WorkTimesheetView,
  startKey?: string,
  endKey?: string,
): WorkTimesheet {
  const goal = ensureWorkGoal(userId);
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
    end = endOfLocalDayFromKey(endKey);
  }

  const from = localDateKey(start);
  const to = localDateKey(end);
  const log = getWorkLog(userId, from, to);
  const days: WorkTimesheetDay[] = log.map((day) => ({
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
    days,
    totalSeconds,
  };
}

export function updateWorkGoal(
  userId: string,
  body: UpdateWorkGoalInput,
): GoalRow {
  const existing = ensureWorkGoal(userId);
  const ts = nowIso();
  const updated = {
    ...existing,
    dailyMinutes: body.dailyMinutes ?? existing.dailyMinutes,
    weeklyMinutes: body.weeklyMinutes ?? existing.weeklyMinutes,
    payPeriodDays: body.payPeriodDays ?? existing.payPeriodDays,
    payPeriodAnchor: body.payPeriodAnchor ?? existing.payPeriodAnchor,
    updatedAt: ts,
  };
  db.update(workGoals)
    .set({
      dailyMinutes: updated.dailyMinutes,
      weeklyMinutes: updated.weeklyMinutes,
      payPeriodDays: updated.payPeriodDays,
      payPeriodAnchor: updated.payPeriodAnchor,
      updatedAt: ts,
    })
    .where(eq(workGoals.id, existing.id))
    .run();
  return updated;
}

export async function createManualInterval(
  userId: string,
  body: CreateManualWorkIntervalInput,
): Promise<WorkIntervalView> {
  ensureWorkGoal(userId);
  const start = body.startTime;
  const end = body.endTime;
  if (new Date(end).getTime() <= new Date(start).getTime()) {
    const err = new Error("End must be after start");
    (err as Error & { status: number }).status = 400;
    throw err;
  }
  const ts = nowIso();
  const session = {
    id: id("wses"),
    userId,
    date: localDateKey(new Date(start)),
    taskId: body.taskId ?? null,
    note: body.note ?? null,
    status: "stopped" as const,
    startedAt: start,
    endedAt: end,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(workSessions).values(session).run();
  const row: IntervalRow = {
    id: id("wint"),
    userId,
    workSessionId: session.id,
    startTime: start,
    endTime: end,
    durationSeconds: durationSeconds(start, end),
    calendarEventId: null,
    manuallyEdited: true,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(workIntervals).values(row).run();
  recordEdit(userId, row.id, "created", null, `${start} → ${end}`);
  const eventId = await createCalendarEventForInterval(userId, row, session);
  if (eventId) {
    db.update(workIntervals)
      .set({ calendarEventId: eventId, updatedAt: ts })
      .where(eq(workIntervals.id, row.id))
      .run();
    row.calendarEventId = eventId;
  }
  await recalcTaskActual(userId, session.taskId);
  return enrichInterval(row, new Map([[session.id, session]]), userId);
}

export async function updateWorkInterval(
  userId: string,
  intervalId: string,
  body: UpdateWorkIntervalInput,
): Promise<WorkIntervalView> {
  const existing = db
    .select()
    .from(workIntervals)
    .where(
      and(eq(workIntervals.id, intervalId), eq(workIntervals.userId, userId)),
    )
    .get();
  if (!existing) {
    const err = new Error("Not found");
    (err as Error & { status: number }).status = 404;
    throw err;
  }
  const session = db
    .select()
    .from(workSessions)
    .where(
      and(
        eq(workSessions.id, existing.workSessionId),
        eq(workSessions.userId, userId),
      ),
    )
    .get();
  if (!session) {
    const err = new Error("Not found");
    (err as Error & { status: number }).status = 404;
    throw err;
  }

  const ts = nowIso();
  const startTime = body.startTime ?? existing.startTime;
  const endTime = body.endTime === undefined ? existing.endTime : body.endTime;
  if (endTime && new Date(endTime).getTime() <= new Date(startTime).getTime()) {
    const err = new Error("End must be after start");
    (err as Error & { status: number }).status = 400;
    throw err;
  }
  const duration = endTime
    ? durationSeconds(startTime, endTime)
    : existing.durationSeconds;

  if (body.startTime && body.startTime !== existing.startTime) {
    recordEdit(
      userId,
      intervalId,
      "startTime",
      existing.startTime,
      body.startTime,
    );
  }
  if (body.endTime !== undefined && body.endTime !== existing.endTime) {
    recordEdit(userId, intervalId, "endTime", existing.endTime, body.endTime);
  }

  db.update(workIntervals)
    .set({
      startTime,
      endTime,
      durationSeconds: duration,
      manuallyEdited: true,
      updatedAt: ts,
    })
    .where(eq(workIntervals.id, intervalId))
    .run();

  let nextSession = session;
  if (body.taskId !== undefined || body.note !== undefined) {
    if (body.taskId !== undefined && body.taskId !== session.taskId) {
      recordEdit(userId, intervalId, "taskId", session.taskId, body.taskId);
    }
    if (body.note !== undefined && body.note !== session.note) {
      recordEdit(userId, intervalId, "note", session.note, body.note);
    }
    db.update(workSessions)
      .set({
        taskId: body.taskId === undefined ? session.taskId : body.taskId,
        note: body.note === undefined ? session.note : body.note,
        updatedAt: ts,
      })
      .where(eq(workSessions.id, session.id))
      .run();
    nextSession = {
      ...session,
      taskId: body.taskId === undefined ? session.taskId : body.taskId,
      note: body.note === undefined ? session.note : body.note,
      updatedAt: ts,
    };
    await recalcTaskActual(userId, session.taskId);
    await recalcTaskActual(userId, nextSession.taskId);
  }

  const updated: IntervalRow = {
    ...existing,
    startTime,
    endTime,
    durationSeconds: duration,
    manuallyEdited: true,
    updatedAt: ts,
  };
  await updateCalendarEventForInterval(userId, updated, nextSession);
  await recalcTaskActual(userId, nextSession.taskId);
  return enrichInterval(
    updated,
    new Map([[nextSession.id, nextSession]]),
    userId,
  );
}

export async function deleteWorkInterval(
  userId: string,
  intervalId: string,
): Promise<{ ok: true }> {
  const existing = db
    .select()
    .from(workIntervals)
    .where(
      and(eq(workIntervals.id, intervalId), eq(workIntervals.userId, userId)),
    )
    .get();
  if (!existing) {
    const err = new Error("Not found");
    (err as Error & { status: number }).status = 404;
    throw err;
  }
  const session = db
    .select()
    .from(workSessions)
    .where(eq(workSessions.id, existing.workSessionId))
    .get();
  await softDeleteCalendarEvent(userId, existing.calendarEventId);
  db.delete(workIntervalEdits)
    .where(eq(workIntervalEdits.intervalId, intervalId))
    .run();
  db.delete(workIntervals).where(eq(workIntervals.id, intervalId)).run();
  const leftover = db
    .select()
    .from(workIntervals)
    .where(eq(workIntervals.workSessionId, existing.workSessionId))
    .all();
  if (leftover.length === 0 && session) {
    db.delete(workSessions).where(eq(workSessions.id, session.id)).run();
  }
  await recalcTaskActual(userId, session?.taskId ?? null);
  return { ok: true };
}

export function getIntervalHistory(userId: string, intervalId: string) {
  const existing = db
    .select()
    .from(workIntervals)
    .where(
      and(eq(workIntervals.id, intervalId), eq(workIntervals.userId, userId)),
    )
    .get();
  if (!existing) {
    const err = new Error("Not found");
    (err as Error & { status: number }).status = 404;
    throw err;
  }
  return db
    .select()
    .from(workIntervalEdits)
    .where(
      and(
        eq(workIntervalEdits.intervalId, intervalId),
        eq(workIntervalEdits.userId, userId),
      ),
    )
    .orderBy(desc(workIntervalEdits.createdAt))
    .all();
}

export async function syncWorkIntervalFromCalendarEvent(
  userId: string,
  event: { id: string; startTime: string; endTime: string },
): Promise<void> {
  const interval = db
    .select()
    .from(workIntervals)
    .where(
      and(
        eq(workIntervals.userId, userId),
        eq(workIntervals.calendarEventId, event.id),
      ),
    )
    .get();
  if (!interval) return;
  const ts = nowIso();
  if (event.startTime !== interval.startTime) {
    recordEdit(
      userId,
      interval.id,
      "startTime",
      interval.startTime,
      event.startTime,
    );
  }
  if (event.endTime !== interval.endTime) {
    recordEdit(userId, interval.id, "endTime", interval.endTime, event.endTime);
  }
  db.update(workIntervals)
    .set({
      startTime: event.startTime,
      endTime: event.endTime,
      durationSeconds: durationSeconds(event.startTime, event.endTime),
      manuallyEdited: true,
      updatedAt: ts,
    })
    .where(eq(workIntervals.id, interval.id))
    .run();
  const session = db
    .select()
    .from(workSessions)
    .where(eq(workSessions.id, interval.workSessionId))
    .get();
  await recalcTaskActual(userId, session?.taskId ?? null);
}

export function unlinkWorkIntervalFromCalendarEvent(
  userId: string,
  eventId: string,
) {
  const interval = db
    .select()
    .from(workIntervals)
    .where(
      and(
        eq(workIntervals.userId, userId),
        eq(workIntervals.calendarEventId, eventId),
      ),
    )
    .get();
  if (!interval) return;
  recordEdit(userId, interval.id, "calendarEventId", eventId, null);
  db.update(workIntervals)
    .set({
      calendarEventId: null,
      updatedAt: nowIso(),
    })
    .where(eq(workIntervals.id, interval.id))
    .run();
}

export function shiftDateKey(key: string, days: number): string {
  return localDateKey(addLocalDays(parseLocalDateKey(key), days));
}
