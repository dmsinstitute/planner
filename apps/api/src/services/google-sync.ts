import { and, eq } from "drizzle-orm";
import { db } from "../db/client.js";
import {
  calendarEvents,
  calendars,
  externalAccounts,
  planningBlocks,
  tasks,
} from "../db/schema.js";
import { hasGoogleCalendarScope } from "../lib/env.js";
import {
  GoogleCalendarProvider,
  getProvider,
  isCancelledGoogleStatus,
  isGoogleAuthError,
  isGoogleSyncTokenRejected,
  type ProviderEvent,
} from "../providers/calendar.js";
import { id, nowIso } from "../util.js";
import { ensureGoogleCalendarWatch } from "../lib/google-watch.js";

const PLANNING_COLOR = "#3b9fff";

/** Look back 14 days / ahead 180 days so far-out meeting invites still land. */
export const GOOGLE_SYNC_LOOKBACK_MS = 14 * 86_400_000;
export const GOOGLE_SYNC_LOOKAHEAD_MS = 180 * 86_400_000;

export function defaultGoogleSyncWindow(now = Date.now()): {
  start: string;
  end: string;
} {
  return {
    start: new Date(now - GOOGLE_SYNC_LOOKBACK_MS).toISOString(),
    end: new Date(now + GOOGLE_SYNC_LOOKAHEAD_MS).toISOString(),
  };
}

export type SyncAllResult = {
  calendars: number;
  eventsSynced: number;
  eventsRemoved: number;
  planningBlocksUpdated: number;
  planningEventsPurged: number;
  planningExternalId: string | null;
  calendarErrors: string[];
};

/** Re-do a windowed full sync at least this often so missed deletes cannot stick. */
const FULL_RECONCILE_MS = 6 * 60 * 60 * 1000;

function isUsableGoogleSyncToken(token: string | null | undefined): token is string {
  return Boolean(token) && !token!.startsWith("range:");
}

const inflightByUser = new Map<string, Promise<SyncAllResult>>();

type TokenAccount = {
  id: string;
  userId: string;
  accessToken: string | null;
  refreshToken: string | null;
  tokenExpiresAt: string | null;
  authError?: string | null;
};

export const GOOGLE_CALENDAR_REAUTH_MESSAGE =
  "Google Calendar access expired. Reconnect Google Calendar in Settings.";

function isInvalidGrantResponse(text: string): boolean {
  return /invalid_grant/i.test(text);
}

function setGoogleAuthError(accountId: string, error: string) {
  db.update(externalAccounts)
    .set({ authError: error, updatedAt: nowIso() })
    .where(eq(externalAccounts.id, accountId))
    .run();
}

/** Refresh Google access token if expired / near expiry; persist on ExternalAccount. */
export async function ensureFreshGoogleToken(
  account: TokenAccount,
  opts?: { forceRefresh?: boolean },
): Promise<string> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET not set");
  }

  const expiresAt = account.tokenExpiresAt
    ? new Date(account.tokenExpiresAt).getTime()
    : 0;
  const stillValid =
    !opts?.forceRefresh &&
    account.accessToken &&
    expiresAt > Date.now() + 5 * 60_000;

  if (stillValid && account.accessToken) {
    return account.accessToken;
  }

  if (!account.refreshToken) {
    if (account.accessToken) return account.accessToken;
    throw new Error("No Google refresh token — re-authorize via /auth/google");
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: account.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    if (isInvalidGrantResponse(text)) {
      setGoogleAuthError(account.id, "invalid_grant");
      throw new Error(GOOGLE_CALENDAR_REAUTH_MESSAGE);
    }
    throw new Error(`Google token refresh failed: ${text.slice(0, 300)}`);
  }
  const data = (await res.json()) as {
    access_token: string;
    expires_in?: number;
    refresh_token?: string;
  };
  const ts = nowIso();
  const tokenExpiresAt = data.expires_in
    ? new Date(Date.now() + data.expires_in * 1000).toISOString()
    : null;
  db.update(externalAccounts)
    .set({
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? account.refreshToken,
      tokenExpiresAt,
      authError: null,
      updatedAt: ts,
    })
    .where(eq(externalAccounts.id, account.id))
    .run();
  return data.access_token;
}

