import { useEffect, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { defaultGoogleSyncRange } from "../lib/googleSyncRange";
import { queryKeys } from "../lib/query";

const GOOGLE_SYNC_POLL_MS = 45_000;

/** Pull Google calendar list + events into DMS Planner. */
export function useGoogleSyncMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (range?: { start?: string; end?: string }) =>
      api.integrations.googleSync(range),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.calendars });
      void queryClient.invalidateQueries({ queryKey: ["events"] });
      void queryClient.invalidateQueries({ queryKey: ["planningBlocks"] });
    },
  });
}

/**
 * Keep Planner/Calendar current: pull on open, on tab focus, and while the
 * page stays visible. Server incremental sync + Google push handle the rest.
 */
export function useAutoGoogleSync(ready: boolean) {
  const googleSync = useGoogleSyncMutation();
  const inFlight = useRef(false);
  const mutateRef = useRef(googleSync.mutateAsync);
  mutateRef.current = googleSync.mutateAsync;

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;

    const pull = () => {
      if (cancelled || inFlight.current) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      inFlight.current = true;
      void api.integrations
        .googleStatus()
        .then((s) => {
          if (cancelled || !s.calendarLinked || s.calendarNeedsReauth) return;
          return mutateRef.current(defaultGoogleSyncRange());
        })
        .catch(() => {
          /* Local-only / not connected */
        })
        .finally(() => {
          inFlight.current = false;
        });
    };

    pull();
    const interval = window.setInterval(pull, GOOGLE_SYNC_POLL_MS);
    const onVis = () => {
      if (document.visibilityState === "visible") pull();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [ready]);
}
