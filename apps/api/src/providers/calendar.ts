import type { CalendarEvent } from "@dms/shared";
import { wallTimeInZoneToUtcIso, hasExplicitUtcOffset } from "../lib/timezone.js";

export type ProviderCalendar = {
  externalId: string;
  name: string;
  color?: string;
  primary?: boolean;
  timeZone?: string | null;
};

export class GoogleCalendarApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "GoogleCalendarApiError";
    this.status = status;
  }
}

export function isGoogleAuthError(err: unknown): boolean {
  return err instanceof GoogleCalendarApiError && err.status === 401;
}

export function isGoogleGoneError(err: unknown): boolean {
  return err instanceof GoogleCalendarApiError && err.status === 410;
}

/** Incremental syncToken rejected (wrong params or stale) — fall back to full list. */
export function isGoogleSyncTokenRejected(err: unknown): boolean {
  if (!(err instanceof GoogleCalendarApiError)) return false;
  return err.status === 400 || err.status === 410;
}

export type GoogleEventListResult = {
  events: ProviderEvent[];
  nextSyncToken: string | null;
};

export type ProviderEvent = {
  externalId: string;
  title: string;
  description?: string | null;
  startTime: string;
  endTime: string;
  allDay?: boolean;
  location?: string | null;
  meetingUrl?: string | null;
  timezone?: string | null;
  status?: string | null;
  updated?: string | null;
  /** Google recurringEventId — instance rows point at the series master. */
  recurrenceParentId?: string | null;
};

/**
 * Calendar provider interface — Google/Microsoft sync against this contract.
 * PlanningBlocks sync to a dedicated "Planning" calendar via the same shape.
 */
export interface CalendarProvider {
  readonly kind: "local" | "google" | "microsoft";
  listCalendars(): Promise<ProviderCalendar[]>;
  listEvents(
    externalCalendarId: string,
    range: { start: string; end: string },
  ): Promise<ProviderEvent[]>;
  createEvent(
    externalCalendarId: string,
    event: {
      title: string;
      description?: string | null;
      startTime: string;
      endTime: string;
      allDay?: boolean;
      location?: string | null;
    },
  ): Promise<{ externalId: string }>;
  updateEvent(
    externalCalendarId: string,
    externalEventId: string,
    patch: Partial<{
      title: string;
      description: string | null;
      startTime: string;
      endTime: string;
      allDay: boolean;
      location: string | null;
      status: string;
    }>,
  ): Promise<void>;
  deleteEvent(
    externalCalendarId: string,
    externalEventId: string,
  ): Promise<void>;
  /** Create a secondary calendar (Google only; Local returns a synthetic id). */
  createCalendar?(name: string, color?: string): Promise<{ externalId: string }>;
}

/** Local/dev provider — events live only in SQLite; no external I/O. */
export class LocalCalendarProvider implements CalendarProvider {
  readonly kind = "local" as const;

  async listCalendars() {
    return [];
  }

  async listEvents() {
    return [];
  }

  async createEvent(
    _externalCalendarId: string,
    _event: Parameters<CalendarProvider["createEvent"]>[1],
  ) {
    return { externalId: `local_${Date.now()}` };
  }

  async updateEvent() {
    /* no-op */
  }

  async deleteEvent() {
    /* no-op */
  }

  async createCalendar(name: string) {
    return { externalId: `local_cal_${name}_${Date.now()}` };
  }
}

type GoogleDateTime = {
  dateTime?: string;
  date?: string;
  timeZone?: string;
};

type GoogleEventResource = {
  id?: string;
  summary?: string;
  description?: string;
  location?: string;
  hangoutLink?: string;
  status?: string;
  updated?: string;
  start?: GoogleDateTime;
  end?: GoogleDateTime;
  recurringEventId?: string;
  conferenceData?: {
    entryPoints?: Array<{ entryPointType?: string; uri?: string }>;
  };
};

export function isCancelledGoogleStatus(status: string | null | undefined) {
  return (status ?? "").trim().toLowerCase() === "cancelled";
}

