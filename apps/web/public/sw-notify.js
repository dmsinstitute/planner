/* Loaded by the Workbox SW — push + open app when a reminder notification is tapped. */

const PUSH_META_DB = "dms-push-meta";
const PUSH_META_STORE = "meta";

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function applicationServerKey(publicKey) {
  const bytes = urlBase64ToUint8Array(publicKey);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function idbGet(key) {
  return new Promise((resolve) => {
    const req = indexedDB.open(PUSH_META_DB, 1);
    req.onerror = () => resolve(null);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(PUSH_META_STORE);
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(PUSH_META_STORE, "readonly");
      const get = tx.objectStore(PUSH_META_STORE).get(key);
      get.onsuccess = () => {
        resolve(get.result ?? null);
        db.close();
      };
      get.onerror = () => {
        resolve(null);
        db.close();
      };
    };
  });
}

function idbPutAll(meta) {
  if (!meta || !meta.userId || !meta.vapidPublicKey) return Promise.resolve();
  return new Promise((resolve) => {
    const req = indexedDB.open(PUSH_META_DB, 1);
    req.onerror = () => resolve();
    req.onupgradeneeded = () => {
      req.result.createObjectStore(PUSH_META_STORE);
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(PUSH_META_STORE, "readwrite");
      const store = tx.objectStore(PUSH_META_STORE);
      store.put(meta.userId, "userId");
      store.put(meta.vapidPublicKey, "vapidPublicKey");
      store.put(meta.platform || "web", "platform");
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    };
  });
}

async function ensurePushSubscription(meta) {
  const userId = (meta && meta.userId) || (await idbGet("userId"));
  const vapidPublicKey =
    (meta && meta.vapidPublicKey) || (await idbGet("vapidPublicKey"));
  const platform = (meta && meta.platform) || (await idbGet("platform")) || "web";
  if (!userId || !vapidPublicKey) return null;
  if (
    typeof Notification !== "undefined" &&
    Notification.permission !== "granted"
  ) {
    return null;
  }
  await idbPutAll({ userId, vapidPublicKey, platform });
  let sub = await self.registration.pushManager.getSubscription();
  if (!sub) {
    sub = await self.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationServerKey(vapidPublicKey),
    });
  }
  await fetch("/api/devices", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      // Session cookie authenticates; this header is the CSRF guard.
      "X-DMS-CSRF": "1",
    },
    body: JSON.stringify({
      platform,
      pushToken: JSON.stringify(sub.toJSON()),
      name: "service-worker",
    }),
  });
  return sub;
}

function showPushNotification(title, options) {
  // Portable options only — requireInteraction / vibrate / renotify can reject
  // showNotification on iOS, which drops the push entirely.
  return self.registration.showNotification(title, {
    body: options.body || undefined,
    tag: options.tag || "dms-push",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    data: options.data || { href: "/planner" },
  });
}

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "DMS_ENSURE_PUSH") return;
  const port = event.ports && event.ports[0];
  event.waitUntil(
    ensurePushSubscription(data)
      .then((sub) => {
        port?.postMessage({
          ok: Boolean(sub),
          subscription: sub ? sub.toJSON() : null,
        });
      })
      .catch((err) => {
        port?.postMessage({ ok: false, error: String(err && err.message) });
      }),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    ensurePushSubscription(null).catch(() => null),
  );
});

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let title = "Reminder";
      let body = "";
      let href = "/planner";
      let tag = "dms-push";
      try {
        const data = event.data ? event.data.json() : null;
        if (data && typeof data === "object") {
          if (typeof data.title === "string" && data.title.trim()) {
            title = data.title;
          }
          if (typeof data.body === "string") body = data.body;
          if (typeof data.href === "string" && data.href.trim()) href = data.href;
          if (typeof data.notificationId === "string" && data.notificationId) {
            tag = `dms-${data.notificationId}`;
          }
        }
      } catch {
        try {
          const text = event.data ? event.data.text() : "";
          if (text) body = text;
        } catch {
          /* ignore */
        }
      }
      // Always show a notification — Chrome unsubscribes silent push.
      await showPushNotification(title, {
        body,
        tag,
        data: { href },
      });
    })(),
  );
});

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(ensurePushSubscription(null).catch(() => null));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href =
    (event.notification.data && event.notification.data.href) || "/planner";
  const url = new URL(href, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of all) {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin !== self.location.origin) continue;
        } catch {
          continue;
        }
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client) {
            try {
              await client.navigate(url);
            } catch {
              /* ignore navigate failures on older clients */
            }
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(url);
      }
    })(),
  );
});
