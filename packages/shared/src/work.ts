import { z } from "zod";

/** Default daily work target: 4 hours. */
export const DEFAULT_WORK_DAILY_MINUTES = 4 * 60;
/** Default weekly work target: 20 hours. */
export const DEFAULT_WORK_WEEKLY_MINUTES = 20 * 60;
export const DEFAULT_PAY_PERIOD_DAYS = 14;
export const WORK_CALENDAR_NAME = "Work";
export const WORK_CALENDAR_COLOR = "#3D5A80";

export const WorkSessionStatusSchema = z.enum(["active", "paused", "stopped"]);
export type WorkSessionStatus = z.infer<typeof WorkSessionStatusSchema>;

export const WorkTimesheetViewSchema = z.enum([
  "day",
  "week",
  "pay_period",
  "custom",
]);
export type WorkTimesheetView = z.infer<typeof WorkTimesheetViewSchema>;

export const WorkGoalSchema = z.object({
  id: z.string(),
  userId: z.string(),
  dailyMinutes: z.number().int().nonnegative(),
  weeklyMinutes: z.number().int().nonnegative(),
  payPeriodDays: z.number().int().min(1).max(31),
  payPeriodAnchor: z.string(),
  calendarId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WorkGoal = z.infer<typeof WorkGoalSchema>;

export const UpdateWorkGoalInputSchema = z.object({
  dailyMinutes: z.number().int().min(0).max(24 * 60).optional(),
  weeklyMinutes: z.number().int().min(0).max(7 * 24 * 60).optional(),
  payPeriodDays: z.number().int().min(1).max(31).optional(),
  payPeriodAnchor: z.string().optional(),
});
export type UpdateWorkGoalInput = z.infer<typeof UpdateWorkGoalInputSchema>;

export const WorkSessionSchema = z.object({
  id: z.string(),
  userId: z.string(),
  date: z.string(),
  taskId: z.string().nullable(),
  note: z.string().nullable(),
  status: WorkSessionStatusSchema,
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WorkSession = z.infer<typeof WorkSessionSchema>;

export const WorkIntervalSchema = z.object({
  id: z.string(),
  userId: z.string(),
  workSessionId: z.string(),
  startTime: z.string(),
  endTime: z.string().nullable(),
  durationSeconds: z.number().int().nonnegative(),
  calendarEventId: z.string().nullable(),
  manuallyEdited: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WorkInterval = z.infer<typeof WorkIntervalSchema>;

export const WorkIntervalEditSchema = z.object({
  id: z.string(),
  userId: z.string(),
  intervalId: z.string(),
  field: z.string(),
  oldValue: z.string().nullable(),
  newValue: z.string().nullable(),
  createdAt: z.string(),
});
export type WorkIntervalEdit = z.infer<typeof WorkIntervalEditSchema>;

export const UpdateWorkIntervalInputSchema = z.object({
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  taskId: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
});
export type UpdateWorkIntervalInput = z.infer<
  typeof UpdateWorkIntervalInputSchema
>;

export const CreateManualWorkIntervalInputSchema = z.object({
  startTime: z.string(),
  endTime: z.string(),
  taskId: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
});
export type CreateManualWorkIntervalInput = z.infer<
  typeof CreateManualWorkIntervalInputSchema
>;

export type WorkIntervalView = WorkInterval & {
  taskId: string | null;
  taskTitle: string | null;
  note: string | null;
  sessionId: string;
};

export type WorkDayLog = {
  date: string;
  totalSeconds: number;
  intervals: WorkIntervalView[];
};

export type WorkTimesheetInterval = {
  id: string;
  startTime: string;
  endTime: string;
  durationSeconds: number;
  taskTitle: string | null;
};

export type WorkTimesheetDay = {
  date: string;
  intervals: WorkTimesheetInterval[];
  totalSeconds: number;
};

export type WorkTimesheet = {
  view: WorkTimesheetView;
  start: string;
  end: string;
  label: string;
  days: WorkTimesheetDay[];
  totalSeconds: number;
};

export type WorkDashboard = {
  todaySeconds: number;
  weekSeconds: number;
  dailyGoalMinutes: number;
  weeklyGoalMinutes: number;
  todayMet: boolean;
  remainingTodaySeconds: number;
  remainingWeekSeconds: number;
};

export type WorkTimerStatus = "idle" | "running" | "paused";

export type WorkStatus = {
  status: WorkTimerStatus;
  goal: WorkGoal;
  session: WorkSession | null;
  runningInterval: WorkInterval | null;
  closedSessionSeconds: number;
  taskId: string | null;
  taskTitle: string | null;
  note: string | null;
  serverNow: string;
  dashboard: WorkDashboard;
};

export function localDateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseLocalDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1, 0, 0, 0, 0);
}

export function addLocalDays(d: Date, n: number): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  x.setHours(0, 0, 0, 0);
  return x;
}

/** Monday 00:00 local of the week containing `d`. */
export function startOfWeekMonday(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  const day = x.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  x.setDate(x.getDate() + diff);
  return x;
}

export function endOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

export function daysBetweenLocal(a: Date, b: Date): number {
  const a0 = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const b0 = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((b0 - a0) / 86_400_000);
}

export function payPeriodRange(
  date: Date,
  anchorYmd: string,
  days: number,
): { start: Date; end: Date } {
  const length = Math.max(1, days);
  const anchor = parseLocalDateKey(anchorYmd);
  const offset = daysBetweenLocal(anchor, date);
  const periodIndex = Math.floor(offset / length);
  const start = addLocalDays(anchor, periodIndex * length);
  const end = endOfLocalDay(addLocalDays(start, length - 1));
  return { start, end };
}

export function weekRangeContaining(date: Date): { start: Date; end: Date } {
  const start = startOfWeekMonday(date);
  const end = endOfLocalDay(addLocalDays(start, 6));
  return { start, end };
}

export function dayRange(date: Date): { start: Date; end: Date } {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return { start, end: endOfLocalDay(start) };
}

/** Inclusive local-date keys from start..end. */
export function enumerateDateKeys(start: Date, end: Date): string[] {
  const keys: string[] = [];
  let cur = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const last = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  while (cur.getTime() <= last.getTime()) {
    keys.push(localDateKey(cur));
    cur = addLocalDays(cur, 1);
  }
  return keys;
}

export function durationSeconds(startIso: string, endIso: string): number {
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  return Math.max(0, Math.round(ms / 1000));
}

/** Seconds of [start, end) that fall on a local calendar date. */
export function secondsOnLocalDate(
  startIso: string,
  endIso: string,
  dateKey: string,
): number {
  const dayStart = parseLocalDateKey(dateKey).getTime();
  const dayEnd = dayStart + 86_400_000;
  const a = new Date(startIso).getTime();
  const b = new Date(endIso).getTime();
  if (Number.isNaN(a) || Number.isNaN(b) || b <= a) return 0;
  const lo = Math.max(a, dayStart);
  const hi = Math.min(b, dayEnd);
  return Math.max(0, Math.round((hi - lo) / 1000));
}

export function formatHms(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

/** `4:00` / `18:34` (hours:minutes, rounded). */
export function formatHoursColon(totalSeconds: number): string {
  const mins = Math.round(Math.max(0, totalSeconds) / 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}:${String(m).padStart(2, "0")}`;
}

/** `1h 38m` / `4h 00m` / `45s`. */
export function formatDurationWords(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h === 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

export function secondsToDecimalHours(
  seconds: number,
  digits = 2,
): string {
  return (Math.max(0, seconds) / 3600).toFixed(digits);
}

export function formatClockTime(iso: string, hour12: boolean): string {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    hour12,
  });
}

/** 24h `HH:mm` for CSV / payroll. */
export function formatHm24(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function formatMd(dateKey: string): string {
  const d = parseLocalDateKey(dateKey);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function formatWeekdayMd(dateKey: string): string {
  const d = parseLocalDateKey(dateKey);
  const weekday = d.toLocaleDateString(undefined, { weekday: "long" });
  return `${weekday} ${formatMd(dateKey)}`;
}

export function formatRangeLabel(startKey: string, endKey: string): string {
  const a = parseLocalDateKey(startKey);
  const b = parseLocalDateKey(endKey);
  const sameYear = a.getFullYear() === b.getFullYear();
  const left = a.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
  });
  const right = b.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  return `${left}–${right}`;
}

export function workEventTitle(taskTitle: string | null | undefined): string {
  const name = taskTitle?.trim();
  return name ? `Work — ${name}` : "Work";
}

function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function formatCopyTimesheet(
  days: WorkTimesheetDay[],
  hour12 = true,
): string {
  const lines: string[] = [];
  for (const day of days) {
    if (day.intervals.length === 0 && day.totalSeconds === 0) continue;
    lines.push(formatWeekdayMd(day.date));
    for (const iv of day.intervals) {
      lines.push(
        `${formatClockTime(iv.startTime, hour12)}–${formatClockTime(iv.endTime, hour12)}`,
      );
    }
    lines.push(`Total: ${formatHoursColon(day.totalSeconds)}`);
    lines.push("");
  }
  const weekTotal = days.reduce((s, d) => s + d.totalSeconds, 0);
  lines.push(`Weekly total: ${formatHoursColon(weekTotal)}`);
  return lines.join("\n").trim() + "\n";
}

export function formatCopyDailyTotals(days: WorkTimesheetDay[]): string {
  const lines: string[] = [];
  for (const day of days) {
    if (day.intervals.length === 0 && day.totalSeconds === 0) continue;
    lines.push(`${formatMd(day.date)} — ${secondsToDecimalHours(day.totalSeconds)}`);
  }
  const total = days.reduce((s, d) => s + d.totalSeconds, 0);
  lines.push("");
  lines.push(`Total — ${secondsToDecimalHours(total)} hours`);
  return lines.join("\n") + "\n";
}

export function formatTimesheetCsv(days: WorkTimesheetDay[]): string {
  const rows = ["date,start,end,duration,task"];
  for (const day of days) {
    for (const iv of day.intervals) {
      rows.push(
        [
          day.date,
          formatHm24(iv.startTime),
          formatHm24(iv.endTime),
          secondsToDecimalHours(iv.durationSeconds),
          csvEscape(iv.taskTitle ?? ""),
        ].join(","),
      );
    }
  }
  return rows.join("\n") + "\n";
}

export function remainingSeconds(actual: number, goalMinutes: number): number {
  return Math.max(0, goalMinutes * 60 - actual);
}

export function mondayAnchorFor(date = new Date()): string {
  return localDateKey(startOfWeekMonday(date));
}