function parseGoogleTime(slot: GoogleDateTime | undefined): {
  iso: string;
  allDay: boolean;
  timezone: string | null;
} {
  if (!slot) {
    return { iso: new Date().toISOString(), allDay: false, timezone: null };
  }
  if (slot.date && !slot.dateTime) {
    // All-day: keep the calendar date in the ISO prefix; UI matches on YYYY-MM-DD.
    return {
      iso: `${slot.date}T12:00:00.000Z`,
      allDay: true,
      timezone: slot.timeZone ?? null,
    };
  }
  const raw = (slot.dateTime ?? new Date().toISOString()).trim();
  const zone = slot.timeZone ?? null;

  if (hasExplicitUtcOffset(raw)) {
    return {
      iso: new Date(raw).toISOString(),
      allDay: false,
      timezone: zone,
    };
  }

  // Floating local time + timeZone (common from Google). Must NOT use server
  // local TZ — production hosts are often UTC and would shift events by hours.
  if (zone) {
    return {
      iso: wallTimeInZoneToUtcIso(raw, zone),
      allDay: false,
      timezone: zone,
    };
  }

  // Last resort: treat as UTC wall time for stable cross-host behavior.
  const asUtc = /Z$/i.test(raw) ? raw : `${raw}Z`;
  return {
    iso: new Date(asUtc).toISOString(),
    allDay: false,
    timezone: null,
  };
}

