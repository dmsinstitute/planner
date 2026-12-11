import { PLANNING_SNAP_MINUTES } from "@dms/shared";

/** Default hour row height — must match `--hour-h` in app.css */
export const HOUR_H = 56;
export const SNAP_MIN = PLANNING_SNAP_MINUTES;
export const DAY_MINUTES = 24 * 60;
export const GUTTER_W = 56;
export const GUTTER_W_12H = 68;

export type TimeFormat = "12h" | "24h";

export function gutterWidth(format: TimeFormat = "24h") {
  return format === "12h" ? GUTTER_W_12H : GUTTER_W;
}

/** Calendar day/week zoom: taller rows + finer snap when zoomed in. */
export type CalendarZoomLevel = {
  /** Pixels per hour */
  hourH: number;
  /** Drag/resize snap in minutes */
  snapMin: number;
  /** Visual grid tick in minutes */
  tickMin: number;
  /** Toolbar label */
  label: string;
};

export const CALENDAR_ZOOM_LEVELS: readonly CalendarZoomLevel[] = [
  { hourH: 28, snapMin: 60, tickMin: 60, label: "60m" },
  { hourH: 40, snapMin: 30, tickMin: 60, label: "30m" },
  { hourH: 56, snapMin: 15, tickMin: 60, label: "15m" },
  { hourH: 88, snapMin: 5, tickMin: 60, label: "5m" },
] as const;

export const DEFAULT_CALENDAR_ZOOM = 2;

export function clampCalendarZoom(index: number) {
  return Math.min(
    CALENDAR_ZOOM_LEVELS.length - 1,
    Math.max(0, Math.round(index)),
  );
}

export function snapMinutes(mins: number, step = SNAP_MIN) {
  return Math.round(mins / step) * step;
}

export function clampMinutes(mins: number, max = DAY_MINUTES) {
  return Math.min(max, Math.max(0, mins));
}

/** Y offset within a day column → minutes from midnight (snapped). */
export function yToMinutes(
  y: number,
  snap = SNAP_MIN,
  hourH: number = HOUR_H,
) {
  const raw = (y / hourH) * 60;
  const step = Math.max(1, snap);
  return clampMinutes(snapMinutes(raw, step), DAY_MINUTES - step);
}

export function minutesToY(mins: number, hourH: number = HOUR_H) {
  return (mins / 60) * hourH;
}

export function dateToMinutes(d: Date) {
  return d.getHours() * 60 + d.getMinutes();
}

export function setDayMinutes(day: Date, minutes: number) {
  const out = new Date(day);
  out.setHours(0, 0, 0, 0);
  // Allow minutes === DAY_MINUTES (and beyond) so ends can be exactly midnight
  // next day — e.g. 23:00–24:00 — instead of clamping to 23:59.
  out.setMinutes(Math.max(0, Math.round(minutes)));
  return out;
}

export function blockGeometry(
  start: Date,
  end: Date,
  hourH: number = HOUR_H,
) {
  const top = minutesToY(dateToMinutes(start), hourH);
  const height = Math.max(
    20,
    ((end.getTime() - start.getTime()) / 3600000) * hourH,
  );
  return { top, height };
}

export function formatTimeShort(d: Date, format: TimeFormat = "24h") {
  return d.toLocaleTimeString([], {
    hour: format === "12h" ? "numeric" : "2-digit",
    minute: "2-digit",
    hour12: format === "12h",
  });
}

export function formatTickLabel(
  minutes: number,
  format: TimeFormat = "24h",
) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (format === "12h") {
    const period = h < 12 ? "AM" : "PM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    if (m === 0) return `${h12} ${period}`;
    return `${h12}:${String(m).padStart(2, "0")} ${period}`;
  }
  if (m === 0) return `${String(h).padStart(2, "0")}:00`;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Whether a tick should show a time label (hour marks only by default). */
export function shouldShowTickLabel(minutes: number, _tickMin: number) {
  return minutes % 60 === 0;
}

