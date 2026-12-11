import { api, getUserId } from "../api/client";
import { detectClientPlatform } from "./platform";

export type WebPushStatus =
  | "unsupported"
  | "unavailable"
  | "denied"
  | "prompt"
  | "subscribed"
  | "error";

const PUSH_META_DB = "dms-push-meta";
const PUSH_META_STORE = "meta";

let vapidCache: string | null = null;
let swRegCache: ServiceWorkerRegistration | null = null;

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/** Chrome rejects a Uint8Array whose backing buffer is larger than the key. */
function applicationServerKey(publicKey: string): ArrayBuffer {
  const bytes = urlBase64ToUint8Array(publicKey);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function webPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function devicePlatform(): "web" | "ubuntu" | "android" | "ios" {
  const client = detectClientPlatform();
  if (client.platform === "tauri") return "ubuntu";
  if (client.platform === "iphone" || client.platform === "ipad") return "ios";
  if (client.platform === "android") return "android";
  return "web";
}

function savePushMeta(userId: string, vapidPublicKey: string) {
  try {
    const req = indexedDB.open(PUSH_META_DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(PUSH_META_STORE);
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(PUSH_META_STORE, "readwrite");
      const store = tx.objectStore(PUSH_META_STORE);
      store.put(userId, "userId");
      store.put(vapidPublicKey, "vapidPublicKey");
      store.put(devicePlatform(), "platform");
      tx.oncomplete = () => db.close();
    };
  } catch {
    /* ignore */
  }
}

export async function prefetchVapidPublicKey(): Promise<string | null> {
  if (vapidCache) return vapidCache;
  if (!getUserId()) return null;
  try {
    const res = await api.push.vapidPublicKey();
    vapidCache = res.publicKey || null;
    return vapidCache;
  } catch {
    return null;
  }
}

/**
 * Resolve SW + VAPID before any tap so subscribe() is not blocked behind
 * a fetch (Chrome drops the user gesture across await fetch).
 */
export async function warmWebPush(): Promise<void> {
  if (!webPushSupported()) return;
  try {
    swRegCache = await navigator.serviceWorker.ready;
  } catch {
    /* ignore */
  }
  const key = await prefetchVapidPublicKey();
  const userId = getUserId();
  if (userId && key) savePushMeta(userId, key);
}

type SwSubscribeResult = {
  endpoint?: string;
  keys?: { p256dh?: string; auth?: string };
  expirationTime?: number | null;
} | null;

function askServiceWorkerToSubscribe(
  reg: ServiceWorkerRegistration,
  payload: {
    userId: string;
    vapidPublicKey: string;
    platform: string;
  },
): Promise<SwSubscribeResult> {
  const sw = reg.active ?? navigator.serviceWorker.controller;
  if (!sw) return Promise.resolve(null);
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => resolve(null), 2500);
    channel.port1.onmessage = (event) => {
      window.clearTimeout(timer);
      const data = event.data as { subscription?: SwSubscribeResult } | null;
      resolve(data?.subscription ?? null);
    };
    try {
      sw.postMessage({ type: "DMS_ENSURE_PUSH", ...payload }, [channel.port2]);
    } catch {
      window.clearTimeout(timer);
      resolve(null);
    }
  });
}

async function registerSubscriptionWithApi(
  subJson: object,
): Promise<void> {
  await api.devices.register({
    platform: devicePlatform(),
    pushToken: JSON.stringify(subJson),
    name: navigator.userAgent.slice(0, 120),
  });
}

/** Subscribe this browser/PWA and register the subscription with the API. */
export async function enableWebPush(opts?: {
  /** When false, only subscribe if permission is already granted (no prompt). */
  requestPermission?: boolean;
}): Promise<{
  status: WebPushStatus;
  message?: string;
}> {
  const mayRequest = opts?.requestPermission !== false;

  if (!webPushSupported()) {
    return { status: "unsupported", message: "Push not supported here" };
  }

  if (Notification.permission === "denied") {
    return { status: "denied" };
  }

  // Must be the first await when this is called from a tap — Chrome/iOS
  // consume the user gesture on any prior await (including fetch / SW ready).
  if (Notification.permission !== "granted") {
    if (!mayRequest) {
      return { status: "prompt" };
    }
    const perm = await Notification.requestPermission();
    if (perm !== "granted") {
      return { status: perm === "denied" ? "denied" : "prompt" };
    }
  }

  const userId = getUserId();
  if (!userId) {
    return { status: "error", message: "Not signed in" };
  }

  const publicKey = vapidCache ?? (await prefetchVapidPublicKey());
  if (!publicKey) {
    return {
      status: "unavailable",
      message: "Server push keys not configured",
    };
  }

  savePushMeta(userId, publicKey);
  const platform = devicePlatform();

  try {
    const reg = swRegCache ?? (await navigator.serviceWorker.ready);
    swRegCache = reg;

    // Service-worker subscribe does not need a remaining document gesture
    // once notification permission is granted — this is the Android path.
    const swJsonPromise = askServiceWorkerToSubscribe(reg, {
      userId,
      vapidPublicKey: publicKey,
      platform,
    });

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      try {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationServerKey(publicKey),
        });
      } catch (err) {
        const swJson = await swJsonPromise;
        if (swJson?.endpoint && swJson.keys?.p256dh && swJson.keys?.auth) {
          await registerSubscriptionWithApi(swJson);
          return { status: "subscribed" };
        }
        throw err;
      }
    }

    await registerSubscriptionWithApi(sub.toJSON());
    return { status: "subscribed" };
  } catch (err) {
    if (swRegCache) {
      const existing = await swRegCache.pushManager.getSubscription();
      if (existing) {
        try {
          await registerSubscriptionWithApi(existing.toJSON());
          return { status: "subscribed" };
        } catch {
          /* fall through */
        }
      }
    }
    return {
      status: "error",
      message: err instanceof Error ? err.message : "Subscribe failed",
    };
  }
}

export async function getWebPushStatus(): Promise<WebPushStatus> {
  if (!webPushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  try {
    const reg = swRegCache ?? (await navigator.serviceWorker.ready);
    const sub = await reg.pushManager.getSubscription();
    if (sub) return "subscribed";
  } catch {
    /* ignore */
  }
  if (Notification.permission === "granted") return "prompt";
  return "prompt";
}