function toGoogleBody(event: {
  title?: string;
  description?: string | null;
  startTime?: string;
  endTime?: string;
  allDay?: boolean;
  location?: string | null;
  status?: string;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (event.title !== undefined) body.summary = event.title;
  if (event.description !== undefined) body.description = event.description;
  if (event.location !== undefined) body.location = event.location;
  if (event.status !== undefined) body.status = event.status;
  if (event.startTime !== undefined) {
    body.start = event.allDay
      ? { date: event.startTime.slice(0, 10) }
      : { dateTime: event.startTime };
  }
  if (event.endTime !== undefined) {
    body.end = event.allDay
      ? { date: event.endTime.slice(0, 10) }
      : { dateTime: event.endTime };
  }
  return body;
}

function extractMeetingUrlFromText(
  ...sources: Array<string | null | undefined>
): string | null {
  const re =
    /https?:\/\/(?:meet\.google\.com\/[^\s<>"'\\]+|[\w.-]*zoom\.us\/[^\s<>"'\\]+|teams\.microsoft\.com\/[^\s<>"'\\]+|teams\.live\.com\/[^\s<>"'\\]+)/i;
  for (const raw of sources) {
    if (!raw) continue;
    const match = raw.match(re);
    if (match?.[0]) {
      return match[0].replace(/[),.;]+$/g, "");
    }
  }
  return null;
}

function mapGoogleEvent(ev: GoogleEventResource): ProviderEvent | null {
  if (!ev.id) return null;
  const cancelled = isCancelledGoogleStatus(ev.status);
  const start = ev.start
    ? parseGoogleTime(ev.start)
    : {
        iso: new Date(cancelled ? 0 : Date.now()).toISOString(),
        allDay: false,
        timezone: null,
      };
  const end = ev.end
    ? parseGoogleTime(ev.end)
    : {
        iso: start.iso,
        allDay: start.allDay,
        timezone: start.timezone,
      };
  const fromConference =
    ev.hangoutLink ??
    ev.conferenceData?.entryPoints?.find(
      (e) => e.entryPointType === "video" && e.uri,
    )?.uri ??
    ev.conferenceData?.entryPoints?.find((e) => e.uri)?.uri ??
    null;
  const meetingUrl =
    fromConference ??
    extractMeetingUrlFromText(ev.location, ev.description) ??
    null;
  return {
    externalId: ev.id,
    title: ev.summary ?? "(untitled)",
    description: ev.description ?? null,
    startTime: start.iso,
    endTime: end.iso,
    allDay: start.allDay,
    location: ev.location ?? null,
    meetingUrl,
    timezone: start.timezone ?? end.timezone,
    status: cancelled ? "cancelled" : (ev.status ?? null),
    updated: ev.updated ?? null,
    recurrenceParentId: ev.recurringEventId ?? null,
  };
}

/**
 * Google Calendar provider — REST Calendar API v3 with Bearer token.
 * Token refresh is handled by the sync layer before constructing this provider.
 */
export class GoogleCalendarProvider implements CalendarProvider {
  readonly kind = "google" as const;
  private readonly base = "https://www.googleapis.com/calendar/v3";

  constructor(private accessToken: string) {}

  private async api<T>(
    path: string,
    init?: RequestInit & { query?: Record<string, string | undefined> },
  ): Promise<T> {
    const url = new URL(`${this.base}${path}`);
    if (init?.query) {
      for (const [k, v] of Object.entries(init.query)) {
        if (v !== undefined) url.searchParams.set(k, v);
      }
    }
    const { query: _q, ...rest } = init ?? {};
    const headers = {
      Authorization: `Bearer ${this.accessToken}`,
      "Content-Type": "application/json",
      ...(rest.headers ?? {}),
    };

    const attempt = () => fetch(url, { ...rest, headers });
    let res = await attempt();
    if (res.status === 429 || res.status === 503) {
      const retryAfter = res.headers.get("Retry-After");
      const waitMs =
        retryAfter && /^\d+$/.test(retryAfter)
          ? Math.min(Number(retryAfter) * 1000, 10_000)
          : 1500;
      await new Promise((r) => setTimeout(r, waitMs));
      res = await attempt();
    }

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new GoogleCalendarApiError(
        `Google Calendar API ${res.status} ${path}: ${text.slice(0, 400)}`,
        res.status,
      );
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  async listCalendars(): Promise<ProviderCalendar[]> {
    const out: ProviderCalendar[] = [];
    let pageToken: string | undefined;
    do {
      const data = await this.api<{
        items?: Array<{
          id?: string;
          summary?: string;
          backgroundColor?: string;
          primary?: boolean;
          timeZone?: string;
          hidden?: boolean;
          deleted?: boolean;
          accessRole?: string;
        }>;
        nextPageToken?: string;
      }>("/users/me/calendarList", {
        query: {
          // Include calendars the user hid in Google UI (still subscribed)
          showHidden: "true",
          maxResults: "250",
          pageToken,
        },
      });
      for (const c of data.items ?? []) {
        if (!c.id || c.deleted) continue;
        // freeBusyReader cannot list event details (403) and would abort a naive sync.
        if (c.accessRole === "freeBusyReader") continue;
        out.push({
          externalId: c.id,
          name: c.summary ?? c.id,
          color: c.backgroundColor,
          primary: Boolean(c.primary),
          timeZone: c.timeZone ?? null,
        });
      }
      pageToken = data.nextPageToken;
    } while (pageToken);
    return out;
  }

  async listEvents(
    externalCalendarId: string,
    range: { start: string; end: string },
  ): Promise<ProviderEvent[]> {
    const result = await this.listEventsWindow(externalCalendarId, range);
    return result.events;
  }

  /**
   * Full window sync. `showDeleted` is required so organizer cancellations
   * appear. Do not set `orderBy` — it is incompatible with showDeleted/syncToken.
   */
  async listEventsWindow(
    externalCalendarId: string,
    range: { start: string; end: string },
  ): Promise<GoogleEventListResult> {
    return this.paginateEvents(externalCalendarId, {
      timeMin: range.start,
      timeMax: range.end,
      singleEvents: "true",
      showDeleted: "true",
      conferenceDataVersion: "1",
    });
  }

  /**
   * Incremental sync (Google nextSyncToken). Always includes cancelled/deleted
   * events. Incompatible with timeMin/timeMax/orderBy.
   */
  async listEventsIncremental(
    externalCalendarId: string,
    syncToken: string,
  ): Promise<GoogleEventListResult> {
    return this.paginateEvents(externalCalendarId, {
      syncToken,
      singleEvents: "true",
      showDeleted: "true",
      conferenceDataVersion: "1",
    });
  }

  private async paginateEvents(
    externalCalendarId: string,
    query: Record<string, string | undefined>,
  ): Promise<GoogleEventListResult> {
    const events: ProviderEvent[] = [];
    let pageToken: string | undefined;
    let nextSyncToken: string | null = null;
    do {
      const data = await this.api<{
        items?: GoogleEventResource[];
        nextPageToken?: string;
        nextSyncToken?: string;
      }>(`/calendars/${encodeURIComponent(externalCalendarId)}/events`, {
        query: {
          ...query,
          maxResults: "2500",
          pageToken,
        },
      });
      for (const item of data.items ?? []) {
        const mapped = mapGoogleEvent(item);
        if (mapped) events.push(mapped);
      }
      pageToken = data.nextPageToken;
      if (data.nextSyncToken) nextSyncToken = data.nextSyncToken;
    } while (pageToken);
    return { events, nextSyncToken };
  }

  async watchEvents(
    externalCalendarId: string,
    body: {
      id: string;
      address: string;
      token: string;
      expirationMs?: number;
    },
  ): Promise<{ resourceId: string; expiration: string | null }> {
    const payload: Record<string, unknown> = {
      id: body.id,
      type: "web_hook",
      address: body.address,
      token: body.token,
    };
    if (body.expirationMs) {
      payload.expiration = String(body.expirationMs);
    }
    const created = await this.api<{
      resourceId?: string;
      expiration?: string;
    }>(`/calendars/${encodeURIComponent(externalCalendarId)}/events/watch`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (!created.resourceId) {
      throw new Error("Google events.watch returned no resourceId");
    }
    return {
      resourceId: created.resourceId,
      expiration: created.expiration ?? null,
    };
  }

  async stopChannel(channelId: string, resourceId: string): Promise<void> {
    try {
      await this.api("/channels/stop", {
        method: "POST",
        body: JSON.stringify({ id: channelId, resourceId }),
      });
    } catch (err) {
      if (err instanceof GoogleCalendarApiError && err.status === 404) return;
      throw err;
    }
  }

  async createEvent(
    externalCalendarId: string,
    event: {
      title: string;
      description?: string | null;
      startTime: string;
      endTime: string;
      allDay?: boolean;
      location?: string | null;
    },
  ): Promise<{ externalId: string }> {
    const created = await this.api<GoogleEventResource>(
      `/calendars/${encodeURIComponent(externalCalendarId)}/events`,
      {
        method: "POST",
        body: JSON.stringify(toGoogleBody(event)),
      },
    );
    if (!created.id) throw new Error("Google createEvent returned no id");
    return { externalId: created.id };
  }

  async updateEvent(
    externalCalendarId: string,
    externalEventId: string,
    patch: Partial<{
      title: string;
      description: string | null;
      startTime: string;
      endTime: string;
      allDay: boolean;
      location: string | null;
      status: string;
    }>,
  ): Promise<void> {
    await this.api(
      `/calendars/${encodeURIComponent(externalCalendarId)}/events/${encodeURIComponent(externalEventId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(toGoogleBody(patch)),
      },
    );
  }

  async deleteEvent(
    externalCalendarId: string,
    externalEventId: string,
  ): Promise<void> {
    await this.api(
      `/calendars/${encodeURIComponent(externalCalendarId)}/events/${encodeURIComponent(externalEventId)}`,
      { method: "DELETE" },
    );
  }

  async createCalendar(name: string, color?: string): Promise<{ externalId: string }> {
    const created = await this.api<{ id?: string }>("/calendars", {
      method: "POST",
      body: JSON.stringify({ summary: name }),
    });
    if (!created.id) throw new Error("Google createCalendar returned no id");
    if (color) {
      try {
        await this.api(`/users/me/calendarList/${encodeURIComponent(created.id)}`, {
          method: "PATCH",
          body: JSON.stringify({ backgroundColor: color, foregroundColor: "#ffffff" }),
        });
      } catch {
        // Color patch is best-effort
      }
    }
    return { externalId: created.id };
  }
}

export function getProvider(
  kind: "local" | "google" | "microsoft",
  accessToken?: string | null,
): CalendarProvider {
  switch (kind) {
    case "google":
      if (!accessToken) {
        throw new Error("Google OAuth not configured — missing access token");
      }
      return new GoogleCalendarProvider(accessToken);
    case "microsoft":
      throw new Error("MicrosoftCalendarProvider not implemented yet");
    default:
      return new LocalCalendarProvider();
  }
}

/** Helper type for sync layer. */
export type SyncableEvent = Pick<
  CalendarEvent,
  "title" | "description" | "startTime" | "endTime" | "allDay" | "location"
>;
