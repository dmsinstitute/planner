import webpush from "web-push";
import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { devices } from "../db/schema.js";
import { nowIso } from "../util.js";

export type PushPayload = {
  title: string;
  body?: string | null;
  href?: string | null;
  notificationId?: string | null;
};

let configured = false;

export function vapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY?.trim() || null;
}

export function webPushConfigured(): boolean {
  return Boolean(
    process.env.VAPID_PUBLIC_KEY?.trim() &&
      process.env.VAPID_PRIVATE_KEY?.trim(),
  );
}

function ensureConfigured(): boolean {
  if (configured) return true;
  const pub = process.env.VAPID_PUBLIC_KEY?.trim();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!pub || !priv) return false;
  const subject =
    process.env.VAPID_SUBJECT?.trim() || "mailto:planner@dmsinstitute.org";
  webpush.setVapidDetails(subject, pub, priv);
  configured = true;
  return true;
}

/**
 * Push endpoints come from the browser, but the client could send anything —
 * only deliver to the real browser push services over HTTPS (SSRF guard).
 */
const PUSH_HOST_RE =
  /^(fcm\.googleapis\.com|android\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|web\.push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/i;

export function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.username && !u.password && !u.port && PUSH_HOST_RE.test(u.hostname);
  } catch {
    return false;
  }
}

function parseSubscription(raw: string): webpush.PushSubscription | null {
  try {
    const parsed = JSON.parse(raw) as {
      endpoint?: unknown;
      keys?: { p256dh?: unknown; auth?: unknown };
      expirationTime?: number | null;
    };
    if (typeof parsed?.endpoint !== "string") return null;
    if (!isAllowedPushEndpoint(parsed.endpoint)) return null;
    if (
      typeof parsed.keys?.p256dh !== "string" ||
      typeof parsed.keys?.auth !== "string"
    ) {
      return null;
    }
    return {
      endpoint: parsed.endpoint,
      keys: { p256dh: parsed.keys.p256dh, auth: parsed.keys.auth },
      expirationTime: parsed.expirationTime ?? null,
    };
  } catch {
    return null;
  }
}

/** Clear stale push tokens (expired / unsubscribed). */
function clearDevicePushToken(deviceId: string) {
  db.update(devices)
    .set({ pushToken: null, updatedAt: nowIso() })
    .where(eq(devices.id, deviceId))
    .run();
}

/**
 * Send a Web Push notification to every registered subscription for the user.
 * No-op when VAPID keys are missing.
 */
export async function sendPushToUser(
  userId: string,
  payload: PushPayload,
): Promise<void> {
  if (!ensureConfigured()) return;

  const rows = db
    .select()
    .from(devices)
    .where(eq(devices.userId, userId))
    .all()
    .filter((d) => Boolean(d.pushToken?.trim()));

  if (rows.length === 0) {
    console.warn("Web Push: no subscriptions for user", userId);
    return;
  }

  const body = JSON.stringify({
    title: payload.title,
    body: payload.body ?? "",
    href: payload.href ?? "/planner",
    notificationId: payload.notificationId ?? null,
  });

  await Promise.all(
    rows.map(async (device) => {
      const sub = parseSubscription(device.pushToken!);
      if (!sub) {
        clearDevicePushToken(device.id);
        return;
      }
      try {
        await webpush.sendNotification(sub, body, {
          TTL: 24 * 60 * 60,
          urgency: "high",
          contentEncoding: "aes128gcm",
        });
      } catch (err: unknown) {
        const statusCode =
          err && typeof err === "object" && "statusCode" in err
            ? Number((err as { statusCode?: number }).statusCode)
            : undefined;
        if (statusCode === 404 || statusCode === 410) {
          clearDevicePushToken(device.id);
          return;
        }
        console.error("Web Push send failed", device.id, err);
      }
    }),
  );
}
