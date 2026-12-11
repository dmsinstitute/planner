import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { calendars } from "../db/schema.js";
import { WEB_ORIGIN } from "../lib/env.js";
import type { GoogleCalendarProvider } from "../providers/calendar.js";
import { nowIso } from "../util.js";

const WATCH_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const RENEW_WITHIN_MS = 24 * 60 * 60 * 1000;

export function googleWebhookUrl(): string | null {
  const origin = (process.env.WEB_ORIGIN ?? WEB_ORIGIN).replace(/\/$/, "");
  if (!origin.startsWith("https://")) return null;
  return `${origin}/api/integrations/google/push`;
}

export function findCalendarByGoogleChannel(channelId: string) {
  return db
    .select()
    .from(calendars)
    .where(eq(calendars.googleChannelId, channelId))
    .get();
}

export async function stopGoogleCalendarWatch(
  provider: GoogleCalendarProvider,
  cal: {
    id: string;
    googleChannelId: string | null;
    googleResourceId: string | null;
  },
) {
  if (cal.googleChannelId && cal.googleResourceId) {
    try {
      await provider.stopChannel(cal.googleChannelId, cal.googleResourceId);
    } catch (err) {
      console.warn("stopGoogleCalendarWatch", cal.id, err);
    }
  }
  db.update(calendars)
    .set({
      googleChannelId: null,
      googleResourceId: null,
      googleChannelToken: null,
      googleChannelExpiration: null,
      updatedAt: nowIso(),
    })
    .where(eq(calendars.id, cal.id))
    .run();
}

export async function ensureGoogleCalendarWatch(
  provider: GoogleCalendarProvider,
  cal: {
    id: string;
    externalCalendarId: string | null;
    googleChannelId: string | null;
    googleResourceId: string | null;
    googleChannelToken: string | null;
    googleChannelExpiration: string | null;
  },
): Promise<void> {
  const address = googleWebhookUrl();
  if (!address || !cal.externalCalendarId) return;

  const expiresAt = cal.googleChannelExpiration
    ? Date.parse(cal.googleChannelExpiration)
    : 0;
  const stillValid =
    Boolean(cal.googleChannelId && cal.googleResourceId) &&
    Number.isFinite(expiresAt) &&
    expiresAt - Date.now() > RENEW_WITHIN_MS;
  if (stillValid) return;

  if (cal.googleChannelId && cal.googleResourceId) {
    await stopGoogleCalendarWatch(provider, cal);
  }

  const channelId = randomUUID();
  const token = randomUUID();
  const expirationMs = Date.now() + WATCH_TTL_MS;
  try {
    const created = await provider.watchEvents(cal.externalCalendarId, {
      id: channelId,
      address,
      token,
      expirationMs,
    });
    const expirationIso = created.expiration
      ? new Date(Number(created.expiration)).toISOString()
      : new Date(expirationMs).toISOString();
    db.update(calendars)
      .set({
        googleChannelId: channelId,
        googleResourceId: created.resourceId,
        googleChannelToken: token,
        googleChannelExpiration: expirationIso,
        updatedAt: nowIso(),
      })
      .where(eq(calendars.id, cal.id))
      .run();
  } catch (err) {
    console.warn(
      "ensureGoogleCalendarWatch failed",
      cal.externalCalendarId,
      err instanceof Error ? err.message : err,
    );
  }
}