export async function getGoogleAccountForUser(userId: string) {
  return db
    .select()
    .from(externalAccounts)
    .where(
      and(
        eq(externalAccounts.userId, userId),
        eq(externalAccounts.provider, "google"),
      ),
    )
    .get();
}

export async function getGoogleProviderForUser(
  userId: string,
  opts?: { forceRefresh?: boolean },
): Promise<GoogleCalendarProvider | null> {
  const account = await getGoogleAccountForUser(userId);
  if (!account?.accessToken && !account?.refreshToken) return null;
  if (!opts?.forceRefresh && account.authError === "invalid_grant") {
    throw new Error(GOOGLE_CALENDAR_REAUTH_MESSAGE);
  }
  const token = await ensureFreshGoogleToken(account, opts);
  return new GoogleCalendarProvider(token);
}

async function withGoogleProviderRetry<T>(
  userId: string,
  fn: (provider: GoogleCalendarProvider) => Promise<T>,
): Promise<T> {
  let provider = await getGoogleProviderForUser(userId);
  if (!provider) throw new Error("No Google token for user");
  try {
    return await fn(provider);
  } catch (err) {
    if (!isGoogleAuthError(err)) throw err;
    provider = await getGoogleProviderForUser(userId, { forceRefresh: true });
    if (!provider) throw err;
    return await fn(provider);
  }
}

export function listUsersWithGoogleCalendar(): string[] {
  const accounts = db
    .select({
      userId: externalAccounts.userId,
      scopes: externalAccounts.scopes,
      refreshToken: externalAccounts.refreshToken,
      authError: externalAccounts.authError,
    })
    .from(externalAccounts)
    .where(eq(externalAccounts.provider, "google"))
    .all();

  const ids: string[] = [];
  for (const account of accounts) {
    if (account.authError === "invalid_grant") continue;
    const calendarLinked =
      hasGoogleCalendarScope(account.scopes) ||
      (account.scopes == null && Boolean(account.refreshToken));
    if (calendarLinked) ids.push(account.userId);
  }
  return ids;
}

