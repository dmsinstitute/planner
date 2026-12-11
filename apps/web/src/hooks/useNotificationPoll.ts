import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";

export type NotificationPermissionState =
  | "unsupported"
  | "default"
  | "denied"
  | "granted";

export type ReminderAlert = {
  id: string;
  title: string;
  body?: string | null;
  href?: string | null;
};

const MAX_PER_TICK = 8;
const POLL_VISIBLE_MS = 3_000;
const POLL_HIDDEN_MS = 15_000;
const SHOWN_KEY = "dms-shown-notif-ids";
const SHOWN_MAX = 80;

function loadShownIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SHOWN_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((x): x is string => typeof x === "string"));
  } catch {
    return new Set();
  }
}

function rememberShown(id: string) {
  try {
    const ids = [...loadShownIds()];
    if (ids.includes(id)) return;
    ids.push(id);
    while (ids.length > SHOWN_MAX) ids.shift();
    localStorage.setItem(SHOWN_KEY, JSON.stringify(ids));
  } catch {
    /* ignore */
  }
}

export function getNotificationPermission(): NotificationPermissionState {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return Notification.permission as NotificationPermissionState;
}

export async function requestNotificationPermission() {
  if (!("Notification" in window)) return "unsupported" as const;
  return (await Notification.requestPermission()) as NotificationPermissionState;
}

async function showBrowserNotification(opts: {
  id: string;
  title: string;
  body?: string | null;
  href?: string | null;
}): Promise<boolean> {
  const { id, title, body, href } = opts;
  const options: NotificationOptions & {
    renotify?: boolean;
    vibrate?: number[];
  } = {
    body: body ?? undefined,
    tag: `dms-${id}`,
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    renotify: true,
    requireInteraction: true,
    vibrate: [180, 80, 180],
    data: { href: href ?? "/planner" },
  };

  // Prefer the service worker path — more reliable on Android PWAs than
  // `new Notification()` from a backgrounded tab.
  try {
    const reg = await navigator.serviceWorker?.ready;
    if (reg?.showNotification) {
      await reg.showNotification(title, options);
      return true;
    }
  } catch {
    /* fall through */
  }

  try {
    const note = new Notification(title, options);
    note.onclick = () => {
      window.focus();
      if (href) window.location.href = href;
    };
    return true;
  } catch {
    return false;
  }
}

export function useNotificationPermission() {
  const [permission, setPermission] = useState<NotificationPermissionState>(
    () => getNotificationPermission(),
  );

  const refreshPermission = useCallback(() => {
    setPermission(getNotificationPermission());
  }, []);

  const requestPermission = useCallback(async () => {
    const next = await requestNotificationPermission();
    setPermission(next);
    return next;
  }, []);

  useEffect(() => {
    refreshPermission();
  }, [refreshPermission]);

  return { permission, requestPermission, refreshPermission };
}

/**
 * Poll backend pending notifications and show browser / PWA alerts.
 *
 * Mobile reality:
 * - Works while the site/PWA is open (or recently used) and permission is granted.
 * - iOS: Notification API only after Add to Home Screen (Safari 16.4+); permission
 *   needs a user gesture — use Settings → Enable notifications.
 * - Background Web Push (VAPID) delivers when the PWA is closed if registered.
 * - Polling remains for in-app toast and browsers without push.
 */
export function useNotificationPoll(enabled = true) {
  const { permission, requestPermission, refreshPermission } =
    useNotificationPermission();
  const [alert, setAlert] = useState<ReminderAlert | null>(null);

  const dismissAlert = useCallback(() => setAlert(null), []);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    let cancelled = false;
    let intervalId = 0;
    const shown = loadShownIds();

    const tick = async () => {
      if (cancelled) return;
      // Still poll when permission isn't granted so the in-app banner can show.
      try {
        const pending = await api.notifications.pending();
        if (cancelled) return;
        let shownCount = 0;
        for (const n of pending) {
          if (shown.has(n.id)) continue;
          if (shownCount >= MAX_PER_TICK) break;

          shown.add(n.id);
          rememberShown(n.id);
          setAlert({
            id: n.id,
            title: n.title,
            body: n.body,
            href: n.href,
          });

          let ok = false;
          if (
            "Notification" in window &&
            Notification.permission === "granted"
          ) {
            ok = await showBrowserNotification({
              id: n.id,
              title: n.title,
              body: n.body,
              href: n.href,
            });
          }

          // Ack so the row is marked server-side; other devices still see it
          // for a few minutes (multicast window) and dedupe via localStorage.
          try {
            await api.notifications.ack(n.id);
          } catch {
            /* ignore */
          }
          if (ok || document.visibilityState === "visible") {
            shownCount += 1;
          }
        }
      } catch {
        /* ignore when logged out / offline */
      }
    };

    const schedule = (ms: number) => {
      window.clearInterval(intervalId);
      intervalId = window.setInterval(() => void tick(), ms);
    };

    const onResume = () => {
      refreshPermission();
      void tick();
      schedule(
        document.visibilityState === "visible"
          ? POLL_VISIBLE_MS
          : POLL_HIDDEN_MS,
      );
    };

    void tick();
    schedule(POLL_VISIBLE_MS);

    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("pageshow", onResume);
    window.addEventListener("focus", onResume);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("pageshow", onResume);
      window.removeEventListener("focus", onResume);
    };
  }, [enabled, refreshPermission]);

  return {
    permission,
    requestPermission,
    refreshPermission,
    alert,
    dismissAlert,
  };
}
