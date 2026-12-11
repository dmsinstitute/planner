import type { Context } from "hono";
import { findCalendarByGoogleChannel } from "../lib/google-watch.js";
import {
  defaultGoogleSyncWindow,
  syncEventsForCalendar,
  syncPlanningFromGoogle,
} from "../services/google-sync.js";

/**
 * Google Calendar push notification. Unauthenticated — authenticated by
 * channel id + token stored on the calendar row.
 */
export async function handleGoogleCalendarPush(c: Context) {
  const channelId =
    c.req.header("X-Goog-Channel-ID") ?? c.req.header("x-goog-channel-id");
  const token =
    c.req.header("X-Goog-Channel-Token") ??
    c.req.header("x-goog-channel-token");
  const state = (
    c.req.header("X-Goog-Resource-State") ??
    c.req.header("x-goog-resource-state") ??
    ""
  ).toLowerCase();

  if (!channelId || state === "sync") {
    return c.body(null, 200);
  }

  const cal = findCalendarByGoogleChannel(channelId);
  if (!cal || !token || cal.googleChannelToken !== token) {
    return c.body(null, 200);
  }

  try {
    if (cal.isPlanning) {
      await syncPlanningFromGoogle(cal.userId);
    } else {
      await syncEventsForCalendar(cal.id, defaultGoogleSyncWindow());
    }
  } catch (err) {
    console.error("google push sync failed", cal.id, err);
  }
  return c.body(null, 200);
}