/** Pull Google calendar list into local calendars table; ensure Planning exists. */
export async function syncCalendarsForUser(userId: string): Promise<{
  calendars: number;
  planningExternalId: string | null;
}> {
  const account = await getGoogleAccountForUser(userId);
  if (!account) throw new Error("No Google account linked");

  const remote = await withGoogleProviderRetry(userId, (p) => p.listCalendars());
  const ts = nowIso();

  let planningExternalId: string | null = null;
  const existing = db
    .select()
    .from(calendars)
    .where(eq(calendars.userId, userId))
    .all();

  for (const cal of remote) {
    const isPlanningName = cal.name.trim().toLowerCase() === "planning";
    if (isPlanningName) planningExternalId = cal.externalId;

    const match = existing.find(
      (e) =>
        e.externalCalendarId === cal.externalId ||
        (e.provider === "google" &&
          e.name.toLowerCase() === cal.name.toLowerCase() &&
          e.externalAccountId === account.id),
    );

    if (match) {
      db.update(calendars)
        .set({
          name: cal.name,
          color: cal.color ?? match.color,
          externalCalendarId: cal.externalId,
          externalAccountId: account.id,
          provider: "google",
          isPrimary: cal.primary ?? match.isPrimary,
          isPlanning: isPlanningName || match.isPlanning,
          agentPermission:
            isPlanningName || match.isPlanning
              ? "write"
              : match.agentPermission,
          updatedAt: ts,
        })
        .where(eq(calendars.id, match.id))
        .run();
    } else {
      db.insert(calendars)
        .values({
          id: id("cal"),
          userId,
          externalAccountId: account.id,
          provider: "google",
          name: cal.name,
          color: cal.color ?? (isPlanningName ? PLANNING_COLOR : "#2F6F5E"),
          externalCalendarId: cal.externalId,
          isPrimary: Boolean(cal.primary),
          isPlanning: isPlanningName,
          isVisible: true,
          humanPermission: "write",
          agentPermission: isPlanningName ? "write" : "none",
          syncToken: null,
          createdAt: ts,
          updatedAt: ts,
        })
        .run();
    }
  }

  // Ensure a Planning calendar exists (create on Google if missing)
  let planning = db
    .select()
    .from(calendars)
    .where(and(eq(calendars.userId, userId), eq(calendars.isPlanning, true)))
    .get();

  if (!planningExternalId && !planning?.externalCalendarId) {
    const created = await withGoogleProviderRetry(userId, (p) =>
      p.createCalendar("Planning", PLANNING_COLOR),
    );
    planningExternalId = created.externalId;
    if (planning) {
      db.update(calendars)
        .set({
          provider: "google",
          externalAccountId: account.id,
          externalCalendarId: created.externalId,
          name: "Planning",
          color: PLANNING_COLOR,
          agentPermission: "write",
          updatedAt: ts,
        })
        .where(eq(calendars.id, planning.id))
        .run();
    } else {
      db.insert(calendars)
        .values({
          id: id("cal"),
          userId,
          externalAccountId: account.id,
          provider: "google",
          name: "Planning",
          color: PLANNING_COLOR,
          externalCalendarId: created.externalId,
          isPrimary: false,
          isPlanning: true,
          isVisible: true,
          humanPermission: "write",
          agentPermission: "write",
          syncToken: null,
          createdAt: ts,
          updatedAt: ts,
        })
        .run();
    }
  } else if (planning && planningExternalId && !planning.externalCalendarId) {
    db.update(calendars)
      .set({
        provider: "google",
        externalAccountId: account.id,
        externalCalendarId: planningExternalId,
        agentPermission: "write",
        updatedAt: ts,
      })
      .where(eq(calendars.id, planning.id))
      .run();
  } else if (!planning && planningExternalId) {
    const row = db
      .select()
      .from(calendars)
      .where(
        and(
          eq(calendars.userId, userId),
          eq(calendars.externalCalendarId, planningExternalId),
        ),
      )
      .get();
    if (row) {
      db.update(calendars)
        .set({
          isPlanning: true,
          agentPermission: "write",
          updatedAt: ts,
        })
        .where(eq(calendars.id, row.id))
        .run();
    }
  }

  // Always force agent write on Planning
  db.update(calendars)
    .set({ agentPermission: "write", updatedAt: nowIso() })
    .where(and(eq(calendars.userId, userId), eq(calendars.isPlanning, true)))
    .run();

  const count = db
    .select()
    .from(calendars)
    .where(eq(calendars.userId, userId))
    .all().length;

  planning = db
    .select()
    .from(calendars)
    .where(and(eq(calendars.userId, userId), eq(calendars.isPlanning, true)))
    .get();

  return {
    calendars: count,
    planningExternalId: planning?.externalCalendarId ?? planningExternalId,
  };
}

function eventOverlapsRange(
  row: { startTime: string; endTime: string },
  range: { start: string; end: string },
): boolean {
  const start = Date.parse(row.startTime);
  const end = Date.parse(row.endTime);
  const rangeStart = Date.parse(range.start);
  const rangeEnd = Date.parse(range.end);
  if (
    ![start, end, rangeStart, rangeEnd].every((n) => Number.isFinite(n))
  ) {
    return true;
  }
  return end >= rangeStart && start <= rangeEnd;
}

