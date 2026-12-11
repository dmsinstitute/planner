import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { calendarEvents, planningBlocks } from "../db/schema.js";

export type FreeSlot = { start: string; end: string };

/** Find free slots in [rangeStart, rangeEnd] of at least durationMinutes. */
export function findFreeSlots(
  userId: string,
  rangeStart: Date,
  rangeEnd: Date,
  durationMinutes: number,
  limit = 20,
  occupiedExtra: FreeSlot[] = [],
): FreeSlot[] {
  const startIso = rangeStart.toISOString();
  const endIso = rangeEnd.toISOString();
  const events = db
    .select()
    .from(calendarEvents)
    .where(eq(calendarEvents.userId, userId))
    .all()
    .filter((e) => e.endTime >= startIso && e.startTime <= endIso);
  const blocks = db
    .select()
    .from(planningBlocks)
    .where(eq(planningBlocks.userId, userId))
    .all()
    .filter((b) => b.endTime >= startIso && b.startTime <= endIso);

  const busy = [
    ...events.map((x) => ({
      start: new Date(x.startTime).getTime(),
      end: new Date(x.endTime).getTime(),
    })),
    ...blocks.map((x) => ({
      start: new Date(x.startTime).getTime(),
      end: new Date(x.endTime).getTime(),
    })),
    ...occupiedExtra.map((x) => ({
      start: new Date(x.start).getTime(),
      end: new Date(x.end).getTime(),
    })),
  ].sort((a, b) => a.start - b.start);

  const slots: FreeSlot[] = [];
  let cursor = rangeStart.getTime();
  const endMs = rangeEnd.getTime();
  const need = durationMinutes * 60_000;

  for (const b of busy) {
    if (b.start - cursor >= need) {
      slots.push({
        start: new Date(cursor).toISOString(),
        end: new Date(cursor + need).toISOString(),
      });
      if (slots.length >= limit) return slots;
    }
    cursor = Math.max(cursor, b.end);
  }
  if (slots.length < limit && endMs - cursor >= need) {
    slots.push({
      start: new Date(cursor).toISOString(),
      end: new Date(cursor + need).toISOString(),
    });
  }
  return slots;
}

/** Prefer daytime work hours (default 09:00–18:00 local) when scanning free time. */
export function workdayWindow(
  day: Date,
  startHour = 9,
  endHour = 18,
): { start: Date; end: Date } {
  const start = new Date(day);
  start.setHours(startHour, 0, 0, 0);
  const end = new Date(day);
  end.setHours(endHour, 0, 0, 0);
  return { start, end };
}
