import { Hono } from "hono";
import { and, asc, eq } from "drizzle-orm";
import {
  CreateEventInputSchema,
  UpdateEventInputSchema,
} from "@dms/shared";
import { db } from "../db/client.js";
import { calendarEvents, calendars } from "../db/schema.js";
import { providerForCalendar } from "../services/google-sync.js";
import {
  syncWorkIntervalFromCalendarEvent,
  unlinkWorkIntervalFromCalendarEvent,
} from "../services/work.js";
import { id, nowIso } from "../util.js";

export const calendarsRoute = new Hono();
export const eventsRoute = new Hono();

function publicCalendar(row: typeof calendars.$inferSelect) {
  const {
    googleChannelId: _channelId,
    googleResourceId: _resourceId,
    googleChannelToken: _channelToken,
    googleChannelExpiration: _channelExp,
    lastFullSyncAt: _lastFull,
    ...rest
  } = row;
  return rest;
}

calendarsRoute.get("/", (c) => {
  const user = c.get("user");
  const rows = db
    .select()
    .from(calendars)
    .where(eq(calendars.userId, user.id))
    .orderBy(asc(calendars.name))
    .all();
  return c.json(rows.map(publicCalendar));
});

calendarsRoute.patch("/:calendarId", async (c) => {
  const user = c.get("user");
  const calendarId = c.req.param("calendarId");
  const body = (await c.req.json()) as {
    isVisible?: boolean;
    name?: string;
    color?: string;
    agentPermission?: "none" | "read" | "write";
  };
  const existing = db
    .select()
    .from(calendars)
    .where(and(eq(calendars.id, calendarId), eq(calendars.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  const updated = {
    ...existing,
    isVisible: body.isVisible ?? existing.isVisible,
    name: body.name ?? existing.name,
    color: body.color ?? existing.color,
    agentPermission: body.agentPermission ?? existing.agentPermission,
    updatedAt: nowIso(),
  };
  db.update(calendars)
    .set({
      isVisible: updated.isVisible,
      name: updated.name,
      color: updated.color,
      agentPermission: updated.agentPermission,
      updatedAt: updated.updatedAt,
    })
    .where(eq(calendars.id, calendarId))
    .run();
  return c.json(publicCalendar(updated));
});

eventsRoute.get("/", (c) => {
  const user = c.get("user");
  const start = c.req.query("start");
  const end = c.req.query("end");
  const calendarId = c.req.query("calendarId");
  const trash = c.req.query("trash") === "1";

  let rows = db
    .select()
    .from(calendarEvents)
    .where(eq(calendarEvents.userId, user.id))
    .all();
  rows = rows.filter((event) =>
    trash ? event.deletedAt != null : event.deletedAt == null,
  );
  if (!trash) {
    rows = rows.filter(
      (event) => (event.status ?? "").trim().toLowerCase() !== "cancelled",
    );
  }

  if (calendarId) {
    rows = rows.filter((e) => e.calendarId === calendarId);
  }
  if (start) {
    rows = rows.filter((e) => e.endTime >= start);
  }
  if (end) {
    rows = rows.filter((e) => e.startTime <= end);
  }

  // Only include events from visible calendars by default.
  // Planning calendars are rendered via PlanningBlocks — never as calendar events.
  const visibleNonPlanning = new Set(
    db
      .select()
      .from(calendars)
      .where(and(eq(calendars.userId, user.id), eq(calendars.isVisible, true)))
      .all()
      .filter((cal) => !cal.isPlanning)
      .map((cal) => cal.id),
  );
  if (!calendarId) {
    if (!trash) {
      rows = rows.filter((e) => visibleNonPlanning.has(e.calendarId));
    }
  } else {
    const cal = db
      .select()
      .from(calendars)
      .where(and(eq(calendars.id, calendarId), eq(calendars.userId, user.id)))
      .get();
    if (cal?.isPlanning) {
      rows = [];
    }
  }

  rows.sort((a, b) => a.startTime.localeCompare(b.startTime));
  return c.json(rows);
});

eventsRoute.post("/", async (c) => {
  const user = c.get("user");
  const body = CreateEventInputSchema.parse(await c.req.json());
  const cal = db
    .select()
    .from(calendars)
    .where(and(eq(calendars.id, body.calendarId), eq(calendars.userId, user.id)))
    .get();
  if (!cal) return c.json({ error: "Calendar not found" }, 404);

  let externalEventId: string | null = null;
  try {
    const provider = await providerForCalendar(cal);
    const created = await provider.createEvent(cal.externalCalendarId ?? cal.id, {
      title: body.title,
      description: body.description ?? null,
      startTime: body.startTime,
      endTime: body.endTime,
      allDay: body.allDay ?? false,
      location: body.location ?? null,
    });
    externalEventId = created.externalId;
  } catch {
    if (cal.provider !== "local") {
      return c.json(
        {
          error: "Provider create failed",
          hint: "Sign in with Google OAuth or use a local calendar",
        },
        502,
      );
    }
  }

  const ts = nowIso();
  const row = {
    id: id("event"),
    userId: user.id,
    calendarId: body.calendarId,
    title: body.title,
    description: body.description ?? null,
    location: body.location ?? null,
    meetingUrl: body.meetingUrl ?? null,
    startTime: body.startTime,
    endTime: body.endTime,
    timezone: body.timezone ?? null,
    allDay: body.allDay ?? false,
    recurrenceRule: null,
    recurrenceParentId: null,
    status: null,
    externalEventId,
    externalUpdatedAt: null,
    syncHash: null,
    deletedAt: null as string | null,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(calendarEvents).values(row).run();
  return c.json(row, 201);
});

eventsRoute.patch("/:eventId", async (c) => {
  const user = c.get("user");
  const eventId = c.req.param("eventId");
  const body = UpdateEventInputSchema.parse(await c.req.json());
  const existing = db
    .select()
    .from(calendarEvents)
    .where(and(eq(calendarEvents.id, eventId), eq(calendarEvents.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  const updated = {
    ...existing,
    calendarId: body.calendarId ?? existing.calendarId,
    title: body.title ?? existing.title,
    description:
      body.description === undefined ? existing.description : body.description,
    startTime: body.startTime ?? existing.startTime,
    endTime: body.endTime ?? existing.endTime,
    allDay: body.allDay ?? existing.allDay,
    location: body.location === undefined ? existing.location : body.location,
    meetingUrl:
      body.meetingUrl === undefined ? existing.meetingUrl : body.meetingUrl,
    timezone: body.timezone === undefined ? existing.timezone : body.timezone,
    updatedAt: nowIso(),
  };

  db.update(calendarEvents)
    .set({
      calendarId: updated.calendarId,
      title: updated.title,
      description: updated.description,
      startTime: updated.startTime,
      endTime: updated.endTime,
      allDay: updated.allDay,
      location: updated.location,
      meetingUrl: updated.meetingUrl,
      timezone: updated.timezone,
      updatedAt: updated.updatedAt,
    })
    .where(eq(calendarEvents.id, eventId))
    .run();

  const cal = db
    .select()
    .from(calendars)
    .where(eq(calendars.id, updated.calendarId))
    .get();
  if (cal?.provider === "google" && existing.externalEventId) {
    try {
      const provider = await providerForCalendar(cal);
      await provider.updateEvent(
        cal.externalCalendarId ?? cal.id,
        existing.externalEventId,
        {
          title: updated.title,
          description: updated.description,
          startTime: updated.startTime,
          endTime: updated.endTime,
          allDay: updated.allDay,
          location: updated.location,
        },
      );
    } catch (err) {
      console.error("Google event update failed", err);
    }
  }

  await syncWorkIntervalFromCalendarEvent(user.id, {
    id: updated.id,
    startTime: updated.startTime,
    endTime: updated.endTime,
  });

  return c.json(updated);
});

eventsRoute.delete("/:eventId", async (c) => {
  const user = c.get("user");
  const eventId = c.req.param("eventId");
  const existing = db
    .select()
    .from(calendarEvents)
    .where(and(eq(calendarEvents.id, eventId), eq(calendarEvents.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  const ts = nowIso();
  db.update(calendarEvents)
    .set({ deletedAt: ts, updatedAt: ts })
    .where(eq(calendarEvents.id, eventId))
    .run();
  unlinkWorkIntervalFromCalendarEvent(user.id, eventId);
  return c.json({ ok: true });
});

eventsRoute.post("/:eventId/restore", (c) => {
  const user = c.get("user");
  const eventId = c.req.param("eventId");
  const existing = db
    .select()
    .from(calendarEvents)
    .where(and(eq(calendarEvents.id, eventId), eq(calendarEvents.userId, user.id)))
    .get();
  if (!existing?.deletedAt) return c.json({ error: "Not found" }, 404);
  const ts = nowIso();
  db.update(calendarEvents)
    .set({ deletedAt: null, updatedAt: ts })
    .where(eq(calendarEvents.id, eventId))
    .run();
  return c.json({ ...existing, deletedAt: null, updatedAt: ts });
});

eventsRoute.delete("/:eventId/purge", async (c) => {
  const user = c.get("user");
  const eventId = c.req.param("eventId");
  const existing = db
    .select()
    .from(calendarEvents)
    .where(and(eq(calendarEvents.id, eventId), eq(calendarEvents.userId, user.id)))
    .get();
  if (!existing?.deletedAt) return c.json({ error: "Not found" }, 404);
  const cal = db
    .select()
    .from(calendars)
    .where(eq(calendars.id, existing.calendarId))
    .get();
  if (cal?.provider === "google" && existing.externalEventId) {
    try {
      const provider = await providerForCalendar(cal);
      await provider.deleteEvent(
        cal.externalCalendarId ?? cal.id,
        existing.externalEventId,
      );
    } catch (err) {
      console.error("Google event purge failed", err);
    }
  }
  db.delete(calendarEvents).where(eq(calendarEvents.id, eventId)).run();
  return c.json({ ok: true });
});