function isLocalMirrorOfGoogleId(
  localExternalId: string,
  googleId: string,
): boolean {
  return (
    localExternalId === googleId || localExternalId.startsWith(`${googleId}_`)
  );
}

function deleteMirroredGoogleEvent(
  userId: string,
  calendarId: string,
  googleId: string,
  recurrenceParentId?: string | null,
): number {
  const local = db
    .select()
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.userId, userId),
        eq(calendarEvents.calendarId, calendarId),
      ),
    )
    .all();

  let removed = 0;
  for (const row of local) {
    const ext = row.externalEventId;
    if (!ext) continue;
    const matchesId = isLocalMirrorOfGoogleId(ext, googleId);
    const matchesParent =
      Boolean(recurrenceParentId) &&
      (ext === recurrenceParentId ||
        ext.startsWith(`${recurrenceParentId}_`) ||
        row.recurrenceParentId === recurrenceParentId);
    const matchesOwnParent = row.recurrenceParentId === googleId;
    if (!matchesId && !matchesParent && !matchesOwnParent) continue;
    db.delete(calendarEvents).where(eq(calendarEvents.id, row.id)).run();
    removed += 1;
  }
  return removed;
}
function upsertLocalEvent(
  userId: string,
  calendarId: string,
  ev: ProviderEvent,
) {
  const ts = nowIso();
  const existing = db
    .select()
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.userId, userId),
        eq(calendarEvents.calendarId, calendarId),
        eq(calendarEvents.externalEventId, ev.externalId),
      ),
    )
    .get();

  if (isCancelledGoogleStatus(ev.status)) {
    deleteMirroredGoogleEvent(
      userId,
      calendarId,
      ev.externalId,
      ev.recurrenceParentId,
    );
    return existing?.id;
  }

  if (existing) {
    db.update(calendarEvents)
      .set({
        title: ev.title,
        description: ev.description ?? null,
        location: ev.location ?? null,
        meetingUrl: ev.meetingUrl ?? null,
        startTime: ev.startTime,
        endTime: ev.endTime,
        timezone: ev.timezone ?? null,
        allDay: ev.allDay ?? false,
        status: ev.status ?? null,
        recurrenceParentId: ev.recurrenceParentId ?? existing.recurrenceParentId,
        externalUpdatedAt: ev.updated ?? null,
        updatedAt: ts,
      })
      .where(eq(calendarEvents.id, existing.id))
      .run();
    return existing.id;
  }

  const newId = id("event");
  db.insert(calendarEvents)
    .values({
      id: newId,
      userId,
      calendarId,
      title: ev.title,
      description: ev.description ?? null,
      location: ev.location ?? null,
      meetingUrl: ev.meetingUrl ?? null,
      startTime: ev.startTime,
      endTime: ev.endTime,
      timezone: ev.timezone ?? null,
      allDay: ev.allDay ?? false,
      recurrenceRule: null,
      recurrenceParentId: ev.recurrenceParentId ?? null,
      status: ev.status ?? null,
      externalEventId: ev.externalId,
      externalUpdatedAt: ev.updated ?? null,
      syncHash: null,
      createdAt: ts,
      updatedAt: ts,
    })
    .run();
  return newId;
}

/** Drop mirrored Google events that vanished or were cancelled on the provider. */
function dropLocalEventsGoneFromGoogle(
  userId: string,
  calendarId: string,
  range: { start: string; end: string },
  liveRemoteIds: Set<string>,
  cancelledRemoteIds: Set<string>,
): number {
  const local = db
    .select()
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.userId, userId),
        eq(calendarEvents.calendarId, calendarId),
      ),
    )
    .all();

  let removed = 0;
  for (const row of local) {
    const ext = row.externalEventId;
    if (!ext) continue;
    if (row.deletedAt) continue;

    const cancelled =
      cancelledRemoteIds.has(ext) ||
      (row.recurrenceParentId != null &&
        cancelledRemoteIds.has(row.recurrenceParentId)) ||
      [...cancelledRemoteIds].some((googleId) =>
        isLocalMirrorOfGoogleId(ext, googleId),
      );

    if (cancelled) {
      db.delete(calendarEvents).where(eq(calendarEvents.id, row.id)).run();
      removed += 1;
      continue;
    }

    if (!eventOverlapsRange(row, range)) continue;
    if (liveRemoteIds.has(ext)) continue;
    db.delete(calendarEvents).where(eq(calendarEvents.id, row.id)).run();
    removed += 1;
  }
  return removed;
}

