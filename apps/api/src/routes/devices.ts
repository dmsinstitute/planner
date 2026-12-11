import { isAllowedPushEndpoint } from "../services/web-push.js";
import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.js";
import { devices, pendingNotifications } from "../db/schema.js";
import { vapidPublicKey, webPushConfigured } from "../services/web-push.js";
import { id, nowIso } from "../util.js";

export const devicesRoute = new Hono();
export const notificationsRoute = new Hono();
export const pushRoute = new Hono();

const RegisterDeviceSchema = z.object({
  platform: z.enum(["web", "ubuntu", "android", "ios"]),
  pushToken: z.string().nullable().optional(),
  name: z.string().nullable().optional(),
});

function pushEndpointFromToken(token: string | null | undefined): string | null {
  if (!token?.trim()) return null;
  try {
    const parsed = JSON.parse(token) as { endpoint?: unknown };
    return typeof parsed.endpoint === "string" && isAllowedPushEndpoint(parsed.endpoint)
      ? parsed.endpoint
      : null;
  } catch {
    return null;
  }
}

pushRoute.get("/vapid-public-key", (c) => {
  if (!webPushConfigured()) {
    return c.json({ error: "Web Push not configured", publicKey: null }, 503);
  }
  return c.json({ publicKey: vapidPublicKey() });
});

devicesRoute.get("/", (c) => {
  const user = c.get("user");
  const rows = db
    .select()
    .from(devices)
    .where(eq(devices.userId, user.id))
    .all();
  return c.json(rows);
});

devicesRoute.post("/", async (c) => {
  const user = c.get("user");
  const body = RegisterDeviceSchema.parse(await c.req.json());
  const ts = nowIso();
  const pushToken = body.pushToken ?? null;
  const endpoint = pushEndpointFromToken(pushToken);

  if (!pushToken || !endpoint) {
    return c.json({ ok: true, skipped: true });
  }

  const existing = db
    .select()
    .from(devices)
    .where(eq(devices.userId, user.id))
    .all()
    .find((d) => pushEndpointFromToken(d.pushToken) === endpoint);
  if (existing) {
    db.update(devices)
      .set({
        pushToken,
        platform: body.platform,
        name: body.name ?? existing.name,
        updatedAt: ts,
      })
      .where(eq(devices.id, existing.id))
      .run();
    const updated = db
      .select()
      .from(devices)
      .where(eq(devices.id, existing.id))
      .get();
    return c.json(updated);
  }

  const row = {
    id: id("dev"),
    userId: user.id,
    platform: body.platform,
    pushToken,
    name: body.name ?? null,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(devices).values(row).run();
  return c.json(row, 201);
});

devicesRoute.delete("/:deviceId", (c) => {
  const user = c.get("user");
  const deviceId = c.req.param("deviceId");
  const existing = db
    .select()
    .from(devices)
    .where(and(eq(devices.id, deviceId), eq(devices.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  db.delete(devices).where(eq(devices.id, deviceId)).run();
  return c.json({ ok: true });
});

notificationsRoute.get("/pending", (c) => {
  const user = c.get("user");
  /** Keep recently-acked rows visible so phone + desktop can both show them. */
  const multicastMs = 3 * 60_000;
  const cutoff = new Date(Date.now() - multicastMs).toISOString();
  const rows = db
    .select()
    .from(pendingNotifications)
    .where(eq(pendingNotifications.userId, user.id))
    .all()
    .filter(
      (n) => !n.deliveredAt || (n.deliveredAt >= cutoff && n.createdAt >= cutoff),
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(0, 25);
  return c.json(rows);
});

notificationsRoute.post("/:id/ack", (c) => {
  const user = c.get("user");
  const nid = c.req.param("id");
  const existing = db
    .select()
    .from(pendingNotifications)
    .where(
      and(
        eq(pendingNotifications.id, nid),
        eq(pendingNotifications.userId, user.id),
      ),
    )
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  const ts = nowIso();
  db.update(pendingNotifications)
    .set({ deliveredAt: ts })
    .where(eq(pendingNotifications.id, nid))
    .run();
  return c.json({ ok: true });
});
