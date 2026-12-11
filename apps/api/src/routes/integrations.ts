import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { externalAccounts } from "../db/schema.js";
import { hasGoogleCalendarScope } from "../lib/env.js";
import { syncAllForUser } from "../services/google-sync.js";

export const integrationsRoute = new Hono();

function googleAccountForUser(userId: string) {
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

/** Whether this user has Google linked and/or Calendar sync permission. */
integrationsRoute.get("/google/status", async (c) => {
  const user = c.get("user");
  const account = googleAccountForUser(user.id);
  if (!account) {
    return c.json({
      linked: false,
      calendarLinked: false,
      calendarNeedsReauth: false,
      email: null,
    });
  }

  // Legacy: scopes null but refresh token present → had Calendar before the split.
  const calendarLinked =
    hasGoogleCalendarScope(account.scopes) ||
    (account.scopes == null && Boolean(account.refreshToken));

  return c.json({
    linked: true,
    calendarLinked,
    calendarNeedsReauth: account.authError === "invalid_grant",
    email: account.email,
  });
});

/** Trigger Google calendar + PlanningBlock sync for the current user. */
integrationsRoute.post("/google/sync", async (c) => {
  const user = c.get("user");
  const account = googleAccountForUser(user.id);
  if (!account) {
    return c.json(
      {
        error:
          "Google account not linked. Sign in with Google, then Connect Google Calendar in Settings.",
      },
      400,
    );
  }

  const calendarLinked =
    hasGoogleCalendarScope(account.scopes) ||
    (account.scopes == null && Boolean(account.refreshToken));
  if (!calendarLinked) {
    return c.json(
      {
        error:
          "Google Calendar is not connected. Open Settings → Connect Google Calendar.",
      },
      400,
    );
  }

  const body = (await c.req.json().catch(() => ({}))) as {
    start?: string;
    end?: string;
  };
  try {
    const result = await syncAllForUser(
      user.id,
      body.start && body.end
        ? { start: body.start, end: body.end }
        : undefined,
    );
    return c.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Sync failed";
    return c.json({ error: message }, 502);
  }
});