function applyRemoteEventBatch(
  userId: string,
  calendarId: string,
  events: ProviderEvent[],
): { liveIds: Set<string>; cancelledIds: Set<string> } {
  const liveIds = new Set<string>();
  const cancelledIds = new Set<string>();
  for (const ev of events) {
    if (isCancelledGoogleStatus(ev.status)) {
      cancelledIds.add(ev.externalId);
      if (ev.recurrenceParentId) cancelledIds.add(ev.recurrenceParentId);
    } else {
      liveIds.add(ev.externalId);
    }
    upsertLocalEvent(userId, calendarId, ev);
  }
  return { liveIds, cancelledIds };
}

/** Pull events for one calendar into local calendar_events. */
export async function syncEventsForCalendar(
  calendarId: string,
  range: { start: string; end: string },
): Promise<{ synced: number; removed: number; mode: "incremental" | "full" }> {
  const cal = db
    .select()
    .from(calendars)
    .where(eq(calendars.id, calendarId))
    .get();
  if (!cal) throw new Error("Calendar not found");
  if (cal.provider !== "google" || !cal.externalCalendarId) {
    return { synced: 0, removed: 0, mode: "full" };
  }

  const lastFullMs = cal.lastFullSyncAt ? Date.parse(cal.lastFullSyncAt) : 0;
  const staleFull =
    !Number.isFinite(lastFullMs) || Date.now() - lastFullMs >= FULL_RECONCILE_MS;
  let mode: "incremental" | "full" =
    isUsableGoogleSyncToken(cal.syncToken) && !staleFull
      ? "incremental"
      : "full";

  const events = await withGoogleProviderRetry(cal.userId, async (provider) => {
    if (mode === "incremental" && isUsableGoogleSyncToken(cal.syncToken)) {
      try {
        return await provider.listEventsIncremental(
          cal.externalCalendarId!,
          cal.syncToken!,
        );
      } catch (err) {
        if (!isGoogleSyncTokenRejected(err)) throw err;
        mode = "full";
      }
    }
    return provider.listEventsWindow(cal.externalCalendarId!, range);
  });

  const { liveIds, cancelledIds } = applyRemoteEventBatch(
    cal.userId,
    cal.id,
    events.events,
  );

  let removed = 0;
  if (mode === "full") {
    removed = dropLocalEventsGoneFromGoogle(
      cal.userId,
      cal.id,
      range,
      liveIds,
      cancelledIds,
    );
  }

  const ts = nowIso();
  db.update(calendars)
    .set({
      syncToken: events.nextSyncToken ?? (mode === "full" ? null : cal.syncToken),
      lastFullSyncAt: mode === "full" ? ts : cal.lastFullSyncAt,
      updatedAt: ts,
    })
    .where(eq(calendars.id, calendarId))
    .run();

  try {
    const provider = await getGoogleProviderForUser(cal.userId);
    if (provider) {
      const fresh = db
        .select()
        .from(calendars)
        .where(eq(calendars.id, calendarId))
        .get();
      if (fresh) await ensureGoogleCalendarWatch(provider, fresh);
    }
  } catch (err) {
    console.warn("calendar watch skipped", calendarId, err);
  }

  return { synced: events.events.length, removed, mode };
}

