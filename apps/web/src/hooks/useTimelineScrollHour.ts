import { useLayoutEffect, type RefObject } from "react";
import { DEFAULT_TIMELINE_SCROLL_HOUR } from "@dms/shared";
import { useModules } from "../lib/modules";

/** Account setting: hour the day/week timeline scrolls to on open (default 8). */
export function useTimelineScrollHour(): number {
  const { settings } = useModules();
  const hour = settings.schedulingPrefs?.timelineScrollHour;
  if (hour == null || !Number.isInteger(hour) || hour < 0 || hour > 23) {
    return DEFAULT_TIMELINE_SCROLL_HOUR;
  }
  return hour;
}

/** Scroll a timeline shell so `scrollHour` sits at the top. */
export function useScrollTimelineToHour(
  ref: RefObject<HTMLElement | null>,
  scrollHour: number,
  hourH: number,
  viewKey: string,
) {
  useLayoutEffect(() => {
    if (viewKey === "skip") return;
    const el = ref.current;
    if (!el) return;
    el.scrollTop = Math.max(0, scrollHour) * hourH;
  }, [ref, scrollHour, hourH, viewKey]);
}
