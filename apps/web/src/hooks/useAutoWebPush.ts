import { useCallback, useEffect, useRef, useState } from "react";
import { getUserId, isLocalMode } from "../api/client";
import {
  enableWebPush,
  getWebPushStatus,
  warmWebPush,
  webPushSupported,
  type WebPushStatus,
} from "../lib/webPush";

/**
 * Register Web Push once the user is signed in.
 *
 * Chrome/Android and iOS drop the user gesture if subscribe() waits on a
 * network fetch. Warm VAPID + SW first, then retry on every tap until the
 * server has a subscription. The service worker also subscribes after
 * permission is granted (no remaining document gesture needed).
 */
export function useAutoWebPush() {
  const [status, setStatus] = useState<WebPushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const subscribedRef = useRef(false);

  const enable = useCallback(async (requestPermission = true) => {
    if (!webPushSupported() || !getUserId() || isLocalMode()) {
      return { status: "unsupported" as const };
    }
    if (Notification.permission === "denied") {
      setStatus("denied");
      return { status: "denied" as const };
    }
    if (subscribedRef.current) {
      setStatus("subscribed");
      return { status: "subscribed" as const };
    }
    setBusy(true);
    try {
      const result = await enableWebPush({ requestPermission });
      setStatus(result.status);
      if (result.status === "subscribed") subscribedRef.current = true;
      return result;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!webPushSupported() || !getUserId() || isLocalMode()) return;

    let cancelled = false;

    void warmWebPush().then(async () => {
      if (cancelled) return;
      const next = await getWebPushStatus();
      setStatus(next);
      if (Notification.permission === "granted") {
        void enable(false);
      }
    });

    const onGesture = () => {
      if (cancelled || subscribedRef.current) return;
      if (Notification.permission === "denied") return;
      void enable(true);
    };
    document.addEventListener("pointerdown", onGesture, { capture: true });

    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Notification.permission === "granted" && !subscribedRef.current) {
        void enable(false);
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    const onController = () => {
      if (cancelled) return;
      subscribedRef.current = false;
      void warmWebPush().then(() => {
        if (Notification.permission === "granted") void enable(false);
      });
    };
    navigator.serviceWorker?.addEventListener("controllerchange", onController);

    return () => {
      cancelled = true;
      document.removeEventListener("pointerdown", onGesture, true);
      document.removeEventListener("visibilitychange", onVisible);
      navigator.serviceWorker?.removeEventListener(
        "controllerchange",
        onController,
      );
    };
  }, [enable]);

  return { status, busy, enable };
}