async function googleProviderForCalendar(cal: {
  userId: string;
  provider: string;
  externalAccountId: string | null;
}) {
  if (cal.provider !== "google") return null;
  return getGoogleProviderForUser(cal.userId);
}

/** Push a PlanningBlock create/update to Google; store externalEventId. */
export async function pushPlanningBlockToGoogle(blockId: string): Promise<{
  externalEventId: string | null;
  pushed: boolean;
}> {
  const block = db
    .select()
    .from(planningBlocks)
    .where(eq(planningBlocks.id, blockId))
    .get();
  if (!block) return { externalEventId: null, pushed: false };

  const cal = db
    .select()
    .from(calendars)
    .where(eq(calendars.id, block.calendarId))
    .get();
  if (!cal || cal.provider !== "google" || !cal.externalCalendarId) {
    return { externalEventId: block.externalEventId, pushed: false };
  }

  const provider = await googleProviderForCalendar(cal);
  if (!provider) {
    return { externalEventId: block.externalEventId, pushed: false };
  }

  const task = db.select().from(tasks).where(eq(tasks.id, block.taskId)).get();
  const title = `[Plan] ${task?.title ?? "Task"}`;
  const description = `Planning block for task ${block.taskId}`;

  try {
    if (block.externalEventId) {
      await provider.updateEvent(cal.externalCalendarId, block.externalEventId, {
        title,
        description,
        startTime: block.startTime,
        endTime: block.endTime,
        allDay: false,
      });
      return { externalEventId: block.externalEventId, pushed: true };
    }

    const created = await provider.createEvent(cal.externalCalendarId, {
      title,
      description,
      startTime: block.startTime,
      endTime: block.endTime,
      allDay: false,
    });
    db.update(planningBlocks)
      .set({ externalEventId: created.externalId, updatedAt: nowIso() })
      .where(eq(planningBlocks.id, blockId))
      .run();
    return { externalEventId: created.externalId, pushed: true };
  } catch (err) {
    console.error("pushPlanningBlockToGoogle failed", err);
    return { externalEventId: block.externalEventId, pushed: false };
  }
}

/** Delete (or cancel) the Google event for a planning block. */
export async function deletePlanningBlockFromGoogle(
  blockId: string,
  opts?: { cancelOnly?: boolean },
): Promise<boolean> {
  const block = db
    .select()
    .from(planningBlocks)
    .where(eq(planningBlocks.id, blockId))
    .get();
  if (!block?.externalEventId) return false;

  const cal = db
    .select()
    .from(calendars)
    .where(eq(calendars.id, block.calendarId))
    .get();
  if (!cal || cal.provider !== "google" || !cal.externalCalendarId) {
    return false;
  }

  const provider = await googleProviderForCalendar(cal);
  if (!provider) return false;

  try {
    if (opts?.cancelOnly) {
      await provider.updateEvent(
        cal.externalCalendarId,
        block.externalEventId,
        { status: "cancelled" },
      );
    } else {
      await provider.deleteEvent(cal.externalCalendarId, block.externalEventId);
    }
    return true;
  } catch (err) {
    console.error("deletePlanningBlockFromGoogle failed", err);
    return false;
  }
}

/**
 * Pull Planning calendar events from Google and update matching PlanningBlocks
 * by external_event_id ONLY (never by title).
 */