export function sameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** YYYY-MM-DD in local calendar for a Date. */
export function localDayKey(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Whether an event/block start falls on the given local calendar day. */
export function fallsOnLocalDay(
  startTimeIso: string,
  day: Date,
  allDay = false,
) {
  if (allDay) {
    const prefix = startTimeIso.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(prefix) && prefix === localDayKey(day);
  }
  return sameDay(new Date(startTimeIso), day);
}

/**
 * Whether an event covers a local calendar day.
 * All-day Google events use an exclusive end date (YYYY-MM-DD).
 */
export function coversLocalDay(
  startTimeIso: string,
  endTimeIso: string,
  day: Date,
  allDay = false,
) {
  if (!allDay) {
    return sameDay(new Date(startTimeIso), day);
  }
  const key = localDayKey(day);
  const start = startTimeIso.slice(0, 10);
  const end = endTimeIso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) {
    return fallsOnLocalDay(startTimeIso, day, true);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end) || end <= start) {
    return start === key;
  }
  return start <= key && key < end;
}

export function startOfWeek(d: Date) {
  const x = new Date(d);
  x.setDate(x.getDate() - x.getDay());
  x.setHours(0, 0, 0, 0);
  return x;
}

export function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

/** One timed item to pack into non-overlapping columns for a day. */
export type TimedLayoutItem = {
  id: string;
  startMs: number;
  endMs: number;
};

export type TimedColumnSlot = {
  /** 0-based column index within the collision cluster. */
  col: number;
  /** Total columns in the cluster. */
  cols: number;
};

/**
 * Pack overlapping timed items into side-by-side columns (Google Calendar style).
 * Touching at an endpoint (A ends when B starts) does not count as overlap.
 */
export function layoutTimedColumns(
  items: TimedLayoutItem[],
): Map<string, TimedColumnSlot> {
  const out = new Map<string, TimedColumnSlot>();
  if (items.length === 0) return out;

  const sorted = [...items].sort(
    (a, b) =>
      a.startMs - b.startMs ||
      b.endMs - a.endMs ||
      a.id.localeCompare(b.id),
  );

  // Connected clusters: each item overlaps (transitively) with the previous span.
  const clusters: TimedLayoutItem[][] = [];
  let current: TimedLayoutItem[] = [];
  let clusterEnd = -Infinity;

  for (const item of sorted) {
    if (current.length === 0 || item.startMs < clusterEnd) {
      current.push(item);
      clusterEnd = Math.max(clusterEnd, item.endMs);
    } else {
      clusters.push(current);
      current = [item];
      clusterEnd = item.endMs;
    }
  }
  if (current.length > 0) clusters.push(current);

  for (const cluster of clusters) {
    const colEnds: number[] = [];
    const colById = new Map<string, number>();
    const ordered = [...cluster].sort(
      (a, b) =>
        a.startMs - b.startMs ||
        b.endMs - a.endMs ||
        a.id.localeCompare(b.id),
    );

    for (const item of ordered) {
      let col = 0;
      while (col < colEnds.length && colEnds[col]! > item.startMs) col += 1;
      if (col === colEnds.length) colEnds.push(item.endMs);
      else colEnds[col] = item.endMs;
      colById.set(item.id, col);
    }

    const cols = Math.max(1, colEnds.length);
    for (const item of cluster) {
      out.set(item.id, { col: colById.get(item.id) ?? 0, cols });
    }
  }

  return out;
}

/** CSS inset for a packed timed block. Single-column items keep the default gutters. */
export function timedColumnStyle(
  slot: TimedColumnSlot | undefined,
  edgePx = 3,
  gapPx = 2,
): { left: string | number; width?: string; right?: number | "auto" } {
  if (!slot || slot.cols <= 1) {
    return { left: edgePx, right: edgePx };
  }
  const widthPct = 100 / slot.cols;
  const leftPct = slot.col * widthPct;
  return {
    left: `calc(${leftPct}% + ${edgePx}px)`,
    width: `calc(${widthPct}% - ${edgePx * 2}px)`,
    right: "auto",
  };
}

/** Build layout ids shared by Calendar/Planner: `event:…` / `plan:…`. */
export function timedEventLayoutId(id: string) {
  return `event:${id}`;
}

export function timedPlanLayoutId(id: string) {
  return `plan:${id}`;
}
