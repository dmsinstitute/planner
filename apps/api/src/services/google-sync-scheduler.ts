import {
  listUsersWithGoogleCalendar,
  syncAllForUser,
} from "./google-sync.js";

/**
 * Periodic Google Calendar pull so meeting invites land without opening
 * Calendar. Uses incremental syncTokens; coalesces with in-flight HTTP syncs.
 */
export function startGoogleSyncScheduler(intervalMs = 60_000) {
  if (!process.env.GOOGLE_CLIENT_ID) {
    console.warn("Google sync scheduler off — GOOGLE_CLIENT_ID not set");
    return;
  }

  let running = false;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const userIds = listUsersWithGoogleCalendar();
      for (const userId of userIds) {
        try {
          await syncAllForUser(userId);
        } catch (err) {
          console.error("background google sync failed", userId, err);
        }
      }
    } catch (err) {
      console.error("Google sync scheduler error", err);
    } finally {
      running = false;
    }
  };

  void tick();
  return setInterval(() => void tick(), intervalMs);
}