export async function syncPlanningFromGoogle(
  userId: string,
  range?: { start: string; end: string },
): Promise<{ updated: number }> {
  const planning = db
    .select()
    .from(calendars)
    .where(and(eq(calendars.userId, userId), eq(calendars.isPlanning, true)))
    .get();
  if (!planning?.externalCalendarId || planning.provider !== "google") {
    return { updated: 0 };
  }

  const window = range ?? defaultGoogleSyncWindow();
  const events = await withGoogleProviderRetry(userId, (p) =>
    p.listEvents(planning.externalCalendarId!, window),
  );

  let updated = 0;
  const ts = nowIso();
  for (const ev of events) {
    const block = db
      .select()
      .from(planningBlocks)
      .where(
        and(
          eq(planningBlocks.userId, userId),
          eq(planningBlocks.externalEventId, ev.externalId),
        ),
      )
      .get();
    if (!block) continue;
    if (isCancelledGoogleStatus(ev.status)) continue;
    if (
      block.startTime === ev.startTime &&
      block.endTime === ev.endTime
    ) {
      continue;
    }
    db.update(planningBlocks)
      .set({
        startTime: ev.startTime,
        endTime: ev.endTime,
        updatedAt: ts,
      })
      .where(eq(planningBlocks.id, block.id))
      .run();
    updated += 1;
  }
  return { updated };
}

async function runSyncAllForUser(
  userId: string,
  range?: { start: string; end: string },
): Promise<SyncAllResult> {
  const calResult = await syncCalendarsForUser(userId);
  const window = range ?? defaultGoogleSyncWindow();
  const calendarErrors: string[] = [];

  const googleCals = db
    .select()
    .from(calendars)
    .where(and(eq(calendars.userId, userId), eq(calendars.provider, "google")))
    .all();

  let eventsSynced = 0;
  let eventsRemoved = 0;
  for (const cal of googleCals) {
    // Planning calendar events are PlanningBlocks only — never mirror into calendar_events.
    if (cal.isPlanning) continue;
    try {
      const r = await syncEventsForCalendar(cal.id, window);
      eventsSynced += r.synced;
      eventsRemoved += r.removed;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(
        `Google sync skipped calendar ${cal.name} (${cal.id}):`,
        message,
      );
      calendarErrors.push(`${cal.name}: ${message.slice(0, 200)}`);
    }
  }

  const purged = purgePlanningCalendarEvents(userId);
  let planning = { updated: 0 };
  try {
    planning = await syncPlanningFromGoogle(userId, window);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("syncPlanningFromGoogle failed", message);
    calendarErrors.push(`Planning: ${message.slice(0, 200)}`);
  }

  return {
    calendars: calResult.calendars,
    eventsSynced,
    eventsRemoved,
    planningBlocksUpdated: planning.updated,
    planningEventsPurged: purged,
    planningExternalId: calResult.planningExternalId,
    calendarErrors,
  };
}

/** Full sync: calendars + visible Google calendars' events + planning blocks. */
export async function syncAllForUser(
  userId: string,
  range?: { start: string; end: string },
): Promise<SyncAllResult> {
  const existing = inflightByUser.get(userId);
  if (existing) return existing;
  const run = runSyncAllForUser(userId, range).finally(() => {
    inflightByUser.delete(userId);
  });
  inflightByUser.set(userId, run);
  return run;
}

/** Remove mirrored Planning-calendar rows from calendar_events (source of ghost duplicates). */
export function purgePlanningCalendarEvents(userId: string): number {
  const planning = db
    .select()
    .from(calendars)
    .where(and(eq(calendars.userId, userId), eq(calendars.isPlanning, true)))
    .all();
  let removed = 0;
  for (const cal of planning) {
    const rows = db
      .select({ id: calendarEvents.id })
      .from(calendarEvents)
      .where(
        and(
          eq(calendarEvents.userId, userId),
          eq(calendarEvents.calendarId, cal.id),
        ),
      )
      .all();
    for (const row of rows) {
      db.delete(calendarEvents).where(eq(calendarEvents.id, row.id)).run();
      removed += 1;
    }
  }
  return removed;
}

/** Resolve a CalendarProvider for a local calendar row (with token if Google). */
export async function providerForCalendar(cal: {
  userId: string;
  provider: string;
}) {
  if (cal.provider === "google") {
    const p = await getGoogleProviderForUser(cal.userId);
    if (!p) throw new Error("Google token missing");
    return p;
  }
  return getProvider(cal.provider as "local" | "google" | "microsoft");
}
